import type { CSSProperties } from 'react'

/**
 * 코코플레이스 얇은 라인 SVG 아이콘 모음 (2026-12-21 스케치 감성 리뉴얼).
 * 컬러 이모지(🔍 · 🎛️ · 📍) 대신 stroke 기반의 얇고 정갈한 라인 아이콘으로 통일한다.
 * 색은 모두 currentColor 를 따라 주변 글자색(라이트: 코랄 #D94E28 · 다크: #EE6A43)과 자연스럽게 어우러진다.
 */
interface IconProps {
  /** 정사각형 크기(px) */
  size?: number
  className?: string
  /** 선 두께 — 기본 1.8 (얇은 라인 톤) */
  strokeWidth?: number
  style?: CSSProperties
}

function svgProps(name: string, size: number, className: string, strokeWidth: number, style?: CSSProperties) {
  return {
    className: `cp-icon cp-icon-${name}${className ? ` ${className}` : ''}`,
    style,
    viewBox: '0 0 24 24',
    width: size,
    height: size,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: 'false' as const,
  }
}

/** 얇은 라인 지도 핀 — 지역 칩·지역 배지·가까운 순 등 (📍 대체) */
export function PinIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('pin', size, className, strokeWidth, style)}>
      <path d="M12 21.3c4.2-4.1 6.7-7.5 6.7-10.9a6.7 6.7 0 1 0-13.4 0c0 3.4 2.5 6.8 6.7 10.9Z" />
      <circle cx="12" cy="10.3" r="2.4" />
    </svg>
  )
}

/** 얇은 라인 돋보기 — 검색 버튼·검색창 (🔍 대체) */
export function SearchIcon({ size = 16, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('search', size, className, strokeWidth, style)}>
      <circle cx="11" cy="11" r="6.8" />
      <path d="m16.1 16.1 4.4 4.4" />
    </svg>
  )
}

/** 얇은 라인 슬라이더(필터) — 필터 버튼 (🎛️ 대체) */
export function FilterIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('filter', size, className, strokeWidth, style)}>
      <path d="M3.8 7h8.4" />
      <circle cx="15" cy="7" r="2.3" />
      <path d="M17.3 7h2.9" />
      <path d="M20.2 12h-8.4" />
      <circle cx="9" cy="12" r="2.3" />
      <path d="M6.7 12H3.8" />
      <path d="M3.8 17h5.6" />
      <circle cx="12.2" cy="17" r="2.3" />
      <path d="M14.5 17h5.7" />
    </svg>
  )
}

/** 얇은 라인 아래 화살표 — 지역 드롭다운·지역 배지 */
export function ChevronDownIcon({ size = 13, className = '', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...svgProps('chevron-down', size, className, strokeWidth, style)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  )
}

/** 얇은 라인 닫기(✕) — 검색어 지우기 */
export function CloseIcon({ size = 12, className = '', strokeWidth = 2.1, style }: IconProps) {
  return (
    <svg {...svgProps('close', size, className, strokeWidth, style)}>
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </svg>
  )
}

/** 얇은 라인 체크(✓) — 보기 방식 세로 메뉴 현재 선택 표시 */
export function CheckIcon({ size = 14, className = '', strokeWidth = 2.2, style }: IconProps) {
  return (
    <svg {...svgProps('check', size, className, strokeWidth, style)}>
      <path d="m5 12.5 4.6 4.6L19 7.5" />
    </svg>
  )
}

/** 얇은 라인 되돌리기(초기화) — 필터 초기화 칩 */
export function ResetIcon({ size = 12, className = '', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...svgProps('reset', size, className, strokeWidth, style)}>
      <path d="M4.5 12a7.5 7.5 0 1 0 2.3-5.4" />
      <path d="M4.5 5.2v4.1h4.1" />
    </svg>
  )
}

/** 보기 전환 — 카드(2×2 격자) */
export function CardViewIcon({ size = 15, className = '', strokeWidth = 1.7, style }: IconProps) {
  return (
    <svg {...svgProps('view-card', size, className, strokeWidth, style)}>
      <rect x="4" y="4" width="6.6" height="6.6" rx="1.8" />
      <rect x="13.4" y="4" width="6.6" height="6.6" rx="1.8" />
      <rect x="4" y="13.4" width="6.6" height="6.6" rx="1.8" />
      <rect x="13.4" y="13.4" width="6.6" height="6.6" rx="1.8" />
    </svg>
  )
}

/** 보기 전환 — 리스트(줄 3개) */
export function ListViewIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('view-list', size, className, strokeWidth, style)}>
      <path d="M4 6.5h16" />
      <path d="M4 12h16" />
      <path d="M4 17.5h16" />
    </svg>
  )
}

/** 보기 전환 — 앨범(3×3 격자) */
export function AlbumViewIcon({ size = 15, className = '', strokeWidth = 1.6, style }: IconProps) {
  return (
    <svg {...svgProps('view-album', size, className, strokeWidth, style)}>
      <rect x="4" y="4" width="4" height="4" rx="1.1" />
      <rect x="10" y="4" width="4" height="4" rx="1.1" />
      <rect x="16" y="4" width="4" height="4" rx="1.1" />
      <rect x="4" y="10" width="4" height="4" rx="1.1" />
      <rect x="10" y="10" width="4" height="4" rx="1.1" />
      <rect x="16" y="10" width="4" height="4" rx="1.1" />
      <rect x="4" y="16" width="4" height="4" rx="1.1" />
      <rect x="10" y="16" width="4" height="4" rx="1.1" />
      <rect x="16" y="16" width="4" height="4" rx="1.1" />
    </svg>
  )
}
