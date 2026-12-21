import { BoardTabIcon, MapTabIcon, PeopleIcon, PinIcon } from './Icons'

interface BottomTabBarProps {
  pathname: string
  /** 꾹 눌러 편집 모드에서는 가운데 + 장소 담기를 잠시 숨긴다 */
  editing: boolean
  /** 「모아보기」 — 모아보기로 가고 상태 필터를 전체로 되돌린다 */
  onBoardHome: () => void
  /** 「포토맵」 · 「내 주변」 · 「공유방」 화면 이동 */
  onNavigate: (to: string) => void
  onAdd: () => void
}

function isActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname !== '/map' && pathname !== '/nearby' && pathname !== '/rooms'
  return pathname === to
}

/**
 * 모바일(<= 640px) 하단 중앙에 떠 있는 다크 코코넛 브라운 탭바
 * 모아보기 · 포토맵 · + (장소 담기) · 내 주변 · 공유방
 */
export function BottomTabBar({ pathname, editing, onBoardHome, onNavigate, onAdd }: BottomTabBarProps) {
  const boardActive = isActive(pathname, '/')
  const mapActive = isActive(pathname, '/map')
  const nearbyActive = isActive(pathname, '/nearby')
  const roomsActive = isActive(pathname, '/rooms')

  return (
    <nav className="bottom-tabbar" aria-label="하단 메뉴">
      <button
        type="button"
        className={`tabbar-item${boardActive ? ' active' : ''}`}
        onClick={onBoardHome}
        aria-current={boardActive ? 'page' : undefined}
        data-testid="tab-board"
      >
        <BoardTabIcon />
        <span className="tabbar-label">모아보기</span>
      </button>

      <button
        type="button"
        className={`tabbar-item${mapActive ? ' active' : ''}`}
        onClick={() => onNavigate('/map')}
        aria-current={mapActive ? 'page' : undefined}
        data-testid="tab-map"
      >
        <MapTabIcon />
        <span className="tabbar-label">포토맵</span>
      </button>

      <div className="tabbar-center">
        {!editing && (
          <button
            type="button"
            className="tabbar-fab"
            onClick={onAdd}
            aria-label="장소 담기"
            title="장소 담기"
            data-testid="tab-add"
          >
            <span aria-hidden="true">+</span>
          </button>
        )}
      </div>

      <button
        type="button"
        className={`tabbar-item${nearbyActive ? ' active' : ''}`}
        onClick={() => onNavigate('/nearby')}
        aria-current={nearbyActive ? 'page' : undefined}
        data-testid="tab-nearby"
      >
        <PinIcon size={21} strokeWidth={1.9} />
        <span className="tabbar-label">내 주변</span>
      </button>

      <button
        type="button"
        className={`tabbar-item${roomsActive ? ' active' : ''}`}
        onClick={() => onNavigate('/rooms')}
        aria-current={roomsActive ? 'page' : undefined}
        data-testid="tab-rooms"
      >
        <PeopleIcon />
        <span className="tabbar-label">공유방</span>
      </button>
    </nav>
  )
}
