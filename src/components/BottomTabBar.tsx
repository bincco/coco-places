interface BottomTabBarProps {
  pathname: string
  /** 모아보기 화면에서 「가볼 곳」 필터가 켜져 있는지 */
  wishActive: boolean
  /** 내 정보 시트가 열려 있는지 */
  myInfoOpen: boolean
  /** 꾹 눌러 편집 모드에서는 가운데 + 장소 담기를 잠시 숨긴다 */
  editing: boolean
  onNavigate: (to: string) => void
  /** 「모아보기」 — 모아보기로 가고 상태 필터를 전체로 되돌린다 */
  onBoardHome: () => void
  /** 「가볼 곳」 — 모아보기로 가서 가볼 곳만 보기 (다시 누르면 전체) */
  onWishToggle: () => void
  onAdd: () => void
  onOpenMyInfo: () => void
}

function IconBoard() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
    </svg>
  )
}

function IconMap() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13l-5.5 2-6-2Z" />
      <path d="M9 4.5v13" />
      <path d="M15 6.5v13" />
    </svg>
  )
}

function IconBookmark() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 4h11a1 1 0 0 1 1 1v15l-6.5-4-6.5 4V5a1 1 0 0 1 1-1Z" />
    </svg>
  )
}

function IconUser() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.6" />
      <path d="M4.8 20c.9-3.5 3.7-5.4 7.2-5.4s6.3 1.9 7.2 5.4" />
    </svg>
  )
}

/**
 * 모바일(<= 640px) 하단 중앙에 떠 있는 다크 코코넛 브라운 탭바
 * 모아보기 · 포토맵 · + (장소 담기) · 가볼 곳 · 내 정보
 */
export function BottomTabBar({
  pathname,
  wishActive,
  myInfoOpen,
  editing,
  onNavigate,
  onBoardHome,
  onWishToggle,
  onAdd,
  onOpenMyInfo,
}: BottomTabBarProps) {
  const isBoard = pathname !== '/map'
  const isMap = pathname === '/map'

  return (
    <nav className="bottom-tabbar" aria-label="하단 메뉴">
      <button
        type="button"
        className={`tabbar-item${isBoard && !wishActive ? ' active' : ''}`}
        onClick={onBoardHome}
        aria-current={isBoard && !wishActive ? 'page' : undefined}
      >
        <IconBoard />
        <span className="tabbar-label">모아보기</span>
      </button>

      <button
        type="button"
        className={`tabbar-item${isMap ? ' active' : ''}`}
        onClick={() => onNavigate('/map')}
        aria-current={isMap ? 'page' : undefined}
      >
        <IconMap />
        <span className="tabbar-label">포토맵</span>
      </button>

      <div className="tabbar-center">
        {!editing && (
          <button type="button" className="tabbar-fab" onClick={onAdd} aria-label="장소 담기" title="장소 담기">
            <span aria-hidden="true">+</span>
          </button>
        )}
      </div>

      <button
        type="button"
        className={`tabbar-item${isBoard && wishActive ? ' active' : ''}`}
        onClick={onWishToggle}
        aria-pressed={isBoard && wishActive}
        aria-current={isBoard && wishActive ? 'page' : undefined}
      >
        <IconBookmark />
        <span className="tabbar-label">가볼 곳</span>
      </button>

      <button
        type="button"
        className={`tabbar-item${myInfoOpen ? ' active' : ''}`}
        onClick={onOpenMyInfo}
        aria-haspopup="dialog"
      >
        <IconUser />
        <span className="tabbar-label">내 정보</span>
      </button>
    </nav>
  )
}
