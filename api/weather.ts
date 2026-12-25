/**
 * 코코플레이스 — Vercel 서버리스 함수
 *
 *   GET /api/weather?lat=<위도>&lng=<경도>&date=<YYYY-MM-DD, 선택>
 *
 * 날씨 조회:
 *   - 국내 좌표(32.5<=lat<=39.0, 124.0<=lng<=132.5)이고 요청 날짜가 오늘~+3일(Asia/Seoul 기준)이면
 *     기상청 단기예보 조회서비스(getVilageFcst)를 사용하고, 오늘이면 초단기실황(getUltraSrtNcst)도 함께 조회해
 *     현재 기온(T1H)·강수형태(PTY)·하늘상태(SKY)·최고(TMX)/최저(TMN)·강수확률(POP max)을 뽑는다.
 *   - 기상청 키 미등록·오류·데이터 없음, 4~16일 뒤 예보, 해외 좌표는 Open-Meteo 로 서버에서 즉시 폴백한다.
 *   - 두 경로 모두 같은 JSON 스키마로 응답한다.
 *
 * 필요한 환경변수 (Vercel → Project Settings → Environment Variables):
 *   KMA_API_KEY = 공공데이터포털(data.go.kr) > 기상청_단기예보 조회서비스 > 일반 인증키(Decoding)
 *
 * 응답(성공 200):
 *   {
 *     source: 'kma' | 'open-meteo',
 *     date: 'YYYY-MM-DD',
 *     isToday: boolean,
 *     temp: number | null,        // 현재 기온(°C) — 오늘일 때만, 아니면 null
 *     tempMin: number | null,     // 최저 기온(°C)
 *     tempMax: number | null,     // 최고 기온(°C)
 *     precipProb: number | null,  // 강수확률 최대(%)
 *     condition: string,          // '맑음' 등 짧은 한국어 상태
 *     emoji: string,
 *     code: number,               // WMO 호환 코드(0 맑음, 2 구름많음, 3 흐림, 61 비 …)
 *     kma?: { nx, ny, baseDate, baseTime, ncstBaseDate?, ncstBaseTime? },
 *     fallbackReason?: string,    // Open-Meteo 로 폴백한 이유(디버그용)
 *     fetchedAt: string
 *   }
 * 응답(실패): { error: string, message: string }
 */

// @vercel/node·@types/node 패키지 없이도 tsc --noEmit 이 통과하도록
// Vercel Node 런타임이 넘겨주는 요청/응답의 최소 호환 타입만 직접 정의합니다.
interface ApiRequest {
  method?: string
  url?: string
}

interface ApiResponse {
  statusCode: number
  setHeader(name: string, value: string): unknown
  end(body?: string): unknown
}

type WeatherSource = 'kma' | 'open-meteo'

interface ConditionInfo {
  emoji: string
  label: string
  code: number
}

interface WeatherResult {
  source: WeatherSource
  date: string
  isToday: boolean
  temp: number | null
  tempMin: number | null
  tempMax: number | null
  precipProb: number | null
  condition: string
  emoji: string
  code: number
}

interface KmaItem {
  baseDate?: string
  baseTime?: string
  category?: string
  fcstDate?: string
  fcstTime?: string
  fcstValue?: string
  nx?: number
  ny?: number
  obsrValue?: string
}

interface KmaEnvelope {
  response?: {
    header?: { resultCode?: string; resultMsg?: string }
    body?: {
      items?: { item?: KmaItem | KmaItem[] | null } | string
    }
  }
}

interface OpenMeteoResponse {
  current?: { time?: string; temperature_2m?: number | null; weather_code?: number | null }
  daily?: {
    time?: string[]
    weather_code?: Array<number | null>
    temperature_2m_max?: Array<number | null>
    temperature_2m_min?: Array<number | null>
    precipitation_probability_max?: Array<number | null>
  }
}

const KMA_HOST = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0'
const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast'
const KMA_TIMEOUT_MS = 8000
const OPEN_METEO_TIMEOUT_MS = 8000
/** Asia/Seoul 은 UTC+9 (서머타임 없음) */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000
/** 단기예보 발표시각(0200·0500·…·2300) — 내림차순 */
const KMA_VILLAGE_BASE_TIMES = [2300, 2000, 1700, 1400, 1100, 800, 500, 200]
/** 기상청 발표시각 + 약 10분 뒤부터 확정 데이터를 조회할 수 있다 */
const KMA_PUBLISH_DELAY_MIN = 10
/** 초단기실황은 매시 약 40분 뒤부터 조회할 수 있다 */
const KMA_NCST_PUBLISH_DELAY_MIN = 40
/** 단기예보(동네예보)가 커버하는 오늘~+3일 */
const KMA_RANGE_DAYS = 3
/** Open-Meteo 가 커버하는 오늘 포함 16일 */
const OPEN_METEO_RANGE_DAYS = 16
const CACHE_CONTROL_OK = 'public, s-maxage=900, stale-while-revalidate=1800'

function envValue(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  return (proc?.env?.[name] ?? '').trim()
}

function sendJson(res: ApiResponse, status: number, body: unknown, cacheControl?: string): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', cacheControl ?? 'no-store')
  res.end(JSON.stringify(body))
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value)
}

function pad4(value: number): string {
  if (value < 10) return `000${value}`
  if (value < 100) return `00${value}`
  if (value < 1000) return `0${value}`
  return String(value)
}

function formatDate(y: number, m: number, d: number): string {
  return `${y}-${pad2(m)}-${pad2(d)}`
}

function compactDate(date: string): string {
  return date.replace(/-/g, '')
}

interface KstNow {
  y: number
  m: number
  d: number
  hh: number
  mm: number
  /** YYYY-MM-DD (Asia/Seoul) */
  date: string
}

function kstNow(at: number = Date.now()): KstNow {
  const t = new Date(at + KST_OFFSET_MS)
  const y = t.getUTCFullYear()
  const m = t.getUTCMonth() + 1
  const d = t.getUTCDate()
  return { y, m, d, hh: t.getUTCHours(), mm: t.getUTCMinutes(), date: formatDate(y, m, d) }
}

/** Asia/Seoul 벽시계를 UTC 밀리초처럼 다루는 값(비교·뺄셈 전용) */
function kstWallMs(y: number, m: number, d: number, hh: number, mm: number): number {
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0)
}

function dayDiff(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000)
}

function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
}

function numValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

/** 기상청 단기예보 LCC 격자 변환(기상청 공식 DFS 공식) */
function latLngToGrid(lat: number, lng: number): [number, number] {
  const RE = 6371.00877
  const GRID = 5.0
  const SLAT1 = 30.0
  const SLAT2 = 60.0
  const OLON = 126.0
  const OLAT = 38.0
  const XO = 43
  const YO = 136
  const DEGRAD = Math.PI / 180.0
  const re = RE / GRID
  const slat1 = SLAT1 * DEGRAD
  const slat2 = SLAT2 * DEGRAD
  const olon = OLON * DEGRAD
  const olat = OLAT * DEGRAD
  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5)
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn)
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5)
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5)
  ro = (re * sf) / Math.pow(ro, sn)
  let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5)
  ra = (re * sf) / Math.pow(ra, sn)
  let theta = lng * DEGRAD - olon
  if (theta > Math.PI) theta -= 2.0 * Math.PI
  if (theta < -Math.PI) theta += 2.0 * Math.PI
  theta *= sn
  const x = Math.floor(ra * Math.sin(theta) + XO + 0.5)
  const y = Math.floor(ro - ra * Math.cos(theta) + YO + 0.5)
  return [x, y]
}

interface KmaBase {
  baseDate: string
  baseTime: string
}

/** 현재 시각(Asia/Seoul) 기준 최신 확정 단기예보 발표시각 후보(내림차순) */
function villageBaseCandidates(now: KstNow, count = 2): KmaBase[] {
  const cutoff = kstWallMs(now.y, now.m, now.d, now.hh, now.mm) - KMA_PUBLISH_DELAY_MIN * 60000
  const out: KmaBase[] = []
  for (let offset = 0; offset >= -2 && out.length < count; offset -= 1) {
    const day = new Date(Date.UTC(now.y, now.m - 1, now.d + offset))
    const y = day.getUTCFullYear()
    const m = day.getUTCMonth() + 1
    const d = day.getUTCDate()
    for (const bt of KMA_VILLAGE_BASE_TIMES) {
      const cand = kstWallMs(y, m, d, Math.floor(bt / 100), bt % 100)
      if (cand <= cutoff) out.push({ baseDate: compactDate(formatDate(y, m, d)), baseTime: pad4(bt) })
      if (out.length >= count) break
    }
  }
  return out
}

/** 현재 시각 기준 최신 초단기실황 발표시각(매시 정각, backHours 만큼 이전) */
function ncstBase(now: KstNow, backHours = 0): KmaBase {
  const t = new Date(
    kstWallMs(now.y, now.m, now.d, now.hh, now.mm) - KMA_NCST_PUBLISH_DELAY_MIN * 60000 - backHours * 3600000,
  )
  return {
    baseDate: compactDate(
      formatDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()),
    ),
    baseTime: `${pad2(t.getUTCHours())}00`,
  }
}

interface FetchTextResult {
  status: number
  ok: boolean
  body: string
}

async function fetchText(url: string, timeoutMs: number): Promise<FetchTextResult | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json, text/plain, */*' },
    })
    const body = await res.text()
    return { status: res.status, ok: res.ok, body }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

function parseKmaEnvelope(text: string): { code: string; msg: string; items: KmaItem[] } {
  try {
    const json = JSON.parse(text) as KmaEnvelope
    const header = json.response?.header
    const code = String(header?.resultCode ?? '')
    const msg = String(header?.resultMsg ?? '')
    const raw = json.response?.body?.items
    const item = raw && typeof raw === 'object' ? raw.item : undefined
    const items = Array.isArray(item) ? item : item ? [item] : []
    return { code, msg, items }
  } catch {
    return { code: 'PARSE_ERROR', msg: 'invalid json', items: [] }
  }
}

/** 키 오류(재시도해도 무의미) vs 일시 오류(이전 발표시각 재시도 가능) */
function isKmaKeyError(code: string): boolean {
  return ['10', '20', '21', '22', '30', '31', '32', '33'].includes(code)
}

function kmaUrl(path: string, serviceKey: string, base: KmaBase, nx: number, ny: number): string {
  const params = new URLSearchParams({
    serviceKey,
    pageNo: '1',
    numOfRows: path === 'getVilageFcst' ? '1000' : '100',
    dataType: 'JSON',
    base_date: base.baseDate,
    base_time: base.baseTime,
    nx: String(nx),
    ny: String(ny),
  })
  return `${KMA_HOST}/${path}?${params.toString()}`
}

interface KmaFetchResult {
  base: KmaBase
  items: KmaItem[]
  error: string
}

async function fetchVillageForecast(
  serviceKey: string,
  nx: number,
  ny: number,
  now: KstNow,
): Promise<KmaFetchResult> {
  const candidates = villageBaseCandidates(now, 2)
  let lastError = 'NO_CANDIDATE'
  for (const base of candidates) {
    const res = await fetchText(kmaUrl('getVilageFcst', serviceKey, base, nx, ny), KMA_TIMEOUT_MS)
    if (!res) {
      lastError = 'NETWORK'
      continue
    }
    const parsed = parseKmaEnvelope(res.body)
    if (res.ok && parsed.code === '00' && parsed.items.length > 0) {
      return { base, items: parsed.items, error: '' }
    }
    lastError = parsed.code ? `${parsed.code}:${parsed.msg}` : `HTTP_${res.status}`
    if (isKmaKeyError(parsed.code)) break
    // 게이트웨이가 바로 거절하는 경우(키 오류 등)는 이전 발표시각으로 재시도해도 같으므로 중단
    if (!res.ok && [400, 401, 403].includes(res.status)) break
  }
  return { base: candidates[0] ?? { baseDate: compactDate(now.date), baseTime: '2300' }, items: [], error: lastError }
}

async function fetchUltraSrtNcst(
  serviceKey: string,
  nx: number,
  ny: number,
  now: KstNow,
): Promise<KmaFetchResult | null> {
  for (let back = 0; back <= 1; back += 1) {
    const base = ncstBase(now, back)
    const res = await fetchText(kmaUrl('getUltraSrtNcst', serviceKey, base, nx, ny), KMA_TIMEOUT_MS)
    if (!res) continue
    const parsed = parseKmaEnvelope(res.body)
    if (res.ok && parsed.code === '00' && parsed.items.length > 0) {
      return { base, items: parsed.items, error: '' }
    }
    // NODATA(03)·타임아웃(05)이면 한 시간 이전 발표로 재시도, 키 오류 등은 중단
    if (parsed.code && !['03', '05'].includes(parsed.code)) break
  }
  return null
}

/** 기상청 강수형태(PTY) + 하늘상태(SKY) → 이모지·한국어 상태·WMO 호환 코드 */
function kmaCondition(pty: number, sky: number): ConditionInfo {
  if (pty === 1) return { emoji: '🌧️', label: '비', code: 61 }
  if (pty === 2) return { emoji: '🌨️', label: '비 또는 눈', code: 71 }
  if (pty === 3) return { emoji: '🌨️', label: '눈', code: 71 }
  if (pty === 4) return { emoji: '🌦️', label: '소나기', code: 80 }
  if (pty === 5) return { emoji: '🌦️', label: '빗방울', code: 51 }
  if (pty === 6) return { emoji: '🌨️', label: '빗방울눈날림', code: 71 }
  if (pty === 7) return { emoji: '🌨️', label: '눈날림', code: 71 }
  if (sky === 1) return { emoji: '☀️', label: '맑음', code: 0 }
  if (sky === 3) return { emoji: '⛅', label: '구름 많음', code: 2 }
  if (sky === 4) return { emoji: '☁️', label: '흐림', code: 3 }
  return { emoji: '🌡️', label: '날씨', code: 0 }
}

interface KmaSlot {
  pty: number
  sky: number
  tmp: number | null
}

function buildKmaResult(args: {
  target: string
  isToday: boolean
  now: KstNow
  villageItems: KmaItem[]
  ncstItems: KmaItem[] | null
}): WeatherResult | null {
  const { target, isToday, now, villageItems, ncstItems } = args
  const targetCompact = compactDate(target)
  const dayItems = villageItems.filter((item) => item.fcstDate === targetCompact)
  if (dayItems.length === 0) return null

  const temps: number[] = []
  const pops: number[] = []
  let tmn: number | null = null
  let tmx: number | null = null
  const slots = new Map<string, KmaSlot>()
  for (const item of dayItems) {
    const category = String(item.category ?? '')
    if (category === 'TMP') {
      const value = numValue(item.fcstValue)
      if (value !== null) temps.push(value)
    } else if (category === 'POP') {
      const value = numValue(item.fcstValue)
      if (value !== null) pops.push(value)
    } else if (category === 'TMN') {
      tmn = numValue(item.fcstValue) ?? tmn
    } else if (category === 'TMX') {
      tmx = numValue(item.fcstValue) ?? tmx
    } else if (category === 'PTY' || category === 'SKY' || category === 'TMP') {
      const time = String(item.fcstTime ?? '')
      if (!time) continue
      const slot = slots.get(time) ?? { pty: 0, sky: 0, tmp: null }
      const value = numValue(item.fcstValue)
      if (category === 'PTY') slot.pty = value ?? 0
      else if (category === 'SKY') slot.sky = value ?? 0
      else slot.tmp = value
      slots.set(time, slot)
    }
  }

  let tempMin: number | null = tmn ?? (temps.length > 0 ? Math.min(...temps) : null)
  let tempMax: number | null = tmx ?? (temps.length > 0 ? Math.max(...temps) : null)
  if (tempMin !== null && tempMax !== null && tempMin > tempMax) {
    const swap = tempMin
    tempMin = tempMax
    tempMax = swap
  }
  const precipProb = pops.length > 0 ? Math.max(...pops) : null
  const times = [...slots.keys()].sort()

  let temp: number | null = null
  let condition: ConditionInfo

  if (isToday) {
    const ncstMap = new Map<string, string>()
    for (const item of ncstItems ?? []) {
      if (item.category) ncstMap.set(String(item.category), String(item.obsrValue ?? ''))
    }
    temp = numValue(ncstMap.get('T1H'))
    const ncstPty = numValue(ncstMap.get('PTY'))

    const hourKey = `${pad2(now.hh)}00`
    let currentSlot: KmaSlot | undefined = slots.get(hourKey)
    if (!currentSlot) {
      const past = times.filter((t) => t <= hourKey)
      const nearest = past.length > 0 ? past[past.length - 1] : times[0]
      currentSlot = nearest ? slots.get(nearest) : undefined
    }
    const pty = ncstPty !== null ? ncstPty : currentSlot?.pty ?? 0
    const sky = currentSlot?.sky ?? 1
    condition = kmaCondition(pty, sky)
    if (temp === null) temp = currentSlot?.tmp ?? null
  } else {
    const daytime = times.filter((t) => {
      const hour = Number(t.slice(0, 2))
      return hour >= 6 && hour <= 21
    })
    const pool = daytime.length > 0 ? daytime : times
    const precipTimes = pool.filter((t) => (slots.get(t)?.pty ?? 0) > 0)
    if (precipTimes.length > 0) {
      const counts = new Map<number, number>()
      for (const t of precipTimes) {
        const pty = slots.get(t)?.pty ?? 0
        counts.set(pty, (counts.get(pty) ?? 0) + 1)
      }
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]
      condition = kmaCondition(best ? best[0] : 1, 0)
    } else {
      const counts = new Map<number, number>()
      for (const t of pool) {
        const sky = slots.get(t)?.sky || 1
        counts.set(sky, (counts.get(sky) ?? 0) + 1)
      }
      // 같으면 더 흐린 쪽(4 흐림 > 3 구름많음 > 1 맑음)을 고른다
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]
      condition = kmaCondition(0, best ? best[0] : 1)
    }
  }

  return {
    source: 'kma',
    date: target,
    isToday,
    temp: isToday ? temp : null,
    tempMin,
    tempMax,
    precipProb,
    condition: condition.label,
    emoji: condition.emoji,
    code: condition.code,
  }
}

/** WMO 날씨 코드(Open-Meteo) → 이모지 + 짧은 한국어 상태 */
function describeWmoCode(code: number): ConditionInfo {
  if (code === 0) return { emoji: '☀️', label: '맑음', code: 0 }
  if (code === 1) return { emoji: '🌤️', label: '대체로 맑음', code: 1 }
  if (code === 2) return { emoji: '⛅', label: '구름 조금', code: 2 }
  if (code === 3) return { emoji: '☁️', label: '흐림', code: 3 }
  if (code === 45 || code === 48) return { emoji: '🌫️', label: '안개', code }
  if (code >= 51 && code <= 57) return { emoji: '🌦️', label: '이슬비', code }
  if (code >= 61 && code <= 67) return { emoji: '🌧️', label: '비', code }
  if (code >= 71 && code <= 77) return { emoji: '🌨️', label: '눈', code }
  if (code >= 80 && code <= 82) return { emoji: '🌦️', label: '소나기', code }
  if (code === 85 || code === 86) return { emoji: '🌨️', label: '소낙눈', code }
  if (code >= 95) return { emoji: '⛈️', label: '뇌우', code }
  return { emoji: '🌡️', label: '날씨', code }
}

async function fetchOpenMeteo(
  lat: number,
  lng: number,
  target: string,
  isToday: boolean,
): Promise<WeatherResult | null> {
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lng.toFixed(4),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    start_date: target,
    end_date: target,
  })
  const res = await fetchText(`${OPEN_METEO_ENDPOINT}?${params.toString()}`, OPEN_METEO_TIMEOUT_MS)
  if (!res || !res.ok) return null
  let data: OpenMeteoResponse
  try {
    data = JSON.parse(res.body) as OpenMeteoResponse
  } catch {
    return null
  }
  const daily = data.daily
  const times = Array.isArray(daily?.time) ? daily.time : []
  const idx = times.findIndex((t) => String(t).slice(0, 10) === target)
  if (!daily || idx < 0) return null
  const code = Math.round(numValue(daily.weather_code?.[idx]) ?? 0)
  const condition = describeWmoCode(code)
  const currentDate = typeof data.current?.time === 'string' ? data.current.time.slice(0, 10) : ''
  const temp = isToday && currentDate === target ? numValue(data.current?.temperature_2m) : null
  return {
    source: 'open-meteo',
    date: target,
    isToday,
    temp,
    tempMin: numValue(daily.temperature_2m_min?.[idx]),
    tempMax: numValue(daily.temperature_2m_max?.[idx]),
    precipProb: numValue(daily.precipitation_probability_max?.[idx]),
    condition: condition.label,
    emoji: condition.emoji,
    code: condition.code,
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method && req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'GET 요청만 지원합니다.' })
    return
  }

  let latRaw: string | null = null
  let lngRaw: string | null = null
  let dateParam = ''
  try {
    const parsed = new URL(req.url ?? '/api/weather', 'https://coco-places.vercel.app')
    latRaw = parsed.searchParams.get('lat')
    lngRaw = parsed.searchParams.get('lng')
    dateParam = (parsed.searchParams.get('date') ?? '').trim()
  } catch {
    latRaw = null
    lngRaw = null
  }

  const lat = latRaw === null || latRaw.trim() === '' ? NaN : Number(latRaw)
  const lng = lngRaw === null || lngRaw.trim() === '' ? NaN : Number(lngRaw)
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    sendJson(res, 400, { error: 'INVALID_COORDINATES', message: 'lat·lng 좌표가 올바르지 않아요.' })
    return
  }

  const now = kstNow()
  const today = now.date
  let target = today
  if (dateParam) {
    if (!isValidDate(dateParam)) {
      sendJson(res, 400, { error: 'INVALID_DATE', message: 'date 는 YYYY-MM-DD 형식이어야 해요.' })
      return
    }
    target = dateParam
  }
  const diff = dayDiff(today, target)
  if (diff < 0) {
    sendJson(res, 400, { error: 'DATE_IN_PAST', message: '지난 날짜의 날씨는 제공하지 않아요.' })
    return
  }
  if (diff > OPEN_METEO_RANGE_DAYS - 1) {
    sendJson(res, 400, {
      error: 'DATE_OUT_OF_RANGE',
      message: `오늘부터 ${OPEN_METEO_RANGE_DAYS - 1}일 뒤까지의 날씨만 볼 수 있어요.`,
    })
    return
  }
  const isToday = diff === 0

  const inKorea = lat >= 32.5 && lat <= 39.0 && lng >= 124.0 && lng <= 132.5
  const serviceKey = envValue('KMA_API_KEY')

  let result: WeatherResult | null = null
  let fallbackReason = ''
  let kmaMeta:
    | { nx: number; ny: number; baseDate: string; baseTime: string; ncstBaseDate?: string; ncstBaseTime?: string }
    | undefined

  if (inKorea && diff <= KMA_RANGE_DAYS) {
    if (!serviceKey) {
      fallbackReason = 'KMA_API_KEY_MISSING'
    } else {
      const [nx, ny] = latLngToGrid(lat, lng)
      const [village, ncst] = await Promise.all([
        fetchVillageForecast(serviceKey, nx, ny, now),
        isToday ? fetchUltraSrtNcst(serviceKey, nx, ny, now) : Promise.resolve(null),
      ])
      if (village.items.length > 0) {
        const built = buildKmaResult({
          target,
          isToday,
          now,
          villageItems: village.items,
          ncstItems: ncst?.items ?? null,
        })
        if (built) {
          result = built
          kmaMeta = {
            nx,
            ny,
            baseDate: village.base.baseDate,
            baseTime: village.base.baseTime,
            ...(ncst ? { ncstBaseDate: ncst.base.baseDate, ncstBaseTime: ncst.base.baseTime } : {}),
          }
        } else {
          fallbackReason = 'KMA_DATE_NOT_COVERED'
        }
      } else {
        fallbackReason = `KMA_ERROR:${village.error || 'EMPTY'}`
      }
    }
  } else if (!inKorea) {
    fallbackReason = 'OUTSIDE_KOREA'
  } else {
    fallbackReason = 'DATE_OUTSIDE_KMA_RANGE'
  }

  if (!result) {
    result = await fetchOpenMeteo(lat, lng, target, isToday)
    if (!result) {
      sendJson(res, 502, { error: 'WEATHER_UPSTREAM_ERROR', message: '날씨 정보를 가져오지 못했어요.' })
      return
    }
  }

  sendJson(
    res,
    200,
    {
      ...result,
      ...(kmaMeta ? { kma: kmaMeta } : {}),
      ...(result.source === 'open-meteo' && fallbackReason ? { fallbackReason } : {}),
      fetchedAt: new Date().toISOString(),
    },
    CACHE_CONTROL_OK,
  )
}
