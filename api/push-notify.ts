/**
 * 코코플레이스 — 공유방 웹 푸시 알림 발송 (Vercel 서버리스 함수)
 *
 *   POST /api/push-notify
 *   Authorization: Bearer <Supabase access_token>
 *   Content-Type: application/json
 *   { "roomId": "<uuid>", "kind": "place" | "vote" | "course",
 *     "itemTitle": "장소·코스 이름", "vote": "want" | "pass", "stopCount": 3 }
 *
 * 동작:
 *   1) Authorization 의 access_token 을 supabaseAdmin.auth.getUser(token) 으로 검증한다. 없거나 무효면 401.
 *   2) 요청자가 그 공유방의 멤버인지 room_members 로 확인한다. 아니면 403 — 남의 방에 알림을 보낼 수 없다.
 *   3) 같은 방의 "다른 멤버"들의 push_subscriptions 행만 모은다(작성자 본인 제외).
 *   4) 알림 문구는 서버가 kind·방 이름·보낸 사람 표시 이름·itemTitle 로 직접 만든다(클라이언트가 문구를 마음대로 못 정함).
 *   5) web-push + VAPID 로 병렬 발송한다. 404·410(만료·해지된 구독)은 그 행을 DB 에서 정리한다.
 *   6) 같은 사람이 같은 방에 같은 종류의 알림을 8초 안에 다시 보내면 건너뛴다(중복·스팸 방지).
 *      알림 실패는 장소·투표·코스 저장과 무관하다 — 이 함수는 발송 결과만 돌려준다.
 *
 * 필요한 환경변수 (Vercel → Project Settings → Environment Variables, 서버 전용):
 *   VITE_SUPABASE_URL (또는 SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY = Supabase → Project Settings → API → service_role (secret)
 *   VAPID_PUBLIC_KEY          = web-push generate-vapid-keys 의 공개키 (브라우저에도 내려줌)
 *   VAPID_PRIVATE_KEY         = 같은 쌍의 비밀키 (절대 브라우저·저장소에 노출 금지)
 *   VAPID_SUBJECT             = https://coco-places.vercel.app (또는 mailto:…)
 */

import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'
import webpush from 'web-push'

interface ApiRequest {
  method?: string
  url?: string
  headers?: Record<string, string | string[] | undefined>
  body?: unknown
}

interface ApiResponse {
  statusCode: number
  setHeader(name: string, value: string | string[]): unknown
  end(body?: string): unknown
}

interface ServerConfig {
  supabaseUrl: string
  serviceRoleKey: string
  vapidPublicKey: string
  vapidPrivateKey: string
  vapidSubject: string
}

type NotifyKind = 'place' | 'vote' | 'course'

interface NotifyBody {
  roomId: string
  kind: NotifyKind
  itemTitle: string
  vote?: 'want' | 'pass'
  stopCount?: number
}

interface SubscriptionRow {
  id: string
  endpoint: string
  p256dh: string
  auth: string
}

const DEFAULT_VAPID_SUBJECT = 'https://coco-places.vercel.app'
const DEDUPE_WINDOW_MS = 8000
const MAX_SUBSCRIPTIONS = 500

function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return (proc?.env?.[name] ?? '').trim()
}

function readServerConfig(): ServerConfig | null {
  const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '')
  const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY')
  const vapidPublicKey = readEnv('VAPID_PUBLIC_KEY') || readEnv('VITE_VAPID_PUBLIC_KEY')
  const vapidPrivateKey = readEnv('VAPID_PRIVATE_KEY')
  const vapidSubject = readEnv('VAPID_SUBJECT') || DEFAULT_VAPID_SUBJECT
  if (!supabaseUrl || !serviceRoleKey || !vapidPublicKey || !vapidPrivateKey) return null
  return { supabaseUrl, serviceRoleKey, vapidPublicKey, vapidPrivateKey, vapidSubject }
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
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })
  } catch (err) {
    console.error('[push-notify] Supabase admin 클라이언트 생성 실패:', err)
    return null
  }
}

/** 요청 본문(이미 파싱된 객체 또는 JSON 문자열)을 꺼낸다 */
function readBody(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>
    } catch {
      return null
    }
  }
  return null
}

/** 제어문자를 빼고 공백을 하나로 줄여 max 자 이내로 자른다 */
function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const cleaned = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > max ? `${cleaned.slice(0, max - 1)}…` : cleaned
}

function parseNotifyBody(raw: unknown): NotifyBody | null {
  const obj = readBody(raw)
  if (!obj) return null
  const roomId = typeof obj.roomId === 'string' ? obj.roomId.trim() : ''
  const kind = obj.kind === 'place' || obj.kind === 'vote' || obj.kind === 'course' ? obj.kind : null
  if (!roomId || !kind) return null
  if (roomId.length > 64) return null
  const itemTitle = cleanText(obj.itemTitle, 60) || '새 소식'
  const vote = obj.vote === 'want' || obj.vote === 'pass' ? obj.vote : undefined
  const stopCountRaw = typeof obj.stopCount === 'number' ? obj.stopCount : Number(obj.stopCount)
  const stopCount =
    Number.isFinite(stopCountRaw) && stopCountRaw > 0 && stopCountRaw < 100 ? Math.floor(stopCountRaw) : undefined
  return { roomId, kind, itemTitle, vote, stopCount }
}

/** 받침 유무에 따라 조사를 고른다 (예: 「카페」를 / 「식당」을) */
function withParticle(word: string, afterBatchim: string, afterNoBatchim: string): string {
  const last = Array.from(word.trim()).pop() ?? ''
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0 ? afterBatchim : afterNoBatchim
  return afterNoBatchim
}

interface NotificationCopy {
  title: string
  body: string
  tag: string
  topic: string
}

function buildCopy(
  kind: NotifyKind,
  roomEmoji: string,
  roomName: string,
  actorName: string,
  itemTitle: string,
  vote: 'want' | 'pass' | undefined,
  stopCount: number | undefined,
  roomId: string,
): NotificationCopy {
  const quoted = `「${itemTitle}」`
  const roomPrefix = `${roomEmoji || '👥'} ${roomName}`
  let title = ''
  let body = ''
  if (kind === 'place') {
    title = `📍 ${roomPrefix} · 새 장소`
    body = `${actorName}님이 ${quoted}${withParticle(itemTitle, '을', '를')} 담았어요`
  } else if (kind === 'vote') {
    title = `🗳️ ${roomPrefix} · 여기 갈래?`
    body =
      vote === 'pass'
        ? `${actorName}님이 ${quoted}에 패스 🤔`
        : `${actorName}님이 ${quoted}에 가고 싶어요 👍`
  } else {
    title = `🗺️ ${roomPrefix} · 나들이 코스`
    body = `${actorName}님이 ${quoted} 코스를 올렸어요${stopCount ? ` (${stopCount}곳)` : ''}`
  }
  const shortRoom = roomId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'room'
  return {
    title: title.slice(0, 120),
    body: body.slice(0, 200),
    // 같은 방·같은 종류의 알림은 기기에서 하나로 합쳐(덮어) 스팸처럼 쌓이지 않게 한다
    tag: `coco-${shortRoom}-${kind}`,
    // Push 서비스가 오프라인 기기에 대기 중인 같은 topic 알림을 최신 하나로 합친다 (최대 32자)
    topic: `c${shortRoom}-${kind}`.slice(0, 32),
  }
}

// 같은 사람이 같은 방에 같은 종류로 8초 안에 또 보내는 경우를 건너뛴다 (같은 함수 인스턴스 안에서만 동작하는 가벼운 방어)
const recentSends = new Map<string, number>()

function isDuplicateSend(key: string): boolean {
  const now = Date.now()
  if (recentSends.size > MAX_SUBSCRIPTIONS) {
    for (const [k, at] of recentSends) {
      if (now - at > 60_000) recentSends.delete(k)
    }
  }
  const last = recentSends.get(key)
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return true
  recentSends.set(key, now)
  return false
}

function statusCodeOf(err: unknown): number {
  if (!err || typeof err !== 'object') return 0
  const value = (err as { statusCode?: unknown; status?: unknown }).statusCode ?? (err as { status?: unknown }).status
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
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
      message: '푸시 알림 기능이 아직 설정되지 않았어요.',
    })
    return
  }

  // ---------- 1) 로그인한 사람 확인 (Authorization: Bearer <access_token>) ----------
  const bearer = /^Bearer\s+(.+)$/i.exec(getHeader(req, 'authorization'))
  const accessToken = bearer?.[1]?.trim() ?? ''
  if (!accessToken) {
    sendJson(res, 401, { error: 'UNAUTHORIZED', message: '로그인이 필요해요.' })
    return
  }

  let userId = ''
  let requesterEmail = ''
  try {
    const { data, error } = await admin.auth.getUser(accessToken)
    if (error || !data?.user?.id) {
      sendJson(res, 401, { error: 'INVALID_TOKEN', message: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.' })
      return
    }
    userId = data.user.id
    requesterEmail = data.user.email ?? ''
  } catch (err) {
    console.error('[push-notify] access token 검증 실패:', err)
    sendJson(res, 401, { error: 'INVALID_TOKEN', message: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.' })
    return
  }

  // ---------- 2) 요청 내용 확인 ----------
  const input = parseNotifyBody(req.body)
  if (!input) {
    sendJson(res, 400, { error: 'BAD_REQUEST', message: '알림 내용이 올바르지 않아요.' })
    return
  }

  try {
    // ---------- 3) 요청자가 이 공유방의 멤버인지 확인 ----------
    const { data: memberRows, error: memberError } = await admin
      .from('room_members')
      .select('user_id, display_name')
      .eq('room_id', input.roomId)
    if (memberError) {
      console.error('[push-notify] room_members 조회 실패:', memberError.message)
      sendJson(res, 500, { error: 'LOOKUP_FAILED', message: '공유방 정보를 확인하지 못했어요.' })
      return
    }
    const members = (memberRows ?? []) as Array<{ user_id?: string; display_name?: string | null }>
    const me = members.find((m) => m.user_id === userId)
    if (!me) {
      sendJson(res, 403, { error: 'NOT_ROOM_MEMBER', message: '이 공유방의 멤버만 알림을 보낼 수 있어요.' })
      return
    }

    const otherIds = members
      .map((m) => (typeof m.user_id === 'string' ? m.user_id : ''))
      .filter((id): id is string => Boolean(id) && id !== userId)
    if (otherIds.length === 0) {
      sendJson(res, 200, { ok: true, sent: 0, failed: 0, removed: 0, subscribers: 0, reason: 'no_other_members' })
      return
    }

    // ---------- 4) 방 이름·보낸 사람 표시 이름 ----------
    const { data: roomRow } = await admin
      .from('rooms')
      .select('name, emoji')
      .eq('id', input.roomId)
      .maybeSingle()
    const room = (roomRow ?? null) as { name?: string | null; emoji?: string | null } | null
    const roomName = cleanText(room?.name, 30) || '공유방'
    const roomEmoji = cleanText(room?.emoji, 8) || '👥'
    const displayName = cleanText(me.display_name, 20)
    const actorName = displayName || cleanText(requesterEmail.split('@')[0], 20) || '모임원'

    // ---------- 5) 중복 방지 (같은 사람·방·종류 8초) ----------
    const dedupeKey = `${userId}:${input.roomId}:${input.kind}:${input.itemTitle}`
    if (isDuplicateSend(dedupeKey)) {
      sendJson(res, 200, { ok: true, sent: 0, failed: 0, removed: 0, subscribers: 0, reason: 'duplicate' })
      return
    }

    // ---------- 6) 같은 방 다른 멤버들의 구독 조회 ----------
    const { data: subRows, error: subError } = await admin
      .from('push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .in('user_id', otherIds)
    if (subError) {
      console.error('[push-notify] push_subscriptions 조회 실패:', subError.message)
      sendJson(res, 500, { error: 'LOOKUP_FAILED', message: '알림 구독을 확인하지 못했어요.' })
      return
    }
    const subscriptions = ((subRows ?? []) as SubscriptionRow[]).filter(
      (s) => s && typeof s.endpoint === 'string' && typeof s.p256dh === 'string' && typeof s.auth === 'string',
    )
    if (subscriptions.length === 0) {
      sendJson(res, 200, { ok: true, sent: 0, failed: 0, removed: 0, subscribers: 0 })
      return
    }

    // ---------- 7) web-push 병렬 발송 ----------
    const copy = buildCopy(
      input.kind,
      roomEmoji,
      roomName,
      actorName,
      input.itemTitle,
      input.vote,
      input.stopCount,
      input.roomId,
    )
    const notificationUrl = `/?room=${encodeURIComponent(input.roomId)}`
    const payload = JSON.stringify({
      title: copy.title,
      body: copy.body,
      url: notificationUrl,
      tag: copy.tag,
      kind: input.kind,
      roomId: input.roomId,
      icon: '/icon-192.png?v=2',
      badge: '/icon-192.png?v=2',
    })

    webpush.setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey)

    const expiredIds: string[] = []
    let sent = 0
    let failed = 0
    await Promise.all(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 12 * 60 * 60, urgency: 'high', topic: copy.topic },
          )
          sent += 1
        } catch (err) {
          const code = statusCodeOf(err)
          if (code === 404 || code === 410) {
            // 만료·해지된 구독 — DB 에서 정리한다
            expiredIds.push(sub.id)
          } else {
            failed += 1
            console.warn('[push-notify] 푸시 발송 실패:', code || 'unknown', (err as { body?: string })?.body?.slice?.(0, 200) ?? '')
          }
        }
      }),
    )

    let removed = 0
    if (expiredIds.length > 0) {
      try {
        const { error: deleteError, count } = await admin
          .from('push_subscriptions')
          .delete({ count: 'exact' })
          .in('id', expiredIds)
        if (deleteError) console.warn('[push-notify] 만료 구독 정리 실패:', deleteError.message)
        else removed = count ?? expiredIds.length
      } catch (err) {
        console.warn('[push-notify] 만료 구독 정리 오류:', err)
      }
    }

    sendJson(res, 200, {
      ok: true,
      sent,
      failed,
      removed,
      subscribers: subscriptions.length,
      members: otherIds.length,
    })
  } catch (err) {
    console.error('[push-notify] 알림 발송 처리 실패:', err)
    sendJson(res, 500, { error: 'PUSH_FAILED', message: '알림을 보내지 못했어요.' })
  }
}
