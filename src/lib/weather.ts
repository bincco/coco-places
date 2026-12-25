import { todayVisitDate } from './visits'

/**
 * 코코플레이스 — 무료 날씨 배지 (Open-Meteo · API 키 불필요)
 *
 * · https://api.open-meteo.com/v1/forecast 로 좌표의 오늘/예정일 날씨를 가져온다.
 * · 같은 좌표(소수 둘째 자리 반올림 ≈ 1.1km)는 메모리 + sessionStorage 에 30분 캐시한다.
 * · 실패하거나 예보 범위(16일) 밖이면 null — 화면에는 배지만 조용히 숨는다(오류 없음).
 */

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
}

interface DailyRow {
  date: string
  code: number
  tmax: number | null
  tmin: number | null
  pop: number | null
}

interface ForecastCacheEntry {
  ts: number
  days: DailyRow[]
  /** 오늘(예보 첫날) 현재 기온 */
  currentTemp: number | null
  currentDate: string
}

const API_ENDPOINT = 'https://api.open-meteo.com/v1/forecast'
/** 캐시 유효 시간 — 30분 */
const CACHE_TTL_MS = 30 * 60 * 1000
/** 예보 요청 최대 일수 (Open-Meteo forecast_days 최대 16) */
const FORECAST_DAYS = 16
const STORAGE_PREFIX = 'coco_weather_v1:'
const FETCH_TIMEOUT_MS = 7000

const memoryCache = new Map<string, ForecastCacheEntry>()
const inflight = new Map<string, Promise<ForecastCacheEntry | null>>()

function roundCoord(value: number): string {
  return (Math.round(value * 100) / 100).toFixed(2)
}

function cacheKey(lat: number, lng: number): string {
  return `${roundCoord(lat)},${roundCoord(lng)}`
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function readSessionCache(key: string): ForecastCacheEntry | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ForecastCacheEntry>
    if (!parsed || typeof parsed.ts !== 'number' || !Array.isArray(parsed.days)) return null
    if (Date.now() - parsed.ts > CACHE_TTL_MS) return null
    return {
      ts: parsed.ts,
      days: parsed.days as DailyRow[],
      currentTemp: num(parsed.currentTemp),
      currentDate: typeof parsed.currentDate === 'string' ? parsed.currentDate : '',
    }
  } catch {
    return null
  }
}

function writeSessionCache(key: string, entry: ForecastCacheEntry): void {
  if (typeof window === 'undefined') return
  try {
    window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(entry))
  } catch {
    // 저장 공간이 막혀 있어도 메모리 캐시로 동작한다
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

function parseForecast(data: OpenMeteoResponse): ForecastCacheEntry | null {
  const daily = data.daily
  const times = Array.isArray(daily?.time) ? daily?.time ?? [] : []
  if (!daily || times.length === 0) return null
  const days: DailyRow[] = []
  for (let i = 0; i < times.length; i += 1) {
    const date = String(times[i] ?? '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
    days.push({
      date,
      code: num(daily.weather_code?.[i]) ?? 0,
      tmax: num(daily.temperature_2m_max?.[i]),
      tmin: num(daily.temperature_2m_min?.[i]),
      pop: num(daily.precipitation_probability_max?.[i]),
    })
  }
  if (days.length === 0) return null
  const currentTemp = num(data.current?.temperature_2m)
  const currentDate =
    typeof data.current?.time === 'string' && /^\d{4}-\d{2}-\d{2}/.test(data.current.time)
      ? data.current.time.slice(0, 10)
      : days[0].date
  return { ts: Date.now(), days, currentTemp, currentDate }
}

async function fetchForecast(key: string, lat: number, lng: number): Promise<ForecastCacheEntry | null> {
  const params = new URLSearchParams({
    latitude: roundCoord(lat),
    longitude: roundCoord(lng),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  })
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS) : null
  try {
    const res = await fetch(`${API_ENDPOINT}?${params.toString()}`, {
      method: 'GET',
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return null
    const parsed = parseForecast((await res.json()) as OpenMeteoResponse)
    if (!parsed) return null
    memoryCache.set(key, parsed)
    writeSessionCache(key, parsed)
    return parsed
  } catch {
    return null
  } finally {
    if (timer !== null) clearTimeout(timer)
  }
}

async function getForecast(lat: number, lng: number): Promise<ForecastCacheEntry | null> {
  const key = cacheKey(lat, lng)
  const mem = memoryCache.get(key)
  if (mem && Date.now() - mem.ts <= CACHE_TTL_MS) return mem
  const stored = readSessionCache(key)
  if (stored) {
    memoryCache.set(key, stored)
    return stored
  }
  const pending = inflight.get(key)
  if (pending) return pending
  const task = fetchForecast(key, lat, lng).finally(() => {
    inflight.delete(key)
  })
  inflight.set(key, task)
  return task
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

/**
 * 좌표의 날씨를 가져온다. date 가 null/빈 값이면 오늘.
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

  const forecast = await getForecast(lat, lng)
  if (!forecast) return null
  const row = forecast.days.find((day) => day.date === target)
  if (!row) return null
  const isToday = target === today
  const { emoji, label } = describeWeatherCode(row.code)
  return {
    date: target,
    code: row.code,
    emoji,
    label,
    tmax: row.tmax,
    tmin: row.tmin,
    pop: row.pop,
    currentTemp: isToday && forecast.currentDate === today ? forecast.currentTemp : null,
    isToday,
  }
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
      if (key && key.startsWith(STORAGE_PREFIX)) keys.push(key)
    }
    keys.forEach((key) => window.sessionStorage.removeItem(key))
  } catch {
    // 무시
  }
}
