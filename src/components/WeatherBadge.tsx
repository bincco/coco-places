import { useEffect, useState } from 'react'
import { getWeather } from '../lib/weather'
import type { WeatherInfo } from '../lib/weather'

interface WeatherBadgeProps {
  lat: number | null | undefined
  lng: number | null | undefined
  /** YYYY-MM-DD. 비우면 오늘 날씨 */
  date?: string | null
  /** compact: 이모지 + 최고/최저(현재) + 강수확률만 짧게 */
  compact?: boolean
  className?: string
  testId?: string
}

function roundTemp(value: number | null): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)}°` : ''
}

/**
 * 🌦️ 무료 날씨 배지 — 좌표가 있으면 기상청 단기예보(/api/weather, 실패 시 Open-Meteo 폴백)에서
 * 오늘(또는 예정일) 날씨를 가져와 `☀️ 맑음 · 지금 6° · 최저 -2° · ☔ 10%` 처럼 작은 알약 배지로 보여 준다.
 * 날씨를 못 가져오면 아무것도 그리지 않는다(조용히 숨김).
 */
export function WeatherBadge({ lat, lng, date = null, compact = false, className = '', testId }: WeatherBadgeProps) {
  const latN = typeof lat === 'number' && Number.isFinite(lat) ? lat : null
  const lngN = typeof lng === 'number' && Number.isFinite(lng) ? lng : null
  const [info, setInfo] = useState<WeatherInfo | null>(null)

  useEffect(() => {
    let alive = true
    setInfo(null)
    if (latN === null || lngN === null) return undefined
    void getWeather(latN, lngN, date)
      .then((next) => {
        if (alive) setInfo(next)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [latN, lngN, date])

  if (!info) return null

  const mainTemp = roundTemp(info.currentTemp ?? info.tmax)
  const lowTemp = roundTemp(info.tmin)
  const highTemp = roundTemp(info.tmax)
  const pop = typeof info.pop === 'number' && Number.isFinite(info.pop) ? Math.round(info.pop) : null
  const dayLabel = info.isToday ? '오늘' : `${Number(info.date.slice(5, 7))}월 ${Number(info.date.slice(8, 10))}일`
  const titleParts = [
    `${dayLabel} 날씨 · ${info.label}`,
    info.currentTemp !== null ? `현재 ${mainTemp}` : '',
    highTemp ? `최고 ${highTemp}` : '',
    lowTemp ? `최저 ${lowTemp}` : '',
    pop !== null ? `강수확률 ${pop}%` : '',
  ].filter(Boolean)
  const title = titleParts.join(' · ')

  return (
    <span
      className={`weather-badge${compact ? ' weather-badge--compact' : ''}${className ? ` ${className}` : ''}`}
      data-testid={testId}
      data-weather-date={info.date}
      data-weather-source={info.source ?? ''}
      title={title}
      aria-label={title}
    >
      <span className="weather-emoji" aria-hidden="true">
        {info.emoji}
      </span>
      {compact ? (
        <>
          {mainTemp && <span className="weather-temp">{mainTemp}</span>}
          {lowTemp && <span className="weather-range">/{lowTemp}</span>}
          {pop !== null && pop >= 20 && <span className="weather-pop">☔{pop}%</span>}
        </>
      ) : (
        <>
          <span className="weather-label">{info.label}</span>
          {mainTemp && (
            <span className="weather-temp">
              {info.currentTemp !== null ? `지금 ${mainTemp}` : `최고 ${mainTemp}`}
            </span>
          )}
          {lowTemp && <span className="weather-range">최저 {lowTemp}</span>}
          {pop !== null && <span className="weather-pop">☔ {pop}%</span>}
        </>
      )}
    </span>
  )
}
