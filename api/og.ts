/**
 * 코코플레이스 — Vercel 서버리스 함수
 *
 *   GET /api/og?url=<인코딩된 http/https 링크>
 *
 * 링크의 OG 메타데이터(제목·설명·대표 이미지)를 서버에서 대신 읽어 CORS 없이 돌려줍니다.
 * 앱의 [📋 붙여넣기 & 채우기], [?add_url= 공유 단축어], [링크 확인] 이 이 함수를 호출합니다.
 * VITE_OG_FUNCTION_URL 환경변수가 비어 있으면 클라이언트(src/lib/og.ts)가 기본값으로 /api/og 를 사용합니다.
 *
 * 응답(성공 200): { title?: string, description?: string, image?: string, url: string, siteName?: string,
 *   mapUrl?: string, address?: string, placeHint?: string }
 * 응답(실패): { error: string, message: string }
 *
 * - 내부망(localhost·사설 IP 등) 주소는 SSRF 방지를 위해 차단합니다.
 * - 응답은 최대 512KB 까지만 읽고 6초 안에 끝내며, 실패해도 앱은 링크 칸만 채우고 계속 동작합니다.
 * - YouTube(youtube.com/watch·youtu.be·youtube.com/shorts)는 oEmbed(제목·썸네일)에 더해
 *   시청 페이지 HTML 을 최대 2MB 까지 스트리밍으로 읽어 ytInitialPlayerResponse 의
 *   shortDescription(더보기란)에서 지도 링크·한국 주소·가게 이름 힌트·요약을 함께 추출합니다.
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

/** YouTube 여러 URL 형태에서 영상 ID 를 꺼낸다. (watch?v=, youtu.be/, /shorts/, /live/, /embed/) */
function getYouTubeVideoId(target: URL): string | null {
  const host = target.hostname.toLowerCase()
  const valid = (id: string | null | undefined): string | null => {
    const v = (id ?? '').trim()
    return /^[A-Za-z0-9_-]{6,20}$/.test(v) ? v : null
  }
  if (host === 'youtu.be' || host === 'www.youtu.be') {
    return valid(target.pathname.split('/').filter(Boolean)[0])
  }
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host.endsWith('.youtube-nocookie.com')) {
    if (target.pathname === '/watch') return valid(target.searchParams.get('v'))
    const m = target.pathname.match(/^\/(?:shorts|live|embed|v)\/([^/?#]+)/)
    if (m) return valid(m[1])
  }
  return null
}

const YT_DESC_MAX_BYTES = 2 * 1024 * 1024

/** text[start] 가 여는 따옴표인 JSON 문자열을 디코딩한다. 아직 닫히지 않았으면 null */
function readJsonStringAt(text: string, start: number): string | null {
  if (text[start] !== '"') return null
  let out = ''
  for (let i = start + 1; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') return out
    if (ch !== '\\') {
      out += ch
      continue
    }
    const next = text[i + 1]
    if (next === undefined) return null
    switch (next) {
      case 'n':
        out += '\n'
        i++
        break
      case 'r':
        out += '\r'
        i++
        break
      case 't':
        out += '\t'
        i++
        break
      case 'b':
        out += '\b'
        i++
        break
      case 'f':
        out += '\f'
        i++
        break
      case '"':
        out += '"'
        i++
        break
      case '\\':
        out += '\\'
        i++
        break
      case '/':
        out += '/'
        i++
        break
      case 'u': {
        const hex = text.slice(i + 2, i + 6)
        if (hex.length < 4) return null
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null
        out += String.fromCharCode(parseInt(hex, 16))
        i += 5
        break
      }
      default:
        out += next
        i++
        break
    }
  }
  return null
}

/**
 * YouTube 시청 페이지 HTML 을 2MB 까지 스트리밍으로 읽어 `"shortDescription":"..."` 문자열을 찾는다.
 * 더보기란은 HTML 뒷부분에 있어 전체를 읽으면 느리므로, 찾는 즉시 읽기를 중단한다.
 */
async function fetchYouTubeShortDescription(videoId: string, signal: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=ko&gl=KR`, {
      method: 'GET',
      redirect: 'follow',
      signal,
      headers: {
        // 모바일 UA 로는 더보기란이 빠지거나 다른 구조로 내려올 때가 있어 데스크톱 UA 를 쓴다
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    })
    if (!res.ok || !res.body) return null
    const reader = res.body.getReader()
    const decoder = new TextDecoder('utf-8')
    // YouTube 는 페이지 구조에 따라 videoDetails.shortDescription 또는
    // ytInitialData 의 attributedDescription.content 에 더보기란을 내려준다.
    const markers = ['"shortDescription":"', '"attributedDescription":{"content":"']
    let buf = ''
    let bytes = 0
    let searchFrom = 0
    let result: string | null = null
    try {
      for (;;) {
        let hit: { idx: number; markerLen: number } | null = null
        for (const marker of markers) {
          const idx = buf.indexOf(marker, searchFrom)
          if (idx !== -1 && (hit === null || idx < hit.idx)) hit = { idx, markerLen: marker.length }
        }
        if (hit) {
          // 마커는 여는 따옴표까지 포함하므로 값은 마지막 따옴표 위치부터 읽는다
          const parsed = readJsonStringAt(buf, hit.idx + hit.markerLen - 1)
          if (parsed !== null) {
            if (parsed.trim()) {
              result = parsed
              break
            }
            // 빈 값이면 다음 위치부터 다시 찾는다
            searchFrom = hit.idx + hit.markerLen
            continue
          }
          // 아직 문자열이 닫히지 않음 — 아래에서 더 읽는다
        }
        if (bytes >= YT_DESC_MAX_BYTES) break
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        bytes += value.byteLength
        buf += decoder.decode(value, { stream: true })
      }
    } finally {
      try {
        await reader.cancel()
      } catch {
        // ignore cancel errors
      }
    }
    return result
  } catch {
    return null
  }
}

function isMapLink(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const host = u.hostname.toLowerCase()
    const path = u.pathname.toLowerCase()
    if (host === 'naver.me' || host === 'map.naver.com' || host.endsWith('.map.naver.com')) return true
    if (host === 'kko.to' || host.endsWith('.kko.to')) return true
    if (host === 'map.kakao.com' || host.endsWith('.map.kakao.com') || host === 'place.map.kakao.com') return true
    if (host === 'maps.app.goo.gl' || host.endsWith('.maps.app.goo.gl')) return true
    if (host === 'maps.google.com' || host.endsWith('.maps.google.com')) return true
    if (/(^|\.)google\.[a-z.]+$/.test(host) && path.startsWith('/maps')) return true
    return false
  } catch {
    return false
  }
}

const URL_IN_YT_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#@!$&'()*+,;=%\[\]]+/gi
const BARE_MAP_RE = /(?<![@\w.-])(?:naver\.me|map\.naver\.com|place\.map\.kakao\.com|map\.kakao\.com|kko\.to|maps\.app\.goo\.gl|(?:www\.)?google\.[a-z.]+\/maps)[^\s<>"'`]*/gi

/** 설명글에서 첫 번째 지도 링크(네이버지도·카카오맵·구글지도·kko.to 등)를 꺼낸다 */
function extractMapUrl(description: string): string | undefined {
  let m: RegExpExecArray | null
  URL_IN_YT_RE.lastIndex = 0
  while ((m = URL_IN_YT_RE.exec(description)) !== null) {
    const raw = m[0].replace(/[)\]}>,.;!'"]+$/g, '')
    if (isMapLink(raw)) return raw
  }
  BARE_MAP_RE.lastIndex = 0
  while ((m = BARE_MAP_RE.exec(description)) !== null) {
    const raw = `https://${m[0].replace(/[)\]}>,.;!'"]+$/g, '')}`
    if (isMapLink(raw)) return raw
  }
  return undefined
}

const PROVINCE_RE_SRC =
  '(?:서울(?:특별시)?|부산(?:광역시)?|대구(?:광역시)?|인천(?:광역시)?|광주(?:광역시)?|대전(?:광역시)?|울산(?:광역시)?|세종(?:특별자치시)?|경기도|경기|강원특별자치도|강원도|강원|충청북도|충북|충청남도|충남|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주특별자치도|제주도|제주)'
const ADMIN_TOKEN_SRC = `(?:${PROVINCE_RE_SRC}|[가-힣]{1,6}(?:특별시|광역시|특별자치시|특별자치도|시|군|구|읍|면|동))`
const ROAD_PART_SRC = '[가-힣A-Za-z0-9·]{1,12}(?:로|길)(?:\\s?\\d+(?:번)?길)?\\s*\\d+(?:-\\d+)?'
const JIBUN_PART_SRC = '[가-힣0-9]{1,10}(?:동|읍|면|리|가)\\s*\\d+(?:-\\d+)?(?:번지)?'
const ADDRESS_SRC = `(${ADMIN_TOKEN_SRC}(?:\\s+${ADMIN_TOKEN_SRC}){0,4})\\s*(?:${ROAD_PART_SRC}|${JIBUN_PART_SRC})`
const ADDRESS_RE = new RegExp(ADDRESS_SRC, 'g')
const ADDRESS_TEST_RE = new RegExp(ADDRESS_SRC)
const PROVINCE_ONLY_RE = new RegExp(`^${PROVINCE_RE_SRC}$`)
const CITY_DISTRICT_RE = /(특별시|광역시|특별자치시|특별자치도|도|시|군|구)$/

function normalizeAddressMatch(match: string): string | undefined {
  const cleaned = match.replace(/\s+/g, ' ').trim().replace(/[,.;]+$/, '')
  if (cleaned.length < 7) return undefined
  const tokens = cleaned.split(' ')
  // 앞쪽에 붙은 일반 단어(예: '친구', '오늘')를 떼고 도/광역시·시/군/구부터 주소로 본다
  const provinceIdx = tokens.findIndex((t) => PROVINCE_ONLY_RE.test(t))
  const cut = tokens.slice(provinceIdx > 0 ? provinceIdx : 0)
  if (!cut.some((t) => CITY_DISTRICT_RE.test(t))) return undefined
  const out = cut.join(' ')
  return out.length >= 7 ? out : undefined
}

/** 주소가 지도 링크(https://naver.me/…)와 같은 줄에 있어도 찾을 수 있게 URL·끝 구분 기호(: |)를 뗀 문자열 */
function stripUrlFromAddressLine(line: string): string {
  return line
    .replace(URL_IN_YT_RE, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s:：|]+$/g, '')
    .trim()
}

function findAddressMatch(line: string): { address: string; index: number; source: string } | undefined {
  const cleanedLine = stripUrlFromAddressLine(line)
  if (!cleanedLine) return undefined
  ADDRESS_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = ADDRESS_RE.exec(cleanedLine)) !== null) {
    const addr = normalizeAddressMatch(m[0])
    if (addr) return { address: addr, index: m.index, source: cleanedLine }
    if (m[0].length === 0) ADDRESS_RE.lastIndex++
  }
  return undefined
}

// 번지 없는 행정구역 폴백: '시/도 + 구/군/시' 또는 '구/군/시 + 동/읍/면/리/가' 최소 2단어
const FALLBACK_SIGUNGU_SRC = '[가-힣]{1,4}(?:구|군|시)'
const FALLBACK_DONG_SRC = '(?:[가-힣]{1,5}(?:동|읍|면|리)|[가-힣]{1,5}\\d+가)'
const FALLBACK_ADDR_SRC = `(?:(?:${PROVINCE_RE_SRC})\\s+${FALLBACK_SIGUNGU_SRC}(?:\\s+${FALLBACK_SIGUNGU_SRC})?(?:\\s+${FALLBACK_DONG_SRC}(?:\\s+${FALLBACK_DONG_SRC})?)?|${FALLBACK_SIGUNGU_SRC}(?:\\s+${FALLBACK_SIGUNGU_SRC})?\\s+${FALLBACK_DONG_SRC}(?:\\s+${FALLBACK_DONG_SRC})?)`
const FALLBACK_ADDR_RE = new RegExp(`(?<![가-힣A-Za-z0-9])${FALLBACK_ADDR_SRC}(?![가-힣A-Za-z0-9])`, 'g')
const FALLBACK_SIGUNGU_TOKEN_RE = new RegExp(`^${FALLBACK_SIGUNGU_SRC}$`)
const FALLBACK_DONG_TOKEN_RE = new RegExp(`^${FALLBACK_DONG_SRC}$`)
// 행정구역 접미사로 끝나지만 주소가 아닌 흔한 단어(오탐 제외)
const GENERIC_ADMIN_WORDS = new Set([
  '친구', '가구', '연구', '도구', '축구', '야구', '식구', '지구', '문구', '배구', '농구', '광구', '어구',
  '육군', '해군', '공군', '장군',
  '도시', '잠시', '혹시', '당시', '동시', '상시', '임시', '무시', '개시', '실시', '전시',
  '운동', '활동', '행동', '변동', '공동', '이동', '자동', '노동', '감동', '충동', '협동', '아동', '유동', '진동',
  '파동', '작동', '구동', '시동', '제동', '출동', '태동', '대동', '소동', '부동',
  '화면', '장면', '표면', '이면', '측면', '단면', '전면', '후면', '내면', '외면', '수면', '라면',
  '유리', '정리', '거리', '머리', '다리', '허리', '요리', '조리', '관리', '처리', '논리', '원리', '물리', '심리',
  '권리', '자리', '소리', '서리', '궁리', '빨리', '국가', '평가', '추가', '작가', '화가',
])
const ADDRESS_STOP_WORDS = new Set([
  '인근', '근처', '부근', '근방', '주변', '일대', '앞', '뒤', '옆', '건너편', '맞은편', '방면', '쪽', '부터', '까지',
])
const LANDMARK_TOKEN_RE =
  /(?:역|출구|입구|공원|시장|광장|대학교|대학|병원|학교|성당|교회|사찰|터미널|주차장|아파트|빌딩|타워|백화점|마트|센터|플라자|은행|약국|호텔|리조트|해수욕장|해변|계곡|저수지|항구|포구|사거리|교차로|오거리|정류장|박물관|미술관|도서관|체육관|경기장|휴게소|유원지|유적지|전망대|스카이워크|케이블카)$/
const LOCATION_CUE_RE = /(?:위치|주소|오시는\s?길|찾아오시는\s?길|location|address|📍|🚩|🏠|📌)/i

/** 폴백 매치 토큰을 '시도(+시군구…)' 또는 '시군구+동…' 형태만 남기고 자른다 */
function trimFallbackAddressTokens(tokens: string[]): string[] | undefined {
  const kept: string[] = []
  for (const token of tokens) {
    if (kept.length >= 4) break
    const prev = kept[kept.length - 1]
    if (!prev) {
      if (PROVINCE_ONLY_RE.test(token) || (FALLBACK_SIGUNGU_TOKEN_RE.test(token) && !GENERIC_ADMIN_WORDS.has(token))) {
        kept.push(token)
        continue
      }
      return undefined
    }
    if (kept.length === 1 && PROVINCE_ONLY_RE.test(prev)) {
      if (FALLBACK_SIGUNGU_TOKEN_RE.test(token) && !PROVINCE_ONLY_RE.test(token) && !GENERIC_ADMIN_WORDS.has(token)) {
        kept.push(token)
        continue
      }
      break
    }
    if (FALLBACK_DONG_TOKEN_RE.test(token) && !GENERIC_ADMIN_WORDS.has(token)) {
      kept.push(token)
      continue
    }
    // '경기 성남시 분당구'처럼 시군구 뒤에 구가 하나 더 오는 경우
    const chainAfterProvince = kept.slice(1)
    const sigunguChainOk = (chainAfterProvince.length > 0 ? chainAfterProvince : kept).every(
      (t) => FALLBACK_SIGUNGU_TOKEN_RE.test(t) && !PROVINCE_ONLY_RE.test(t) && !GENERIC_ADMIN_WORDS.has(t),
    )
    if (sigunguChainOk && FALLBACK_SIGUNGU_TOKEN_RE.test(token) && !PROVINCE_ONLY_RE.test(token) && !GENERIC_ADMIN_WORDS.has(token)) {
      kept.push(token)
      continue
    }
    break
  }
  if (kept.length < 2) return undefined
  // '시도 + 시군구' 또는 '시군구 + 동/읍/면/리/가' 최소 2단어인지 확인
  const firstIsProvince = PROVINCE_ONLY_RE.test(kept[0])
  const secondIsSigungu = FALLBACK_SIGUNGU_TOKEN_RE.test(kept[1]) && !PROVINCE_ONLY_RE.test(kept[1]) && !GENERIC_ADMIN_WORDS.has(kept[1])
  const secondIsDong = FALLBACK_DONG_TOKEN_RE.test(kept[1]) && !GENERIC_ADMIN_WORDS.has(kept[1])
  if (firstIsProvince ? !secondIsSigungu : !(secondIsSigungu || secondIsDong)) return undefined
  return kept
}

/** 행정구역 뒤에 붙은 역·출구 같은 랜드마크 토큰을 최대 3개까지 이어 붙인다 (예: '석계역 1번출구') */
function extractLandmarkTail(rest: string): string[] {
  const out: string[] = []
  for (const raw of rest.trim().split(/\s+/)) {
    if (!raw) break
    const token = raw.replace(/^[([{"'·~]+|[)\]}"'·~,.;:!?]+$/g, '')
    if (!token || ADDRESS_STOP_WORDS.has(token)) break
    if (token.length < 2 || token.length > 12) break
    if (LANDMARK_TOKEN_RE.test(token)) {
      out.push(token)
      if (out.length >= 3) break
      continue
    }
    // '1번 출구'처럼 숫자 토큰 뒤에 랜드마크가 이어지는 경우는 통과
    if (/^\d+(?:번|호)?$/.test(token) && out.length < 3) {
      out.push(token)
      continue
    }
    break
  }
  // 랜드마크 없이 숫자만 남았으면 버린다
  while (out.length > 0 && !out.some((t) => LANDMARK_TOKEN_RE.test(t))) out.pop()
  return out
}

function extractFallbackAddress(description: string): string | undefined {
  const lines = description
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  // 위치·주소 라벨, 📍·🚩 이모지, 지도 링크가 있는 줄을 먼저 보고, 없으면 전체 줄을 순서대로 본다
  const isCueLine = (l: string): boolean => LOCATION_CUE_RE.test(l) || Boolean(extractMapUrl(l))
  const ordered = [...lines.filter(isCueLine), ...lines.filter((l) => !isCueLine(l))]
  for (const rawLine of ordered) {
    const cleanedLine = stripUrlFromAddressLine(rawLine)
    if (!cleanedLine) continue
    FALLBACK_ADDR_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = FALLBACK_ADDR_RE.exec(cleanedLine)) !== null) {
      const kept = trimFallbackAddressTokens(m[0].split(/\s+/).filter(Boolean))
      if (kept) {
        const tail = extractLandmarkTail(cleanedLine.slice(m.index + m[0].length))
        return [...kept, ...tail].join(' ')
      }
      if (m[0].length === 0) FALLBACK_ADDR_RE.lastIndex++
    }
  }
  return undefined
}

/** 설명글 각 줄에서 한국 도로명·지번 주소 첫 번째를 꺼낸다. 예) '📍 대구 북구 옥산로 53' → '대구 북구 옥산로 53'
 *  번지가 없으면 '서울 노원구 월계동 석계역 1번출구' 같은 행정구역(+랜드마크) 폴백으로 찾는다. */
function extractAddress(description: string): string | undefined {
  for (const rawLine of description.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const hit = findAddressMatch(line)
    if (hit) return hit.address
  }
  return extractFallbackAddress(description)
}

function looksLikeAddress(text: string): boolean {
  const m = text.match(ADDRESS_TEST_RE)
  if (m && normalizeAddressMatch(m[0])) return true
  FALLBACK_ADDR_RE.lastIndex = 0
  let fb: RegExpExecArray | null
  while ((fb = FALLBACK_ADDR_RE.exec(text)) !== null) {
    if (trimFallbackAddressTokens(fb[0].split(/\s+/).filter(Boolean))) return true
    if (fb[0].length === 0) FALLBACK_ADDR_RE.lastIndex++
  }
  return false
}

const HINT_LABEL_RE =
  /(?:상호명?|가게\s*이름|가게명?|매장명?|장소명?|식당명?|카페명?|업체명?|업소명?|집\s*이름)\s*[:：]\s*(.+)$/
const HINT_LOCATION_LABEL_RE = /위치\s*[:：]\s*(.+)$/
const HINT_EMOJI_RE = /^\s*(?:📍|🏠|🏪|🏬)\s*(.+)$/
const HINT_KEYCAP_RE =
  /^\s*[^\p{L}\p{N}\n]{0,6}(?:[1-9]️⃣|[①-⑨]|[❶-❿]|[1-9][.)]|[1-9]위|👉🏻?|✍️?|\d{1,2}:\d{2})\s*(.+)$/u
const HINT_INFO_ONLY_RE =
  /(?:^|\s)(?:영업(?:\s?시간)?|오픈|주차|휴무|브레이크\s?타임|라스트\s?오더|전화|문의|예약|가격|메뉴|평일|주말|특징|설명)(?:\s|[:：]|$)/
const HINT_BLOCK_RE =
  /(?:spot\s*list|지도\s*공유|네이버\s*지도|카카오\s*맵|타임라인|목록|리스트|구독|좋아요|알림|댓글|채널|인스타|블로그|music|track|인트로|아웃트로|오프닝|엔딩|예고|하이라이트|지도$)/i
const HINT_ORDINAL_RE = /^(?:첫\s?번째|첫째|둘째|셋째|네\s?번째|다섯\s?번째|여섯\s?번째|일곱\s?번째|여덟\s?번째|아홉\s?번째|열\s?번째|[0-9]{1,2}\s?(?:번째|위|[.)]))\s*[,.:)\-]?\s*/u
const HINT_LABEL_ONLY_RE =
  /^(?:주소|위치|상호|상호명|가게|가게명|매장|매장명|장소|장소명|식당|식당명|카페|카페명|영업|영업시간|시간|가격|메뉴|전화|특징|설명|홈페이지|링크|번호|길찾기)$/u
const ADMIN_AREA_ONLY_RE =
  /^(?:[가-힣]{1,8}(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구|읍|면|동|리))(?:\s+[가-힣]{1,8}(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구|읍|면|동|리))*$/

function cleanPlaceHint(raw: string): string | undefined {
  let s = raw.trim()
  if (/^(?:상호|가게|매장|장소|식당|카페|위치|주소|영업|시간|가격|메뉴|전화|특징|설명)\s*[:：]/.test(s)) return undefined
  s = s.replace(URL_IN_YT_RE, ' ')
  s = s.replace(/(?:www\.)?[A-Za-z0-9-]+\.[a-z]{2,}(?:\/\S*)?/gi, ' ')
  s = s.replace(/[#@][A-Za-z0-9_.]+/g, ' ')
  s = s.replace(/\b\d{2,4}-\d{3,4}-\d{4}\b/g, ' ')
  // [☕ 제주감성 카페] 네시사분 → 앞 태그는 떼고, [칠곡 시호재시차] 처럼 괄호 전체가 이름이면 벗긴다
  if (/^\s*\[[^\]]+\]\s*$/u.test(s)) s = s.replace(/^\s*\[([^\]]+)\]\s*$/u, '$1').trim()
  else s = s.replace(/^\s*\[[^\]]*\]\s*/u, '')
  s = s.replace(/\([^)]*\)/g, ' ')
  s = s.replace(/[_]+/g, ' ')
  s = s.replace(/^[^\p{L}\p{N}]+/u, '')
  s = s.replace(HINT_ORDINAL_RE, '')
  s = s.replace(/[\s|/·,:;~-]+$/u, '')
  s = s.replace(/\s+/g, ' ').trim()
  // '카페 A, B, C' 처럼 여러 곳을 나열한 경우 첫 번째만 가게 이름으로 쓴다
  if ((s.match(/,/g) ?? []).length >= 2) s = s.split(',')[0].trim()
  if (s.length < 2 || s.length > 40) return undefined
  if (/[?!。]$/.test(s)) return undefined
  if (HINT_LABEL_ONLY_RE.test(s)) return undefined
  if (/\d{1,2}:\d{2}/.test(s)) return undefined
  if (HINT_INFO_ONLY_RE.test(s) || HINT_BLOCK_RE.test(s)) return undefined
  if (ADMIN_AREA_ONLY_RE.test(s)) return undefined
  if (/https?:\/\//i.test(s) || /www\./i.test(s)) return undefined
  if (looksLikeAddress(s)) return undefined
  return s
}

/**
 * 설명글에서 가게 이름 힌트를 찾는다.
 * 1) '상호·가게명·매장·장소·식당·카페' 같은 라벨 뒤 값
 * 2) 1️⃣·1)·👉·✍ 같은 목록 표시 줄인데 바로 아래에 주소·전화·지도 링크가 이어지는 경우(맛집 리스트 영상)
 * 3) 📍·🏠·🏪 줄에서 주소·시간·전화가 아닌 이름
 * 4) 주소 앞에 붙은 이름(예: '첫번째, 작산 - 제주 …')
 * 5) 주소 줄 바로 앞뒤의 짧은 이름 줄(예: '아소재\n경북 성주군 …')
 * 6) '위치:' 값(주소나 행정구역만 적힌 경우는 제외)
 */
function extractPlaceHint(description: string): string | undefined {
  const lines = description.split(/\r?\n/).map((l) => l.trim())
  const hasPlaceAfter = (i: number): boolean => {
    const next = lines.slice(i + 1, i + 3).join('\n')
    return (
      Boolean(extractAddress(next)) ||
      /(?:\b\d{2,4}-\d{3,4}-\d{4}\b|[☎📞])/.test(next) ||
      Boolean(extractMapUrl(next))
    )
  }
  // 1) 라벨이 붙은 줄
  for (const line of lines) {
    const m = line.match(HINT_LABEL_RE)
    if (!m) continue
    const hint = cleanPlaceHint(m[1])
    if (hint) return hint
  }
  // 2) 📍·🏠 같은 이모지로 시작하는 줄 (주소·영업시간 줄은 cleanPlaceHint 에서 걸러진다)
  for (const line of lines) {
    const m = line.match(HINT_EMOJI_RE)
    if (!m) continue
    const hint = cleanPlaceHint(m[1])
    if (hint) return hint
  }
  // 3) 1️⃣·1)·👉·✍·타임스탬프 목록 줄 + 뒤따르는 주소·전화·지도 링크 줄
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HINT_KEYCAP_RE)
    if (!m) continue
    if (!hasPlaceAfter(i)) continue
    const hint = cleanPlaceHint(m[1])
    if (hint) return hint
  }
  // 4) 주소와 같은 줄에서 주소 앞에 적힌 이름
  for (const line of lines) {
    const hit = findAddressMatch(line)
    if (!hit || hit.index <= 0) continue
    const hint = cleanPlaceHint(hit.source.slice(0, hit.index))
    if (hint) return hint
  }
  // 5) 주소 줄 바로 앞뒤의 짧은 한 줄 이름
  for (let i = 0; i < lines.length; i++) {
    if (!findAddressMatch(lines[i])) continue
    for (const j of [i - 1, i + 1]) {
      const neighbor = lines[j]
      if (!neighbor || neighbor.length > 40) continue
      if (/https?:\/\//i.test(neighbor) || neighbor.startsWith('#') || findAddressMatch(neighbor)) continue
      const hint = cleanPlaceHint(neighbor)
      if (hint) return hint
    }
  }
  // 6) '위치:' 값
  for (const line of lines) {
    const m = line.match(HINT_LOCATION_LABEL_RE)
    if (!m) continue
    const hint = cleanPlaceHint(m[1])
    if (hint) return hint
  }
  return undefined
}

function summarizeShortDescription(text: string, maxLen = 220): string | undefined {
  const compact = text
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!compact) return undefined
  if (compact.length <= maxLen) return compact
  return `${compact.slice(0, maxLen - 1).trimEnd()}…`
}

interface YouTubeDescriptionInfo {
  description?: string
  mapUrl?: string
  address?: string
  placeHint?: string
}

function extractYouTubeDescriptionInfo(shortDescription: string): YouTubeDescriptionInfo {
  return {
    description: summarizeShortDescription(shortDescription),
    mapUrl: extractMapUrl(shortDescription),
    address: extractAddress(shortDescription),
    placeHint: extractPlaceHint(shortDescription),
  }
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
    const ytVideoId = isYouTube(target) ? getYouTubeVideoId(target) : null
    let html = ''
    let finalUrl = target
    let fetchOk = false
    let status = 0
    if (!ytVideoId) {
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
    }

    let meta: OgMeta = html ? parseOgFromHtml(html, finalUrl) : {}
    let ytExtra: YouTubeDescriptionInfo | null = null
    if (isYouTube(target)) {
      // YouTube 페이지의 OG 는 봇/지역에 따라 "YouTube" 같은 사이트 이름만 올 수 있어
      // 공개 oEmbed(제목·썸네일)와 스트리밍으로 읽은 더보기란(shortDescription)을 함께 쓴다.
      const watchUrl = ytVideoId ? `https://www.youtube.com/watch?v=${ytVideoId}` : target.toString()
      const [oembed, shortDescription] = await Promise.all([
        fetchYouTubeOEmbed(new URL(watchUrl), controller.signal),
        ytVideoId ? fetchYouTubeShortDescription(ytVideoId, controller.signal) : Promise.resolve(null),
      ])
      if (oembed) {
        meta = {
          title: oembed.title || meta.title,
          description: oembed.description || meta.description,
          image: oembed.image || meta.image,
          siteName: oembed.siteName || meta.siteName,
        }
      }
      if (shortDescription) {
        ytExtra = extractYouTubeDescriptionInfo(shortDescription)
        if (ytExtra.description) meta.description = ytExtra.description
      }
      finalUrl = new URL(watchUrl)
      fetchOk = Boolean(oembed || shortDescription)
      if (fetchOk) status = 200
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
      ...(ytExtra?.mapUrl ? { mapUrl: ytExtra.mapUrl } : {}),
      ...(ytExtra?.address ? { address: ytExtra.address } : {}),
      ...(ytExtra?.placeHint ? { placeHint: ytExtra.placeHint } : {}),
    })
  } catch (err) {
    console.error('[og] 메타데이터 확인 실패:', err)
    sendJson(res, 500, { error: 'OG_FAILED', message: '링크 정보를 확인하지 못했어요.' })
  } finally {
    clearTimeout(timer)
  }
}
