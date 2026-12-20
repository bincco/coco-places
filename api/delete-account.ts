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
 *   3) supabaseAdmin.auth.admin.deleteUser(user.id) 로 인증 계정을 완전히 삭제한다.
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

function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return (proc?.env?.[name] ?? '').trim()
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

/** 서버 전용 Supabase admin 클라이언트 — service_role 키가 없으면 null */
function createAdminClient(): SupabaseClient | null {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '')
  const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) return null
  try {
    return createClient(supabaseUrl, serviceRoleKey, {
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

  const admin = createAdminClient()
  if (!admin) {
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

  // ---------- 2) 클라우드 장소 삭제 → 3) 계정 삭제 ----------
  try {
    const { data: deletedRows, error: placesError } = await admin
      .from('places')
      .delete()
      .eq('user_id', userId)
      .select('id')
    if (placesError) {
      console.error('[delete-account] places 삭제 실패:', placesError.message)
      sendJson(res, 500, {
        error: 'PLACES_DELETE_FAILED',
        message: '저장된 장소를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.',
      })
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

    const deletedPlaces = Array.isArray(deletedRows) ? deletedRows.length : 0
    sendJson(res, 200, { ok: true, deletedPlaces })
  } catch (err) {
    console.error('[delete-account] 회원 탈퇴 처리 실패:', err)
    sendJson(res, 500, {
      error: 'DELETE_FAILED',
      message: '회원 탈퇴에 실패했어요. 잠시 후 다시 시도해 주세요.',
    })
  }
}
