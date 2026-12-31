/**
 * 코코플레이스 — 웹 푸시 공개 설정 (Vercel 서버리스 함수)
 *
 *   GET /api/push-config  →  { publicKey: "<VAPID 공개키>", configured: true|false }
 *
 * 브라우저가 PushManager.subscribe({ applicationServerKey }) 에 넣을 VAPID 공개키만 내려준다.
 * 공개키는 비밀이 아니며(브라우저 번들에도 들어감), 비밀키(VAPID_PRIVATE_KEY)는 절대 내려주지 않는다.
 * 빌드 시 VITE_VAPID_PUBLIC_KEY 가 비어 있어도 배포 후 환경변수 변경만으로 동작하도록 이 함수를 둔다.
 */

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

function sendJson(res: ApiResponse, status: number, body: unknown, cacheSeconds = 0): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store')
  res.end(JSON.stringify(body))
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const method = (req.method ?? 'GET').toUpperCase()
  if (method === 'OPTIONS') {
    res.statusCode = 204
    res.setHeader('Allow', 'GET, OPTIONS')
    res.end()
    return
  }
  if (method !== 'GET' && method !== 'HEAD') {
    res.setHeader('Allow', 'GET')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'GET 요청만 지원해요.' })
    return
  }

  const publicKey = readEnv('VAPID_PUBLIC_KEY') || readEnv('VITE_VAPID_PUBLIC_KEY')
  // configured: 서버 발송까지 준비됐는지 — 비밀키 값은 내보내지 않고 존재 여부만 boolean 으로 알린다
  const configured = Boolean(publicKey && readEnv('VAPID_PRIVATE_KEY'))
  sendJson(res, 200, { publicKey, configured })
}
