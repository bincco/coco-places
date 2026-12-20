interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  onAdd: () => void
  count: number
}

export function TopBar({ pathname, navigate, onAdd, count }: TopBarProps) {
  const isMap = pathname === '/map'

  return (
    <header className="topbar">
      <div className="topbar-row">
        <button
          type="button"
          className="brand"
          onClick={() => navigate('/')}
          aria-label="코코플레이스 홈으로 이동"
        >
          <span className="brand-title">📍 코코플레이스</span>
          <span className="brand-count" aria-label={`장소 ${count}곳`}>
            {count}
          </span>
        </button>

        <nav className="nav-tabs" aria-label="화면 전환">
          <button
            type="button"
            className={`nav-tab${!isMap ? ' active' : ''}`}
            onClick={() => navigate('/')}
            aria-current={!isMap ? 'page' : undefined}
            aria-label="모아보기"
          >
            모아보기
          </button>
          <button
            type="button"
            className={`nav-tab${isMap ? ' active' : ''}`}
            onClick={() => navigate('/map')}
            aria-current={isMap ? 'page' : undefined}
            aria-label="포토맵"
          >
            포토맵
          </button>
        </nav>

        <div className="topbar-actions">
          <button type="button" className="btn btn-key btn-sm" onClick={onAdd}>
            + 장소 담기
          </button>
        </div>
      </div>
    </header>
  )
}
