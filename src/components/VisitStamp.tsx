import { useEffect, useRef, useState } from 'react'
import { CheckIcon } from './Icons'

interface VisitStampProps {
  /** 장소 이름 — 접근성 라벨에 쓴다 */
  title: string
  /** 다녀온 곳(방문 완료) 여부 */
  visited: boolean
  /** 누르면 가볼 곳 ⇄ 다녀온 곳 토글 */
  onToggle: () => void
  /** 보기별 크기·위치 (카드 · 리스트 · 앨범 · 상세) */
  variant: 'card' | 'list' | 'album' | 'detail'
}

/**
 * 💮 도장쾅! 방문 스탬프 —
 * 안 가본 곳은 점선 원 안에 흐린 `VISIT`, 다녀온 곳은 살짝 기울어진 잉크 테두리 원 안에 `VISITED`.
 * 가볼 곳 → 다녀온 곳으로 바뀌는 순간 `stamp-thump` 애니메이션(약 280ms)으로 도장을 쾅 찍는다.
 * 터치 영역은 보이는 원과 무관하게 44px 이상 확보한다(::after 포함).
 */
export function VisitStamp({ title, visited, onToggle, variant }: VisitStampProps) {
  const [thumping, setThumping] = useState(false)
  const prevVisitedRef = useRef(visited)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    // 가볼 곳(false) → 다녀온 곳(true)으로 바뀔 때만 도장쾅 애니메이션
    if (!prevVisitedRef.current && visited) {
      setThumping(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        setThumping(false)
        timerRef.current = null
      }, 320)
    }
    prevVisitedRef.current = visited
  }, [visited])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const iconSize = variant === 'list' || variant === 'album' ? 9 : 11

  return (
    <button
      type="button"
      className={`visit-stamp visit-stamp--${variant}${visited ? ' is-visited' : ' is-wish'}${
        thumping ? ' is-thumping' : ''
      }`}
      aria-pressed={visited}
      aria-label={visited ? `${title} 다녀온 곳 해제` : `${title} 다녀온 곳으로 표시`}
      title={visited ? '다녀온 곳 해제' : '다녀온 곳으로 표시'}
      data-testid={`visit-stamp-${variant}`}
      data-visit-state={visited ? 'visited' : 'wish'}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
    >
      {visited ? (
        <span className="visit-stamp-face">
          <CheckIcon size={iconSize} strokeWidth={3.4} />
          <span className="visit-stamp-text">VISITED</span>
        </span>
      ) : (
        <span className="visit-stamp-text">VISIT</span>
      )}
    </button>
  )
}
