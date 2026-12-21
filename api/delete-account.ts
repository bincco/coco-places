/**
 * 코코플레이스 — 회원 탈퇴 (Vercel 서버리스 함수)
 *
 *   POST /api/delete-account
 *   Authorization: Bearer <Supabase access_token>
 *
 * 동작:
 *   1) Authorization 헤더의 access_token 을 supabaseAdmin.auth.getUser(token) 으로 검증한다.
 *      토큰이 없거나 유효하지 않으면 401 을 돌려주고 아무것도 삭제하지 않는다.
 *   2) public.places 에서 그 사용자(user_id)의 행을 모두 삭제한다.
 *      - 먼저 service_role admin 클라이언트로 삭제를 시도하고(schema.sql 의 service_role GRANT 가 있는 경우),
 *        테이블 권한이 없어 실패하면 이용자 본인의 access_token + RLS(places_delete_own) 로 다시 삭제한다.
 *        어느 쪽이든 로그인한 본인(user_id = auth.uid())의 행만 지울 수 있다.
 *   2-1) public.rooms · public.room_members 공유방 정리 — 내가 방장인 방은 삭제(방 장소·멤버도 cascade),
 *        내가 멤버로 참여한 방에서는 내 멤버 행을 지운다. 실패해도 아래 계정 삭제의 on delete cascade 가 이어서 정리한다.
 *   3) supabaseAdmin.auth.admin.deleteUser(user.id) 로 인증 계정을 완전히 삭제한다.
 *      (auth.users 삭제 시 public.places · rooms · room_members 의 남은 행도 ON DELETE CASCADE 로 함께 지워진다)
 *
 * 필요한 환경변수 (Vercel → Project Settings → Environment Variables, 서버 전용 · VITE_ 접두사 금지):
 *   VITE_SUPABASE_URL (또는 SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY = Supabase → Project Settings → API → service_role (secret)
 */

import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

// @vercel/node·@types/node 패키지 없이도 tsc --noEmit 이 통과하도록
// Vercel Node 런타임이 넘겨주는 요청/응답의 최소 호환 타입만 직접 정의합니다.
interface ApiRequest {
  method?: string
  url?: string
  headers?: Record<string, string | string[] | undefined>
}

interface ApiResponse {
  statusCode: number
  setHeader(name: string, value: string | string[]): unknown
  end(body?: string): unknown
}

interface ServerConfig {
  supabaseUrl: string
  serviceRoleKey: string
  /** PostgREST apikey 헤더용 — anon 키가 있으면 anon, 없으면 service_role 키 */
  apiKey: string
}

function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return (proc?.env?.[name] ?? '').trim()
}

function readServerConfig(): ServerConfig | null {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '')
  const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return null
  const apiKey = readEnv('VITE_SUPABASE_ANON_KEY') || serviceRoleKey
  return { supabaseUrl, serviceRoleKey, apiKey }
}

function getHeader(req: ApiRequest, name: string): string {
  const headers = req.headers ?? {}
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== lower) continue
    const value = headers[key]
    if (Array.isArray(value)) return String(value[0] ?? '').trim()
    return String(value ?? '').trim()
  }
  return ''
}

function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function createAdminClient(config: ServerConfig): SupabaseClient | null {
  try {
    return createClient(config.supabaseUrl, config.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  } catch (err) {
    console.error('[delete-account] Supabase admin 클라이언트 생성 실패:', err)
    return null
  }
}

/**
 * 로그인한 사용자의 public.places 행을 모두 지운다.
 * 1) service_role admin 클라이언트(테이블 GRANT 가 있으면 한 번에 삭제)
 * 2) 실패하면 이용자 토큰 + RLS(places_delete_own) 로 삭제
 */
async function deleteUserPlaces(
  admin: SupabaseClient,
  config: ServerConfig,
  accessToken: string,
  userId: string,
): Promise<{ error: string | null; deleted: number }> {
  try {
    const { data, error } = await admin.from('places').delete().eq('user_id', userId).select('id')
    if (!error) return { error: null, deleted: Array.isArray(data) ? data.length : 0 }
    console.warn('[delete-account] admin places 삭제 불가 — 이용자 토큰(RLS)으로 재시도:', error.message)
  } catch (err) {
    console.warn('[delete-account] admin places 삭제 오류 — 이용자 토큰(RLS)으로 재시도:', err)
  }

  try {
    const url = `${config.supabaseUrl}/rest/v1/places?user_id=eq.${encodeURIComponent(userId)}&select=id`
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        apikey: config.apiKey,
        Authorization: `Bearer ${accessToken}`,
        Prefer: 'return=representation',
      },
    })
    if (!res.ok) {
      let detail = ''
      try {
        detail = (await res.text()).slice(0, 200)
      } catch {
        detail = ''
      }
      console.error('[delete-account] places 삭제 실패:', res.status, detail)
      return { error: '저장된 장소를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', deleted: 0 }
    }
    let rows: unknown = null
    try {
      rows = await res.json()
    } catch {
      rows = null
    }
    return { error: null, deleted: Array.isArray(rows) ? rows.length : 0 }
  } catch (err) {
    console.error('[delete-account] places 삭제 요청 오류:', err)
    return { error: '저장된 장소를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.', deleted: 0 }
  }
}

/**
 * 회원 탈퇴 전 공유방 정리 — 내가 방장인 방 삭제 + 내가 참여 중인 방의 멤버 행 삭제.
 * 1) service_role admin 클라이언트로 시도 → 2) 실패하면 이용자 토큰 + RLS 로 재시도.
 * 실패해도 치명적이지 않다: 계정 삭제(auth.users)의 ON DELETE CASCADE 가 rooms · room_members · places 를 함께 지운다.
 */
async function deleteUserRooms(
  admin: SupabaseClient,
  config: ServerConfig,
  accessToken: string,
  userId: string,
): Promise<void> {
  let adminOk = true
  try {
    const { error: roomsError } = await admin.from('rooms').delete().eq('owner_id', userId)
    if (roomsError) {
      adminOk = false
      console.warn('[delete-account] admin rooms 삭제 불가 — 이용자 토큰(RLS)으로 재시도:', roomsError.message)
    }
    const { error: membersError } = await admin.from('room_members').delete().eq('user_id', userId)
    if (membersError) {
      adminOk = false
      console.warn('[delete-account] admin room_members 삭제 불가 — 이용자 토큰(RLS)으로 재시도:', membersError.message)
    }
  } catch (err) {
    adminOk = false
    console.warn('[delete-account] admin 공유방 정리 오류 — 이용자 토큰(RLS)으로 재시도:', err)
  }
  if (adminOk) return

  const paths = [
    `rooms?owner_id=eq.${encodeURIComponent(userId)}`,
    `room_members?user_id=eq.${encodeURIComponent(userId)}`,
  ]
  for (const path of paths) {
    try {
      const res = await fetch(`${config.supabaseUrl}/rest/v1/${path}`, {
        method: 'DELETE',
        headers: {
          apikey: config.apiKey,
          Authorization: `Bearer ${accessToken}`,
        },
      })
      if (!res.ok) {
        console.warn('[delete-account] 공유방 정리 실패(계정 삭제 cascade 로 계속):', path, res.status)
      }
    } catch (err) {
      console.warn('[delete-account] 공유방 정리 요청 오류(계정 삭제 cascade 로 계속):', path, err)
    }
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()

  // 같은 출처에서만 쓰는 POST API — 예비 OPTIONS 응답
  if (method === 'OPTIONS') {
    res.statusCode = 204
    res.setHeader('Allow', 'POST, OPTIONS')
    res.end()
    return
  }
  if (method !== 'POST') {
    res.setHeader('Allow', 'POST')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'POST 요청만 지원해요.' })
    return
  }

  const config = readServerConfig()
  const admin = config ? createAdminClient(config) : null
  if (!config || !admin) {
    sendJson(res, 500, {
      error: 'SERVER_NOT_CONFIGURED',
      message: '회원 탈퇴 기능이 아직 설정되지 않았어요. 관리자에게 문의해 주세요.',
    })
    return
  }

  // ---------- 1) 로그인한 본인 확인 (Authorization: Bearer <access_token>) ----------
  const authHeader = getHeader(req, 'authorization')
  const bearer = /^Bearer\s+(.+)$/i.exec(authHeader)
  const accessToken = bearer?.[1]?.trim() ?? ''
  if (!accessToken) {
    sendJson(res, 401, { error: 'UNAUTHORIZED', message: '로그인이 필요해요.' })
    return
  }

  let userId = ''
  try {
    const { data, error } = await admin.auth.getUser(accessToken)
    if (error || !data?.user?.id) {
      sendJson(res, 401, {
        error: 'INVALID_TOKEN',
        message: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.',
      })
      return
    }
    userId = data.user.id
  } catch (err) {
    console.error('[delete-account] access token 검증 실패:', err)
    sendJson(res, 401, {
      error: 'INVALID_TOKEN',
      message: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.',
    })
    return
  }

  // ---------- 2) 공유방 정리 → 클라우드 장소 삭제 → 3) 계정 삭제 ----------
  try {
    await deleteUserRooms(admin, config, accessToken, userId)

    const places = await deleteUserPlaces(admin, config, accessToken, userId)
    if (places.error) {
      sendJson(res, 500, { error: 'PLACES_DELETE_FAILED', message: places.error })
      return
    }

    const { error: userError } = await admin.auth.admin.deleteUser(userId)
    if (userError) {
      console.error('[delete-account] 계정 삭제 실패:', userError.message)
      sendJson(res, 500, {
        error: 'USER_DELETE_FAILED',
        message: '계정을 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.',
      })
      return
    }

    sendJson(res, 200, { ok: true, deletedPlaces: places.deleted })
  } catch (err) {
    console.error('[delete-account] 회원 탈퇴 처리 실패:', err)
    sendJson(res, 500, {
      error: 'DELETE_FAILED',
      message: '회원 탈퇴에 실패했어요. 잠시 후 다시 시도해 주세요.',
    })
  }
}
