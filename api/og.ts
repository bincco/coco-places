/**
 * 코코플레이스 — Vercel 서버리스 함수
 *
 *   GET /api/og?url=<인코딩된 http/https 링크>
 *
 * 링크의 OG 메타데이터(제목·설명·대표 이미지)를 서버에서 대신 읽어 CORS 없이 돌려줍니다.
 * 앱의 [📋 붙여넣기 & 채우기], [?add_url= 공유 단축어], [링크 확인] 이 이 함수를 호출합니다.
 * VITE_OG_FUNCTION_URL 환경변수가 비어 있으면 클라이언트(src/lib/og.ts)가 기본값으로 /api/og 를 사용합니다.
 *
 * 응답(성공 200): { title?: string, description?: string, image?: string, url: string, siteName?: string }
 * 응답(실패): { error: string, message: string }
 *
 * - 내부망(localhost·사설 IP 등) 주소는 SSRF 방지를 위해 차단합니다.
 * - 응답은 최대 512KB 까지만 읽고 6초 안에 끝내며, 실패해도 앱은 링크 칸만 채우고 계속 동작합니다.
 */

interface ApiRequest {
  method?: string
  url?: string
}

interface ApiResponse {
  statusCode: number
  setHeader(name: string, value: string): unknown
  end(body?: string): unknown
}

interface OgMeta {
  title?: string
  description?: string
  image?: string
  siteName?: string
}

const MAX_HTML_CHARS = 512 * 1024
const MAX_HTML_BYTES = 1024 * 1024
const FETCH_TIMEOUT_MS = 6000

function sendJson(res: ApiResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', status === 200 ? 's-maxage=3600, stale-while-revalidate=86400' : 'no-store')
  res.end(JSON.stringify(body))
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!host) return true
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return true
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])]
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
  }
  return false
}

function decodeEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const code = parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ''
    })
    .replace(/\s+/g, ' ')
    .trim()
}

function clean(value: string | undefined | null, maxLen = 300): string | undefined {
  if (!value) return undefined
  const text = decodeEntities(value)
  if (!text) return undefined
  return text.length > maxLen ? `${text.slice(0, maxLen)}…` : text
}

/** `<meta property="og:title" content="...">` 형태의 태그를 속성 순서와 관계없이 읽는다 */
function parseMetaTags(html: string): Record<string, string> {
  const found: Record<string, string> = {}
  const tagRe = /<meta\b[^>]*>/gi
  let tag: RegExpExecArray | null
  while ((tag = tagRe.exec(html)) !== null) {
    const raw = tag[0]
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g
    let key = ''
    let content = ''
    let attr: RegExpExecArray | null
    while ((attr = attrRe.exec(raw)) !== null) {
      const name = attr[1].toLowerCase()
      const val = attr[3] ?? attr[4] ?? attr[5] ?? ''
      if (name === 'property' || name === 'name' || name === 'itemprop') key = val.toLowerCase()
      else if (name === 'content') content = val
    }
    if (key && content && !(key in found)) found[key] = content
  }
  return found
}

function parseOgFromHtml(html: string, baseUrl: URL): OgMeta {
  const meta = parseMetaTags(html)
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const title = clean(
    meta['og:title'] || meta['twitter:title'] || meta['name'] || titleTag || undefined,
    160,
  )
  const description = clean(
    meta['og:description'] || meta['twitter:description'] || meta['description'] || undefined,
    400,
  )
  const rawImage = meta['og:image'] || meta['og:image:secure_url'] || meta['twitter:image'] || meta['twitter:image:src'] || undefined
  let image: string | undefined
  if (rawImage) {
    try {
      const resolved = new URL(decodeEntities(rawImage), baseUrl).toString()
      if (/^https?:\/\//i.test(resolved)) image = resolved
    } catch {
      // ignore invalid image url
    }
  }
  const siteName = clean(meta['og:site_name'] || undefined, 80)
  return { title, description, image, siteName }
}

function isYouTube(target: URL): boolean {
  const host = target.hostname.toLowerCase()
  return host === 'youtu.be' || host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com' || host.endsWith('.youtube.com')
}

/** YouTube oEmbed(공개, 키 불필요) — HTML 에서 OG 를 못 찾았을 때 보조로 사용 */
async function fetchYouTubeOEmbed(target: URL, signal: AbortSignal): Promise<OgMeta | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(target.toString())}&format=json`, {
      signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    const data = (await res.json()) as { title?: string; author_name?: string; thumbnail_url?: string }
    const title = clean(data.title, 160)
    const image = typeof data.thumbnail_url === 'string' && /^https?:\/\//i.test(data.thumbnail_url) ? data.thumbnail_url : undefined
    const description = clean(data.author_name ? `${data.author_name} · YouTube` : undefined, 200)
    if (!title && !image) return null
    return { title, description, image, siteName: 'YouTube' }
  } catch {
    return null
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'GET 요청만 지원합니다.' })
    return
  }

  let targetParam = ''
  try {
    const parsed = new URL(req.url ?? '/api/og', 'https://coco-places.vercel.app')
    targetParam = (parsed.searchParams.get('url') ?? '').trim()
  } catch {
    targetParam = ''
  }
  if (!targetParam) {
    sendJson(res, 400, { error: 'URL_REQUIRED', message: 'url 파라미터가 필요합니다.' })
    return
  }

  let target: URL
  try {
    target = new URL(targetParam)
  } catch {
    sendJson(res, 400, { error: 'INVALID_URL', message: '올바른 URL 형식이 아니에요.' })
    return
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    sendJson(res, 400, { error: 'INVALID_URL', message: 'http 또는 https 링크만 확인할 수 있어요.' })
    return
  }
  if (isPrivateHost(target.hostname)) {
    sendJson(res, 400, { error: 'BLOCKED_HOST', message: '내부 주소는 확인할 수 없어요.' })
    return
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    let html = ''
    let finalUrl = target
    let fetchOk = false
    let status = 0
    try {
      const response = await fetch(target.toString(), {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 CocoPlace/1.0',
          Accept: 'text/html,application/xhtml+xml,application/json;q=0.8,*/*;q=0.5',
          'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      })
      status = response.status
      fetchOk = response.ok
      finalUrl = new URL(response.url || target.toString())
      if (isPrivateHost(finalUrl.hostname)) {
        sendJson(res, 400, { error: 'BLOCKED_HOST', message: '내부 주소는 확인할 수 없어요.' })
        return
      }
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
      const contentLength = Number(response.headers.get('content-length') ?? '0')
      if (contentType.includes('application/json')) {
        const data = (await response.json()) as Record<string, unknown>
        const pick = (...keys: string[]): string | undefined => {
          for (const k of keys) {
            const v = data[k]
            if (typeof v === 'string' && v.trim()) return v
          }
          return undefined
        }
        const title = clean(pick('title', 'og_title', 'name'), 160)
        const description = clean(pick('description', 'og_description'), 400)
        const image = clean(pick('image', 'imageUrl', 'og_image', 'thumbnail_url'), 1000)
        if (title || description || image) {
          sendJson(res, 200, { title, description, image, url: finalUrl.toString() })
          return
        }
      } else if (status < 500 && (!contentLength || contentLength <= MAX_HTML_BYTES)) {
        // 404 등 오류 상태여도 HTML 에 OG·title 이 있으면(예: example.com/place 도 <title>Example Domain</title>) 활용한다
        const text = await response.text()
        html = text.slice(0, MAX_HTML_CHARS)
      }
    } catch (err) {
      if (!isYouTube(target)) {
        const aborted = (err as { name?: string } | null)?.name === 'AbortError'
        sendJson(res, aborted ? 504 : 502, {
          error: aborted ? 'TIMEOUT' : 'FETCH_FAILED',
          message: aborted ? '링크 응답이 너무 늦어요.' : '링크 페이지를 불러오지 못했어요.',
        })
        return
      }
    }

    let meta: OgMeta = html ? parseOgFromHtml(html, finalUrl) : {}
    if (isYouTube(target)) {
      // YouTube 페이지의 OG 는 봇/지역에 따라 "YouTube" 같은 사이트 이름만 올 수 있어
      // 공개 oEmbed(제목·썸네일)를 우선하고, HTML 에서 얻은 실제 설명은 살린다.
      const oembed = await fetchYouTubeOEmbed(target, controller.signal)
      if (oembed) {
        meta = {
          title: oembed.title || meta.title,
          description: oembed.description || meta.description,
          image: oembed.image || meta.image,
          siteName: oembed.siteName || meta.siteName,
        }
      }
    }

    // 로그인 벽 페이지가 사이트 이름(Instagram·YouTube 등)만 OG 제목으로 내려주는 경우는 찾지 못한 것으로 본다
    const GENERIC_TITLES = new Set(['instagram', 'youtube', 'tiktok', 'threads', 'facebook', 'x', 'naver', 'login', 'log in'])
    if (meta.title && GENERIC_TITLES.has(meta.title.toLowerCase()) && !meta.description && !meta.image) {
      meta = {}
    }

    if (!meta.title && !meta.description && !meta.image) {
      sendJson(res, 422, {
        error: 'OG_NOT_FOUND',
        message: fetchOk
          ? '페이지에서 제목·설명·대표 이미지를 찾지 못했어요. (로그인 벽이 있는 페이지일 수 있어요)'
          : `링크가 ${status || '오류'} 응답을 보냈어요.`,
      })
      return
    }

    sendJson(res, 200, {
      title: meta.title,
      description: meta.description,
      image: meta.image,
      siteName: meta.siteName,
      url: finalUrl.toString(),
    })
  } catch (err) {
    console.error('[og] 메타데이터 확인 실패:', err)
    sendJson(res, 500, { error: 'OG_FAILED', message: '링크 정보를 확인하지 못했어요.' })
  } finally {
    clearTimeout(timer)
  }
}
