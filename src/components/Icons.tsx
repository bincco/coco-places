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

/** 보기 전환 — 보드(모아보기) 탭 */
export function BoardTabIcon({ size = 22, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('tab-board', size, className, strokeWidth, style)}>
      <rect x="3.6" y="3.6" width="7" height="7" rx="2" />
      <rect x="13.4" y="3.6" width="7" height="7" rx="2" />
      <rect x="3.6" y="13.4" width="7" height="7" rx="2" />
      <rect x="13.4" y="13.4" width="7" height="7" rx="2" />
    </svg>
  )
}

/** 보기 전환 — 지도(포토맵) 탭 */
export function MapTabIcon({ size = 22, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('tab-map', size, className, strokeWidth, style)}>
      <path d="M9 4.5 3.6 6.6v12.8L9 17.4l6 2.1 5.4-2.1V4.6L15 6.6l-6-2.1Z" />
      <path d="M9 4.5v12.9" />
      <path d="M15 6.6v12.9" />
    </svg>
  )
}

/** 사람 — 내 정보 버튼 · 작성자 · 멤버 */
export function UserIcon({ size = 18, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('user', size, className, strokeWidth, style)}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20c.9-3.5 3.7-5.4 7.2-5.4s6.3 1.9 7.2 5.4" />
    </svg>
  )
}

/** 여러 명 — 공유방 탭 · 공유방 모달 */
export function PeopleIcon({ size = 22, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('people', size, className, strokeWidth, style)}>
      <circle cx="9.2" cy="8.8" r="3.2" />
      <path d="M3.4 19.4c.7-3 3.1-4.7 5.8-4.7 2.7 0 5.1 1.7 5.8 4.7" />
      <path d="M15.4 5.8a3 3 0 0 1 0 6" />
      <path d="M17.4 14.9c1.7.5 2.9 1.9 3.4 4" />
    </svg>
  )
}

/** 집 — 내 장소 */
export function HomeIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('home', size, className, strokeWidth, style)}>
      <path d="M4 10.6 12 4l8 6.6" />
      <path d="M6 9.4v9.8h12V9.4" />
      <path d="M10 19.2v-5h4v5" />
    </svg>
  )
}

/** 더하기 — 방 만들기 · 추가 */
export function PlusIcon({ size = 16, className = '', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...svgProps('plus', size, className, strokeWidth, style)}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  )
}

/** 사슬 링크 — 초대 링크 · SNS·홈페이지 */
export function LinkIcon({ size = 16, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('link', size, className, strokeWidth, style)}>
      <path d="M10.2 13.8a3.8 3.8 0 0 0 5.4 0l2.8-2.8a3.8 3.8 0 0 0-5.4-5.4l-1.3 1.3" />
      <path d="M13.8 10.2a3.8 3.8 0 0 0-5.4 0l-2.8 2.8a3.8 3.8 0 0 0 5.4 5.4l1.3-1.3" />
    </svg>
  )
}

/** 새로고침 — 지금 다시 동기화 */
export function RefreshIcon({ size = 16, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('refresh', size, className, strokeWidth, style)}>
      <path d="M19.4 12a7.4 7.4 0 1 1-2.2-5.3" />
      <path d="M19.6 4.6v4h-4" />
    </svg>
  )
}

/** 열쇠 — AI 설정 · 비밀번호 */
export function KeyIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('key', size, className, strokeWidth, style)}>
      <circle cx="8.2" cy="15.8" r="3.6" />
      <path d="m10.8 13.2 8.2-8.2" />
      <path d="m16.4 7.6 2.4 2.4" />
      <path d="m13.8 10.2 2 2" />
    </svg>
  )
}

/** 문서 — 개인정보처리방침 */
export function FileIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('file', size, className, strokeWidth, style)}>
      <path d="M6.5 3.8h7l4 4v12.4h-11V3.8Z" />
      <path d="M13.5 3.8v4h4" />
      <path d="M9 12h6" />
      <path d="M9 15.4h6" />
    </svg>
  )
}

/** 약관 두루마리 — 이용약관 */
export function ScrollIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('scroll', size, className, strokeWidth, style)}>
      <path d="M7 4.5h10.5v13.8a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z" />
      <path d="M7 4.5a2 2 0 0 0-2 2v1.6h3.6" />
      <path d="M9 10h6" />
      <path d="M9 13.4h6" />
      <path d="M9 16.8h3.5" />
    </svg>
  )
}

/** 경고 — 회원 탈퇴 등 */
export function AlertIcon({ size = 16, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('alert', size, className, strokeWidth, style)}>
      <path d="M12 4.2 20.4 19H3.6L12 4.2Z" />
      <path d="M12 10v4.2" />
      <path d="M12 16.7v.1" />
    </svg>
  )
}

/** 카메라 — 사진·캡처 선택 */
export function CameraIcon({ size = 18, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('camera', size, className, strokeWidth, style)}>
      <path d="M4.5 8.6h3l1.4-2.2h6.2l1.4 2.2h3v9.8h-15V8.6Z" />
      <circle cx="12" cy="13.3" r="3.1" />
    </svg>
  )
}

/** 클립보드 — 붙여넣기 */
export function ClipboardIcon({ size = 18, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('clipboard', size, className, strokeWidth, style)}>
      <rect x="5.4" y="5" width="13.2" height="15.2" rx="2.2" />
      <path d="M9 5V4.4a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.4V5" />
      <path d="M9 10.4h6" />
      <path d="M9 14h6" />
      <path d="M9 17.2h3.6" />
    </svg>
  )
}

/** 반짝임 — AI 자동 채우기 */
export function SparklesIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('sparkles', size, className, strokeWidth, style)}>
      <path d="M11 4.2 12.7 9l4.8 1.7-4.8 1.7L11 17.2l-1.7-4.8L4.5 10.7 9.3 9 11 4.2Z" />
      <path d="M18.2 14.6v3.8" />
      <path d="M16.3 16.5h3.8" />
    </svg>
  )
}

/** 폴더 — 파일 선택 */
export function FolderIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('folder', size, className, strokeWidth, style)}>
      <path d="M3.8 6.6a1.6 1.6 0 0 1 1.6-1.6h4l1.8 2h7.4a1.6 1.6 0 0 1 1.6 1.6v9a1.6 1.6 0 0 1-1.6 1.6H5.4a1.6 1.6 0 0 1-1.6-1.6V6.6Z" />
    </svg>
  )
}

/** 전화기 — 전화번호 · 전화 걸기 */
export function PhoneIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('phone', size, className, strokeWidth, style)}>
      <path d="M7.2 4.4h2.4l1.3 3.4-1.8 1.4a10.6 10.6 0 0 0 5.7 5.7l1.4-1.8 3.4 1.3v2.4a2 2 0 0 1-2.2 2C10.5 18 6 13.5 5.2 6.6a2 2 0 0 1 2-2.2Z" />
    </svg>
  )
}

/** 스마트폰 — 아이폰 단축어 (📞 전화기 아이콘 대체) */
export function SmartphoneIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('smartphone', size, className, strokeWidth, style)}>
      <rect x="6.8" y="2.6" width="10.4" height="18.8" rx="2.6" />
      <path d="M10.6 18.3h2.8" />
    </svg>
  )
}

/** 로그아웃 — 문 밖으로 나가는 화살표 */
export function LogoutIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('logout', size, className, strokeWidth, style)}>
      <path d="M10.2 4.6H6.6a2.2 2.2 0 0 0-2.2 2.2v10.4a2.2 2.2 0 0 0 2.2 2.2h3.6" />
      <path d="M15.2 8.2 19 12l-3.8 3.8" />
      <path d="M18.8 12H9.6" />
    </svg>
  )
}

/** 휴지통 — 삭제 */
export function TrashIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('trash', size, className, strokeWidth, style)}>
      <path d="M4.6 7h14.8" />
      <path d="M9.4 7V4.8h5.2V7" />
      <path d="M6.6 7 7.5 19.4h9L17.4 7" />
      <path d="M10.4 10.6v5.6" />
      <path d="M13.6 10.6v5.6" />
    </svg>
  )
}

/** 연필 — 수정 */
export function PencilIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('pencil', size, className, strokeWidth, style)}>
      <path d="M4.6 19.4 5.4 15l9.8-9.8 3.6 3.6-9.8 9.8-4.4.8Z" />
      <path d="m13.6 6.8 3.6 3.6" />
    </svg>
  )
}

/** 내보내기 — 트레이에서 아래로 꺼내는 화살표 (데이터 백업) */
export function DownloadIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('download', size, className, strokeWidth, style)}>
      <path d="M12 4.2v10.4" />
      <path d="m7.6 10.4 4.4 4.4 4.4-4.4" />
      <path d="M4.6 16.6v2.2a1.2 1.2 0 0 0 1.2 1.2h12.4a1.2 1.2 0 0 0 1.2-1.2v-2.2" />
    </svg>
  )
}

/** 가져오기 — 트레이에서 위로 올리는 화살표 (데이터 복원) */
export function UploadIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('upload', size, className, strokeWidth, style)}>
      <path d="M12 14.8V4.4" />
      <path d="m7.6 8.8 4.4-4.4 4.4 4.4" />
      <path d="M4.6 16.6v2.2a1.2 1.2 0 0 0 1.2 1.2h12.4a1.2 1.2 0 0 0 1.2-1.2v-2.2" />
    </svg>
  )
}

/** 보관함 — 데이터 백업·복원 행 */
export function ArchiveIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('archive', size, className, strokeWidth, style)}>
      <rect x="3.6" y="4.4" width="16.8" height="4.2" rx="1.3" />
      <path d="M5.2 8.6v9a1.6 1.6 0 0 0 1.6 1.6h10.4a1.6 1.6 0 0 0 1.6-1.6v-9" />
      <path d="M9.8 12.6h4.4" />
    </svg>
  )
}

/** 오른쪽 위 화살표 — 지역 태그(지도에서 열기) */
export function ArrowUpRightIcon({ size = 11, className = '', strokeWidth = 2.1, style }: IconProps) {
  return (
    <svg {...svgProps('arrow-up-right', size, className, strokeWidth, style)}>
      <path d="M7 17 17 7" />
      <path d="M8.5 7H17v8.5" />
    </svg>
  )
}

/** 왼쪽 꺾쇠 — 상세 화면 뒤로 가기 */
export function ChevronLeftIcon({ size = 14, className = '', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...svgProps('chevron-left', size, className, strokeWidth, style)}>
      <path d="m15 6-6 6 6 6" />
    </svg>
  )
}

/** 오른쪽 꺾쇠 — 방 목록 등 */
export function ChevronRightIcon({ size = 14, className = '', strokeWidth = 2, style }: IconProps) {
  return (
    <svg {...svgProps('chevron-right', size, className, strokeWidth, style)}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  )
}

/** 화면 모드 — 기기 설정(반반 원) */
export function ThemeSystemIcon({ size = 14, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('theme-system', size, className, strokeWidth, style)}>
      <circle cx="12" cy="12" r="7.6" />
      <path d="M12 4.4v15.2" />
      <path d="M12 4.4a7.6 7.6 0 0 1 0 15.2Z" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** 화면 모드 — 라이트(해) */
export function SunIcon({ size = 14, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('sun', size, className, strokeWidth, style)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.8v2.1" />
      <path d="M12 19.1v2.1" />
      <path d="m5.5 5.5 1.5 1.5" />
      <path d="m17 17 1.5 1.5" />
      <path d="M2.8 12h2.1" />
      <path d="M19.1 12h2.1" />
      <path d="m5.5 18.5 1.5-1.5" />
      <path d="m17 7 1.5-1.5" />
    </svg>
  )
}

/** 화면 모드 — 다크(달) */
export function MoonIcon({ size = 14, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('moon', size, className, strokeWidth, style)}>
      <path d="M19.4 14.2A7.8 7.8 0 0 1 9.8 4.6a7.8 7.8 0 1 0 9.6 9.6Z" />
    </svg>
  )
}

/** 왕관 — 방장 배지 */
export function CrownIcon({ size = 14, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('crown', size, className, strokeWidth, style)}>
      <path d="M4.2 17.6h15.6" />
      <path d="M4.6 15.2 3.4 7.4l4.8 3.6L12 5l3.8 6 4.8-3.6-1.2 7.8H4.6Z" />
    </svg>
  )
}

/** 얇은 라인 공유하기 — 상세 창 공유 버튼 (상자에서 위로 나가는 화살표) */
export function ShareIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('share', size, className, strokeWidth, style)}>
      <path d="M12 3.8v10.6" />
      <path d="m8.2 7.4 3.8-3.6 3.8 3.6" />
      <path d="M7.6 11H6a1.6 1.6 0 0 0-1.6 1.6v6a1.6 1.6 0 0 0 1.6 1.6h12a1.6 1.6 0 0 0 1.6-1.6v-6A1.6 1.6 0 0 0 18 11h-1.6" />
    </svg>
  )
}

/** 얇은 라인 또 갈래(되돌아가는 화살표 두 개) — `또 갈래` 토글 칩 · 재방문 표시 */
export function RepeatIcon({ size = 14, className = '', strokeWidth = 1.9, style }: IconProps) {
  return (
    <svg {...svgProps('repeat', size, className, strokeWidth, style)}>
      <path d="M4.4 11.4a7.6 7.6 0 0 1 12.8-5.5l2.4 2.3" />
      <path d="M19.6 4.2v4.2h-4.2" />
      <path d="M19.6 12.6a7.6 7.6 0 0 1-12.8 5.5l-2.4-2.3" />
      <path d="M4.4 19.8v-4.2h4.2" />
    </svg>
  )
}

/** 얇은 라인 태그 — 실용 태그 · 태그 필터 */
export function TagIcon({ size = 13, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('tag', size, className, strokeWidth, style)}>
      <path d="M4.6 5.8a1.2 1.2 0 0 1 1.2-1.2h5.4l8.4 8.4a1.4 1.4 0 0 1 0 2l-4.6 4.6a1.4 1.4 0 0 1-2 0L4.6 11.2V5.8Z" />
      <circle cx="8.4" cy="8.4" r="1.3" />
    </svg>
  )
}

/** 얇은 라인 주사위 — `오늘 어디 갈까?` 추천 뽑기 · 다시 뽑기 */
export function DiceIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('dice', size, className, strokeWidth, style)}>
      <rect x="4.4" y="4.4" width="15.2" height="15.2" rx="3.4" />
      <circle cx="8.7" cy="8.7" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.3" cy="8.7" r="1" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="8.7" cy="15.3" r="1" fill="currentColor" stroke="none" />
      <circle cx="15.3" cy="15.3" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** 얇은 라인 달력 — 방문 날짜 고르기 */
export function CalendarIcon({ size = 14, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('calendar', size, className, strokeWidth, style)}>
      <rect x="4.2" y="5.6" width="15.6" height="14.4" rx="2.4" />
      <path d="M4.6 10h14.8" />
      <path d="M8.4 3.8v3.4" />
      <path d="M15.6 3.8v3.4" />
    </svg>
  )
}

/** 빈 목록 — 모아보기 빈 화면 */
export function InboxIcon({ size = 26, className = '', strokeWidth = 1.7, style }: IconProps) {
  return (
    <svg {...svgProps('inbox', size, className, strokeWidth, style)}>
      <path d="M4.2 13.4 6.6 5.6h10.8l2.4 7.8v5.2H4.2v-5.2Z" />
      <path d="M4.4 13.4h4.4l1.4 2.4h3.6l1.4-2.4h4.4" />
    </svg>
  )
}

/** 얇은 라인 코스(점선 경로) — `나들이 코스` 버튼·코스 동선 배너 */
export function CourseIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('course', size, className, strokeWidth, style)}>
      <circle cx="6.2" cy="6.2" r="2.3" />
      <circle cx="17.8" cy="17.8" r="2.3" />
      <path d="M8.5 7.9c2.2 1.3 3.7 3 4.3 4.8.5 1.5 1.7 2.8 3 3.5" strokeDasharray="2.2 2.6" />
    </svg>
  )
}

/** 얇은 라인 내비게이션 화살표 — 길찾기 버튼·최단 동선 정렬 */
export function NaviIcon({ size = 15, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('navi', size, className, strokeWidth, style)}>
      <path d="M12 3.6 19.8 20.4 12 16.2 4.2 20.4 12 3.6Z" />
      <path d="M12 3.6v12.6" />
    </svg>
  )
}

/** 얇은 라인 포스터(액자+사진) — 방문 발자국 포스터 */
export function PosterIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('poster', size, className, strokeWidth, style)}>
      <rect x="4.2" y="4.6" width="15.6" height="14.8" rx="2.6" />
      <circle cx="9.2" cy="9.4" r="1.5" />
      <path d="M4.8 16.4 9.8 12l3.4 3 2.4-2 3.6 3.4" />
    </svg>
  )
}

/** 얇은 라인 종(알림) — 공유방 알림 켜기/끄기 토글 · 공유방 벨 */
export function BellIcon({ size = 16, className = '', strokeWidth = 1.8, style }: IconProps) {
  return (
    <svg {...svgProps('bell', size, className, strokeWidth, style)}>
      <path d="M18 8.4a6 6 0 0 0-12 0c0 6.6-2.8 7.6-2.8 7.6h17.6S18 15 18 8.4Z" />
      <path d="M10.2 19.6a2.1 2.1 0 0 0 3.6 0" />
    </svg>
  )
}
