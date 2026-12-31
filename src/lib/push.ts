import { supabase } from './supabase'

/**
 * 코코플레이스 — 공유방 웹 푸시 알림 (Web Push + VAPID, 추가 비용 0원)
 *
 * · 브라우저(PWA)가 만든 Push 구독을 계정별로 public.push_subscriptions 에 저장한다.
 * · 알림 발송은 서버 함수 /api/push-notify 가 한다 — 로그인 토큰을 검증하고 같은 방의 다른 멤버 구독에만
 *   web-push 로 보낸다(브라우저에 비밀키 없음).
 * · 아이폰은 iOS 16.4+ 에서 "홈 화면에 추가한 앱(PWA)" 으로 열었을 때만 알림을 받을 수 있다.
 */

export type PushStatus =
  | 'unsupported' // 이 브라우저는 푸시를 지원하지 않음
  | 'ios-install' // 아이폰 일반 Safari 탭 — 홈 화면에 추가한 앱에서만 가능
  | 'denied' // 알림 권한이 차단됨
  | 'default' // 아직 권한을 물어보지 않음(꺼짐)
  | 'unsubscribed' // 권한은 허용됐지만 구독이 꺼져 있음
  | 'subscribed' // 켜짐

export type PushNotifyKind = 'place' | 'vote' | 'course'

export interface PushNotifyInput {
  roomId: string
  kind: PushNotifyKind
  /** 장소·코스 이름 (알림 문구에 들어감) */
  itemTitle?: string
  /** kind === 'vote' 일 때: 가고 싶어요(want) / 패스(pass) */
  vote?: 'want' | 'pass'
  /** kind === 'course' 일 때: 코스에 담긴 장소 수 */
  stopCount?: number
}

interface PushSupport {
  supported: boolean
  ios: boolean
  standalone: boolean
  iosNeedsInstall: boolean
}

const SW_TIMEOUT_MS = 8000
const VAPID_KEY_TIMEOUT_MS = 6000

type NavigatorWithStandalone = Navigator & { standalone?: boolean }

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  if (/iPad|iPhone|iPod/i.test(navigator.userAgent)) return true
  // iPadOS 13+ 는 데스크톱 Safari UA 로 오지만 터치가 된다
  return navigator.platform === 'MacIntel' && (navigator.maxTouchPoints ?? 0) > 1
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return true
  } catch {
    // matchMedia 미지원
  }
  return (navigator as NavigatorWithStandalone).standalone === true
}

export function getPushSupport(): PushSupport {
  const ios = isIOSDevice()
  const standalone = isStandaloneMode()
  const supported =
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    typeof Notification !== 'undefined'
  return { supported, ios, standalone, iosNeedsInstall: ios && !standalone }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const output = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i)
  return output
}

function bufferToBase64Url(buffer: ArrayBuffer | null | undefined): string {
  if (!buffer) return ''
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** VAPID 공개키 — 빌드 환경변수(VITE_VAPID_PUBLIC_KEY) → 없으면 /api/push-config 에서 받아 온다 */
let vapidKeyPromise: Promise<string> | null = null

export async function getVapidPublicKey(): Promise<string> {
  const fromEnv = String(import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '').trim()
  if (fromEnv) return fromEnv
  if (vapidKeyPromise) return vapidKeyPromise
  vapidKeyPromise = (async () => {
    try {
      const controller = new AbortController()
      const timer = window.setTimeout(() => controller.abort(), VAPID_KEY_TIMEOUT_MS)
      const res = await fetch('/api/push-config', { cache: 'no-store', signal: controller.signal })
      window.clearTimeout(timer)
      if (!res.ok) return ''
      const json = (await res.json()) as { publicKey?: unknown }
      return typeof json.publicKey === 'string' ? json.publicKey.trim() : ''
    } catch {
      return ''
    }
  })()
  const key = await vapidKeyPromise
  if (!key) vapidKeyPromise = null
  return key
}

async function waitForServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) throw new Error('no-service-worker')
  const ready = navigator.serviceWorker.ready
  let timer = 0
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('service-worker-timeout')), SW_TIMEOUT_MS)
  })
  try {
    return await Promise.race([ready, timeout])
  } finally {
    if (timer) window.clearTimeout(timer)
  }
}

async function getCurrentSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    if (!reg) return null
    return await reg.pushManager.getSubscription()
  } catch {
    return null
  }
}

/** 지금 이 기기의 푸시 상태 — UI 스위치·안내 문구가 이 값을 따른다 */
export async function readPushStatus(): Promise<PushStatus> {
  const support = getPushSupport()
  if (support.iosNeedsInstall) return 'ios-install'
  if (!support.supported) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'default'
  const sub = await getCurrentSubscription()
  return sub ? 'subscribed' : 'unsubscribed'
}

function subscriptionKeys(sub: PushSubscription): { p256dh: string; auth: string } {
  let p256dh = ''
  let auth = ''
  try {
    p256dh = bufferToBase64Url(sub.getKey ? sub.getKey('p256dh') : null)
    auth = bufferToBase64Url(sub.getKey ? sub.getKey('auth') : null)
  } catch {
    p256dh = ''
    auth = ''
  }
  if (!p256dh || !auth) {
    try {
      const json = sub.toJSON()
      p256dh = p256dh || String(json.keys?.p256dh ?? '')
      auth = auth || String(json.keys?.auth ?? '')
    } catch {
      // 무시
    }
  }
  return { p256dh, auth }
}

/** 이 기기의 Push 구독을 내 계정 행으로 저장한다 (같은 기기에서 다른 계정이 로그인하면 endpoint 행을 넘겨받는다) */
async function saveSubscriptionToServer(sub: PushSubscription): Promise<void> {
  if (!supabase) throw new Error('로그인이 필요해요.')
  const { p256dh, auth } = subscriptionKeys(sub)
  if (!p256dh || !auth) throw new Error('구독 정보를 읽지 못했어요.')
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : ''

  // 1) SECURITY DEFINER RPC — endpoint 가 다른 계정 행이어도 로그인한 본인 것으로 안전하게 덮어쓴다
  const { error } = await supabase.rpc('save_push_subscription', {
    p_endpoint: sub.endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: userAgent,
  })
  if (!error) return

  // 2) 폴백: RPC 가 아직 없는 경우 테이블에 직접 upsert (RLS: 본인 행)
  const { data: sessionData } = await supabase.auth.getSession()
  const userId = sessionData.session?.user?.id
  if (!userId) throw new Error('로그인이 필요해요.')
  const { error: upsertError } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: sub.endpoint,
      p256dh,
      auth,
      user_agent: userAgent,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  )
  if (upsertError) throw new Error(upsertError.message)
}

/** 이 기기의 구독 행을 내 계정에서 지운다 (브라우저 구독 자체는 그대로) */
async function deleteSubscriptionRow(endpoint: string, userId: string): Promise<void> {
  if (!supabase) return
  const { error } = await supabase
    .from('push_subscriptions')
    .delete()
    .eq('endpoint', endpoint)
    .eq('user_id', userId)
  if (error) throw new Error(error.message)
}

/**
 * 알림 켜기 — 사용자 클릭(제스처) 안에서 곧바로 불러야 한다.
 * Notification.requestPermission() 을 첫 await 전에 호출해 iOS 에서도 권한 창이 뜨게 한다.
 */
export async function enablePushNotifications(): Promise<{ ok: boolean; error?: string }> {
  const support = getPushSupport()
  if (support.iosNeedsInstall) {
    return {
      ok: false,
      error: '아이폰은 홈 화면에 추가한 앱에서 알림을 받을 수 있어요. Safari 공유 → 홈 화면에 추가 후 열어 주세요.',
    }
  }
  if (!support.supported) {
    return { ok: false, error: '이 브라우저는 알림을 지원하지 않아요.' }
  }
  if (Notification.permission === 'denied') {
    return {
      ok: false,
      error: '알림이 차단돼 있어요 — 기기 설정 > 알림에서 코코플레이스를 허용으로 바꿔 주세요.',
    }
  }

  // ⚠️ 첫 await 보다 먼저 권한 요청 (사용자 제스처 연결 유지)
  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission !== 'granted') {
    return { ok: false, error: '알림 권한을 허용해야 공유방 소식을 받을 수 있어요.' }
  }

  try {
    const key = await getVapidPublicKey()
    if (!key) return { ok: false, error: '알림 서버가 아직 준비되지 않았어요.' }
    const reg = await waitForServiceWorker()
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(key),
      })
    }
    try {
      await saveSubscriptionToServer(sub)
    } catch (err) {
      console.warn('[코코플레이스] 푸시 구독 저장 실패:', err)
      try {
        await sub.unsubscribe()
      } catch {
        // 무시
      }
      return { ok: false, error: '알림 등록을 저장하지 못했어요 — 잠시 후 다시 시도해 주세요.' }
    }
    return { ok: true }
  } catch (err) {
    console.warn('[코코플레이스] 푸시 켜기 실패:', err)
    return { ok: false, error: '알림을 켜지 못했어요 — 잠시 후 다시 시도해 주세요.' }
  }
}

/** 알림 끄기 — 이 기기의 구독을 해지하고 내 계정의 구독 행을 지운다 */
export async function disablePushNotifications(userId: string | null): Promise<{ ok: boolean; error?: string }> {
  try {
    const reg = await navigator.serviceWorker.getRegistration()
    const sub = reg ? await reg.pushManager.getSubscription() : null
    if (sub) {
      if (userId) {
        try {
          await deleteSubscriptionRow(sub.endpoint, userId)
        } catch (err) {
          console.warn('[코코플레이스] 푸시 구독 행 삭제 실패(구독은 해지):', err)
        }
      }
      await sub.unsubscribe()
    }
    return { ok: true }
  } catch (err) {
    console.warn('[코코플레이스] 푸시 끄기 실패:', err)
    return { ok: false, error: '알림을 끄지 못했어요 — 잠시 후 다시 시도해 주세요.' }
  }
}

/**
 * 로그인했을 때 — 이미 알림이 켜져 있는 기기라면(권한 허용 + 구독 있음) 이 계정 행으로 다시 연결한다.
 * (로그아웃 때 계정 행만 지우고 브라우저 구독은 남겨 두므로, 다시 로그인하면 그대로 켜진 상태가 된다)
 */
export async function syncPushSubscriptionForUser(userId: string): Promise<void> {
  if (!userId) return
  try {
    const status = await readPushStatus()
    if (status !== 'subscribed') return
    const sub = await getCurrentSubscription()
    if (!sub) return
    await saveSubscriptionToServer(sub)
  } catch (err) {
    console.warn('[코코플레이스] 푸시 구독 동기화 실패(앱 동작에는 영향 없음):', err)
  }
}

/** 로그아웃 전 — 이 기기의 구독 행을 그 계정에서 떼어 낸다 (알림이 로그아웃한 계정으로 계속 가지 않게) */
export async function detachPushForUser(userId: string): Promise<void> {
  if (!userId || !supabase) return
  try {
    const sub = await getCurrentSubscription()
    if (!sub) return
    await deleteSubscriptionRow(sub.endpoint, userId)
  } catch (err) {
    console.warn('[코코플레이스] 로그아웃 시 푸시 구독 정리 실패:', err)
  }
}

/**
 * 같은 공유방의 다른 멤버들에게 알림 발송을 요청한다 — fire-and-forget.
 * 실패해도 조용히 경고만 남기고 장소·투표·코스 저장 흐름은 절대 막지 않는다.
 */
export async function notifyRoomMembers(input: PushNotifyInput): Promise<void> {
  try {
    if (!supabase) return
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) return
    const res = await fetch('/api/push-notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    })
    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      console.warn('[코코플레이스] 공유방 알림 요청 실패(저장은 그대로):', res.status, detail.slice(0, 160))
    }
  } catch (err) {
    console.warn('[코코플레이스] 공유방 알림 요청 오류(저장은 그대로):', err)
  }
}
