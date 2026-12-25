import { todayVisitDate } from './visits'

/**
 * 코코플레이스 — 무료 날씨 배지 (기상청 단기예보 + Open-Meteo 폴백)
 *
 * · 서버 함수 `/api/weather?lat=..&lng=..&date=..` 를 호출한다.
 *   서버는 국내 좌표·오늘~+3일이면 기상청 단기예보(동네예보), 그 밖(4~16일 뒤·해외·기상청 오류)이면
 *   Open-Meteo 로 자동 폴백해 같은 스키마로 돌려준다.
 * · `/api/weather` 자체가 실패(네트워크·5xx·비JSON — 예: `npm run dev` 로 /api 없이 실행)할 때만
 *   브라우저에서 Open-Meteo 로 폴백한다.
 * · 같은 좌표(소수 둘째 자리 반올림 ≈ 1.1km)·날짜는 메모리 + sessionStorage 에 30분 캐시한다
 *   (`coco_weather_v2:` — 이전 Open-Meteo 전용 캐시 `coco_weather_v1:` 과 섞지 않는다).
 * · 실패하거나 예보 범위(16일) 밖이면 null — 화면에는 배지만 조용히 숨는다(오류 없음).
 */

export type WeatherSource = 'kma' | 'open-meteo'

export interface WeatherInfo {
  /** YYYY-MM-DD */
  date: string
  code: number
  emoji: string
  label: string
  /** 최고 기온(°C) */
  tmax: number | null
  /** 최저 기온(°C) */
  tmin: number | null
  /** 강수확률 최대(%) */
  pop: number | null
  /** 오늘일 때 현재 기온(°C) */
  currentTemp: number | null
  isToday: boolean
  /** 어느 API 가 답했는지 — 'kma' 기상청 단기예보 / 'open-meteo' 폴백 */
  source?: WeatherSource
}

/** /api/weather 응답 스키마 */
interface WeatherApiResponse {
  source?: string
  date?: string
  isToday?: boolean
  temp?: number | null
  tempMin?: number | null
  tempMax?: number | null
  precipProb?: number | null
  condition?: string
  emoji?: string
  code?: number | null
  error?: string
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

interface CacheEntry {
  ts: number
  info: WeatherInfo
}

const API_ENDPOINT = '/api/weather'
const OPEN_METEO_ENDPOINT = 'https://api.open-meteo.com/v1/forecast'
/** 캐시 유효 시간 — 30분 */
const CACHE_TTL_MS = 30 * 60 * 1000
/** 예보 요청 최대 일수 (오늘 포함 16일) */
const FORECAST_DAYS = 16
const STORAGE_PREFIX = 'coco_weather_v2:'
const LEGACY_STORAGE_PREFIX = 'coco_weather_v1:'
const FETCH_TIMEOUT_MS = 7000

const memoryCache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<WeatherInfo | null>>()

function roundCoord(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2)
}

function cacheKey(lat: number, lng: number, date: string): string {
  return `${roundCoord(lat)},${roundCoord(lng)},${date}`
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readSessionCache(key: string): CacheEntry | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<CacheEntry>
    if (!parsed || typeof parsed.ts !== 'number' || Date.now() - parsed.ts > CACHE_TTL_MS) return null
    const info = parsed.info as Partial<WeatherInfo> | undefined
    if (!info || typeof info !== 'object') return null
    if (typeof info.date !== 'string' || typeof info.label !== 'string' || typeof info.emoji !== 'string') return null
    return {
      ts: parsed.ts,
      info: {
        date: info.date,
        code: num(info.code) ?? 0,
        emoji: info.emoji,
        label: info.label,
        tmax: num(info.tmax),
        tmin: num(info.tmin),
        pop: num(info.pop),
        currentTemp: num(info.currentTemp),
        isToday: Boolean(info.isToday),
        source: info.source === 'kma' ? 'kma' : info.source === 'open-meteo' ? 'open-meteo' : undefined,
      },
    }
  } catch {
    return null
  }
}

function writeSessionCache(key: string, entry: CacheEntry): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry))
  } catch {
    // 저장 공간이 막혀 있어도 메모리 캐시로 동작한다
  }
}

/** WMO 날씨 코드 → 이모지 + 짧은 한국어 상태 */
export function describeWeatherCode(code: number): { emoji: string; label: string } {
  if (code === 0) return { emoji: '☀️', label: '맑음' }
  if (code === 1) return { emoji: '🌤️', label: '대체로 맑음' }
  if (code === 2) return { emoji: '⛅', label: '구름 조금' }
  if (code === 3) return { emoji: '☁️', label: '흐림' }
  if (code === 45 || code === 48) return { emoji: '🌫️', label: '안개' }
  if (code >= 51 && code <= 57) return { emoji: '🌦️', label: '이슬비' }
  if (code >= 61 && code <= 67) return { emoji: '🌧️', label: '비' }
  if (code >= 71 && code <= 77) return { emoji: '🌨️', label: '눈' }
  if (code >= 80 && code <= 82) return { emoji: '🌦️', label: '소나기' }
  if (code === 85 || code === 86) return { emoji: '🌨️', label: '소낙눈' }
  if (code >= 95) return { emoji: '⛈️', label: '뇌우' }
  return { emoji: '🌡️', label: '날씨' }
}

async function fetchJson(url: string): Promise<{ status: number; ok: boolean; data: unknown } | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    })
    let data: unknown = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    return { status: res.status, ok: res.ok, data }
  } catch {
    return null
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

/** 서버 함수 /api/weather 응답 → WeatherInfo */
function parseApiResponse(data: unknown, target: string, fallbackIsToday: boolean): WeatherInfo | null {
  if (!data || typeof data !== 'object') return null
  const json = data as WeatherApiResponse
  const hasWeather =
    (typeof json.condition === 'string' && json.condition.length > 0) || typeof json.code === 'number'
  if (!hasWeather) return null
  const code = num(json.code) ?? 0
  const described = describeWeatherCode(code)
  const emoji = typeof json.emoji === 'string' && json.emoji ? json.emoji : described.emoji
  const label = typeof json.condition === 'string' && json.condition ? json.condition : described.label
  const isToday = typeof json.isToday === 'boolean' ? json.isToday : fallbackIsToday
  return {
    date: target,
    code,
    emoji,
    label,
    tmax: num(json.tempMax),
    tmin: num(json.tempMin),
    pop: num(json.precipProb),
    currentTemp: isToday ? num(json.temp) : null,
    isToday,
    source: json.source === 'kma' ? 'kma' : 'open-meteo',
  }
}

/** 서버 함수 호출 — 실패(네트워크·5xx·비JSON)하면 null 을 돌려주고 브라우저 Open-Meteo 폴백을 탄다 */
async function fetchFromApi(lat: number, lng: number, target: string, isToday: boolean): Promise<WeatherInfo | null> {
  const params = new URLSearchParams({ lat: String(lat), lng: String(lng), date: target })
  const res = await fetchJson(`${API_ENDPOINT}?${params.toString()}`)
  if (!res || !res.ok) return null
  return parseApiResponse(res.data, target, isToday)
}

/** 브라우저 직접 Open-Meteo 폴백 — /api/weather 자체가 실패했을 때만 */
async function fetchOpenMeteoFallback(
  lat: number,
  lng: number,
  target: string,
  isToday: boolean,
): Promise<WeatherInfo | null> {
  const params = new URLSearchParams({
    latitude: roundCoord(lat),
    longitude: roundCoord(lng),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    start_date: target,
    end_date: target,
  })
  const res = await fetchJson(`${OPEN_METEO_ENDPOINT}?${params.toString()}`)
  if (!res || !res.ok) return null
  const data = res.data as OpenMeteoResponse | null
  const daily = data?.daily
  const times = Array.isArray(daily?.time) ? daily.time : []
  const idx = times.findIndex((t) => String(t).slice(0, 10) === target)
  if (!daily || idx < 0) return null
  const code = num(daily.weather_code?.[idx]) ?? 0
  const { emoji, label } = describeWeatherCode(code)
  const currentDate = typeof data?.current?.time === 'string' ? data.current.time.slice(0, 10) : ''
  return {
    date: target,
    code,
    emoji,
    label,
    tmax: num(daily.temperature_2m_max?.[idx]),
    tmin: num(daily.temperature_2m_min?.[idx]),
    pop: num(daily.precipitation_probability_max?.[idx]),
    currentTemp: isToday && currentDate === target ? num(data?.current?.temperature_2m) : null,
    isToday,
    source: 'open-meteo',
  }
}

async function resolveWeather(
  lat: number,
  lng: number,
  target: string,
  isToday: boolean,
): Promise<WeatherInfo | null> {
  const key = cacheKey(lat, lng, target)
  const mem = memoryCache.get(key)
  if (mem && Date.now() - mem.ts <= CACHE_TTL_MS) return mem.info
  const stored = readSessionCache(key)
  if (stored) {
    memoryCache.set(key, stored)
    return stored.info
  }
  const pending = inflight.get(key)
  if (pending) return pending
  const task = (async () => {
    let info = await fetchFromApi(lat, lng, target, isToday)
    if (!info) info = await fetchOpenMeteoFallback(lat, lng, target, isToday)
    if (info) {
      const entry: CacheEntry = { ts: Date.now(), info }
      memoryCache.set(key, entry)
      writeSessionCache(key, entry)
    }
    return info
  })().finally(() => {
    inflight.delete(key)
  })
  inflight.set(key, task)
  return task
}

/**
 * 좌표의 날씨를 가져온다. date 가 null/빈 값이면 오늘.
 * · 서버 `/api/weather`(기상청 단기예보 → Open-Meteo 폴백) 우선, 서버 실패 시에만 브라우저 Open-Meteo 폴백
 * · 지난 날짜이거나 예보 범위(16일) 밖이면 null
 * · 네트워크 오류·타임아웃도 null (배지 숨김)
 */
export async function getWeather(lat: number, lng: number, date?: string | null): Promise<WeatherInfo | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null
  const today = todayVisitDate()
  const target = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : today
  if (target < today) return null
  const maxDate = new Date()
  maxDate.setDate(maxDate.getDate() + FORECAST_DAYS - 1)
  if (target > todayVisitDate(maxDate)) return null
  return resolveWeather(lat, lng, target, target === today)
}

/** 테스트·디버그용 캐시 비우기 */
export function clearWeatherCache(): void {
  memoryCache.clear()
  inflight.clear()
  if (typeof window === 'undefined') return
  try {
    const keys: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const key = window.sessionStorage.key(i)
      if (key && (key.startsWith(STORAGE_PREFIX) || key.startsWith(LEGACY_STORAGE_PREFIX))) keys.push(key)
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key))
  } catch {
    // 무시
  }
}
