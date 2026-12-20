/**
 * 코코플레이스 — 네이버 로그인 브리지 (Vercel 서버리스 함수)
 *
 *   GET /api/naver-auth?action=login          → 네이버 로그인 동의 화면으로 리다이렉트
 *   GET /api/naver-auth?code=…&state=…        → 네이버 콜백: 계정 확인 → Supabase 로그인 토큰 발급 → 앱으로 복귀
 *   GET /api/naver-auth                        → 사용법 안내(JSON)
 *
 * 동작:
 *   1) action=login: state 를 만들어 HttpOnly 쿠키에 저장하고
 *      https://nid.naver.com/oauth2.0/authorize 로 리다이렉트(redirect_uri = https://{host}/api/naver-auth)
 *   2) 콜백: state 쿠키와 쿼리 state 가 같은지 확인 → 네이버 토큰 교환 → 프로필(email·name·id) 조회
 *      → 이메일이 없으면 /?auth_error=naver_no_email
 *      → supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email }) 의 hashed_token 을
 *        /?naver_token_hash=<hashed_token> 으로 넘긴다. 앱(App.tsx)이 verifyOtp({ token_hash, type: 'magiclink' })
 *        로 세션을 만들고 URL 쿼리를 정리한다.
 *      → 계정이 없어 generateLink 가 실패하면 createUser 후 한 번 더 시도한다.
 *   3) 환경변수가 없으면 앱을 깨뜨리지 않고 /?auth_error=naver_not_configured 로 안내한다.
 *
 * 필요한 환경변수 (Vercel → Project Settings → Environment Variables, 서버 전용 · VITE_ 접두사 금지):
 *   NAVER_LOGIN_CLIENT_ID     = https://developers.naver.com → 내 애플리케이션 → Client ID (로그인 API)
 *   NAVER_LOGIN_CLIENT_SECRET = 같은 화면의 Client Secret
 *   VITE_SUPABASE_URL (또는 SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY = Supabase → Project Settings → API → service_role (절대 프론트에 노출 금지)
 *
 * 네이버 개발자 센터 애플리케이션의 Callback URL 에는
 *   https://<사이트 주소>/api/naver-auth
 * 를 등록해야 합니다. (예: https://coco-places.vercel.app/api/naver-auth)
 */

import { createClient } from '@supabase/supabase-js'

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

interface NaverProfile {
  id?: string
  email?: string
  name?: string
  nickname?: string
  profile_image?: string
}

interface NaverMePayload {
  resultcode?: string
  message?: string
  response?: NaverProfile
}

const NAVER_AUTHORIZE_URL = 'https://nid.naver.com/oauth2.0/authorize'
const NAVER_TOKEN_URL = 'https://nid.naver.com/oauth2.0/token'
const NAVER_PROFILE_URL = 'https://openapi.naver.com/v1/nid/me'
const STATE_COOKIE = 'coco_naver_oauth_state'
const STATE_MAX_AGE_SECONDS = 600
const UPSTREAM_TIMEOUT_MS = 9000

class UpstreamError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UpstreamError'
  }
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

function readCookie(req: ApiRequest, name: string): string {
  const header = getHeader(req, 'cookie')
  if (!header) return ''
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    const key = part.slice(0, eq).trim()
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim())
      } catch {
        return part.slice(eq + 1).trim()
      }
    }
  }
  return ''
}

/** 요청이 들어온 사이트 origin — redirect_uri 를 https://{host}/api/naver-auth 로 만든다 */
function requestOrigin(req: ApiRequest): string {
  const forwardedHost = getHeader(req, 'x-forwarded-host').split(',')[0]?.trim() ?? ''
  const host = forwardedHost || getHeader(req, 'host')
  const forwardedProto = getHeader(req, 'x-forwarded-proto').split(',')[0]?.trim() ?? ''
  const proto = forwardedProto || 'https'
  return host ? `${proto}://${host}` : ''
}

function generateState(): string {
  const cryptoObj = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  try {
    if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
      return cryptoObj.randomUUID().replace(/-/g, '')
    }
  } catch {
    // 아래 fallback 사용
  }
  let out = ''
  for (let i = 0; i < 32; i += 1) out += Math.floor(Math.random() * 16).toString(16)
  return out
}

function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

function redirect(res: ApiResponse, location: string, cookies: string[] = []): void {
  res.statusCode = 302
  res.setHeader('Location', location)
  res.setHeader('Cache-Control', 'no-store')
  if (cookies.length > 0) res.setHeader('Set-Cookie', cookies)
  res.end()
}

function stateCookie(state: string, maxAgeSeconds: number): string {
  return `${STATE_COOKIE}=${encodeURIComponent(state)}; Path=/api/naver-auth; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSeconds}`
}

async function fetchWithTimeout(url: string, init: RequestInit = {}): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw new UpstreamError('timeout')
    throw new UpstreamError(err instanceof Error ? err.message : 'network error')
  } finally {
    clearTimeout(timer)
  }
}

/** 네이버 토큰 응답은 JSON 이지만, 환경에 따라 쿼리 문자열로 올 수도 있어 둘 다 읽는다 */
function parseTokenPayload(text: string): Record<string, string> {
  const trimmed = text.trim()
  if (!trimmed) return {}
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>
      const out: Record<string, string> = {}
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === 'string' || typeof value === 'number') out[key] = String(value)
      }
      return out
    } catch {
      return {}
    }
  }
  const params = new URLSearchParams(trimmed)
  const out: Record<string, string> = {}
  params.forEach((value, key) => {
    out[key] = value
  })
  return out
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
  if (method !== 'GET') {
    res.setHeader('Allow', 'GET')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'GET 요청만 지원해요.' })
    return
  }

  let url: URL
  try {
    url = new URL(req.url ?? '/', 'http://localhost')
  } catch {
    url = new URL('http://localhost/')
  }

  const action = (url.searchParams.get('action') ?? '').trim().toLowerCase()
  const code = (url.searchParams.get('code') ?? '').trim()
  const stateParam = (url.searchParams.get('state') ?? '').trim()
  const oauthError = (url.searchParams.get('error') ?? '').trim()
  const oauthErrorDescription = (url.searchParams.get('error_description') ?? '').trim()

  const clientId = readEnv('NAVER_LOGIN_CLIENT_ID')
  const clientSecret = readEnv('NAVER_LOGIN_CLIENT_SECRET')
  const configured = Boolean(clientId && clientSecret)

  // ---------- 1) 로그인 시작: /api/naver-auth?action=login ----------
  if (action === 'login') {
    if (!configured) {
      // 환경변수가 아직 없을 때: 앱을 깨뜨리지 않고 앱 화면에서 한국어 안내를 띄운다
      redirect(res, '/?auth_error=naver_not_configured')
      return
    }
    const origin = requestOrigin(req)
    if (!origin) {
      sendJson(res, 500, {
        error: 'NAVER_HOST_MISSING',
        message: '요청 host 를 확인할 수 없어 redirect_uri 를 만들지 못했어요.',
      })
      return
    }
    const redirectUri = `${origin}/api/naver-auth`
    const state = generateState()
    const authorizeUrl = new URL(NAVER_AUTHORIZE_URL)
    authorizeUrl.searchParams.set('response_type', 'code')
    authorizeUrl.searchParams.set('client_id', clientId)
    authorizeUrl.searchParams.set('redirect_uri', redirectUri)
    authorizeUrl.searchParams.set('state', state)
    redirect(res, authorizeUrl.toString(), [stateCookie(state, STATE_MAX_AGE_SECONDS)])
    return
  }

  // ---------- 2) 네이버 콜백: ?code=…&state=… ----------
  if (oauthError || code || stateParam) {
    if (oauthError) {
      const errorCode = oauthError === 'access_denied' ? 'naver_denied' : 'naver_oauth_error'
      redirect(res, `/?auth_error=${errorCode}`, [stateCookie('', 0)])
      return
    }
    const supabaseUrl = (readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')).replace(/\/+$/, '')
    const serviceRoleKey = readEnv('SUPABASE_SERVICE_ROLE_KEY')
    if (!configured || !supabaseUrl || !serviceRoleKey) {
      redirect(res, '/?auth_error=naver_not_configured', [stateCookie('', 0)])
      return
    }
    if (!code || !stateParam) {
      redirect(res, '/?auth_error=naver_oauth_error', [stateCookie('', 0)])
      return
    }
    const savedState = readCookie(req, STATE_COOKIE)
    if (!savedState || savedState !== stateParam) {
      redirect(res, '/?auth_error=naver_state_mismatch', [stateCookie('', 0)])
      return
    }
    // state 쿠키는 한 번만 쓰도록 지운다
    const clearStateCookie = [stateCookie('', 0)]

    // 2-1) 액세스 토큰 교환
    let accessToken = ''
    try {
      const tokenUrl = new URL(NAVER_TOKEN_URL)
      tokenUrl.searchParams.set('grant_type', 'authorization_code')
      tokenUrl.searchParams.set('client_id', clientId)
      tokenUrl.searchParams.set('client_secret', clientSecret)
      tokenUrl.searchParams.set('code', code)
      tokenUrl.searchParams.set('state', stateParam)
      const tokenRes = await fetchWithTimeout(tokenUrl.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })
      const tokenText = await tokenRes.text()
      const tokenPayload = parseTokenPayload(tokenText)
      const token = tokenPayload.access_token ?? ''
      if (!tokenRes.ok || !token) {
        redirect(res, '/?auth_error=naver_token_failed', clearStateCookie)
        return
      }
      accessToken = token
    } catch {
      redirect(res, '/?auth_error=naver_token_failed', clearStateCookie)
      return
    }

    // 2-2) 프로필 조회 (email · name · id)
    let email = ''
    let name = ''
    let naverId = ''
    try {
      const meRes = await fetchWithTimeout(NAVER_PROFILE_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      })
      const meText = await meRes.text()
      let mePayload: NaverMePayload | null = null
      try {
        mePayload = meText ? (JSON.parse(meText) as NaverMePayload) : null
      } catch {
        mePayload = null
      }
      const profile = mePayload?.response
      if (!meRes.ok || !profile) {
        redirect(res, '/?auth_error=naver_profile_failed', clearStateCookie)
        return
      }
      email = String(profile.email ?? '').trim()
      name = String(profile.name ?? profile.nickname ?? '').trim()
      naverId = String(profile.id ?? '').trim()
    } catch {
      redirect(res, '/?auth_error=naver_profile_failed', clearStateCookie)
      return
    }
    if (!email) {
      redirect(res, '/?auth_error=naver_no_email', clearStateCookie)
      return
    }

    // 2-3) Supabase admin 으로 magiclink hashed_token 발급 (계정이 없으면 자동 생성/재시도)
    let hashedToken = ''
    try {
      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
      const first = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })
      if (!first.error && first.data?.properties?.hashed_token) {
        hashedToken = first.data.properties.hashed_token
      } else {
        // 계정이 아직 없으면 만들어 두고 한 번 더 발급한다 (이미 있으면 오류는 무시하고 아래에서 재시도)
        const metadata: Record<string, string> = {}
        if (name) metadata.full_name = name
        if (naverId) metadata.naver_id = naverId
        metadata.auth_provider = 'naver'
        await supabaseAdmin.auth.admin.createUser({
          email,
          email_confirm: true,
          user_metadata: metadata,
        })
        const second = await supabaseAdmin.auth.admin.generateLink({ type: 'magiclink', email })
        if (!second.error && second.data?.properties?.hashed_token) {
          hashedToken = second.data.properties.hashed_token
        }
      }
    } catch {
      hashedToken = ''
    }
    if (!hashedToken) {
      redirect(res, '/?auth_error=naver_link_failed', clearStateCookie)
      return
    }

    // 2-4) 앱으로 복귀 — 프론트가 verifyOtp({ token_hash, type: 'magiclink' }) 로 세션을 만든다
    redirect(res, `/?naver_token_hash=${encodeURIComponent(hashedToken)}`, clearStateCookie)
    return
  }

  // ---------- 3) 그 밖의 호출: 사용법 안내 ----------
  if (action) {
    sendJson(res, 400, {
      error: 'UNKNOWN_ACTION',
      message: '지원하지 않는 action 이에요. action=login 으로 로그인을 시작해 주세요.',
    })
    return
  }

  sendJson(res, 200, {
    service: 'coco-places-naver-auth',
    configured,
    oauthError: oauthErrorDescription || undefined,
    usage: {
      login: '/api/naver-auth?action=login',
      callback: '/api/naver-auth (네이버 개발자 센터 Callback URL 로 등록)',
    },
    missingEnv: [
      ...(clientId ? [] : ['NAVER_LOGIN_CLIENT_ID']),
      ...(clientSecret ? [] : ['NAVER_LOGIN_CLIENT_SECRET']),
      ...((readEnv('VITE_SUPABASE_URL') || readEnv('SUPABASE_URL')) ? [] : ['VITE_SUPABASE_URL']),
      ...(readEnv('SUPABASE_SERVICE_ROLE_KEY') ? [] : ['SUPABASE_SERVICE_ROLE_KEY']),
    ],
  })
}
