import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'
import type { ResolvedTheme } from '../lib/theme'
import { ThemeQuickToggle } from './ThemeControl'
import { UserIcon, PlusIcon } from './Icons'

interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  /** Supabase 환경변수가 설정돼 있을 때만 계정 연결 상태 점을 보여 준다 */
  isSupabaseConfigured?: boolean
  user?: User | null
  syncStatus?: SyncStatus
  resolvedTheme: ResolvedTheme
  /** 헤더의 해/달 아이콘 빠른 전환 (라이트 ↔ 다크) — 데스크톱에서만 보이고 모바일에서는 내 정보 시트 안에 있다 */
  onToggleTheme: () => void
  /** 데스크톱 전용 「+ 장소 담기」 버튼 */
  onAdd?: () => void
  /** 오른쪽 사람 아이콘 → 내 정보 시트(MyInfoSheet) 열기 — 계정·화면 모드·단축어·AI 설정·약관 */
  onOpenMyInfo?: () => void
}

interface GoogleMeta {
  full_name?: string
  name?: string
}

/** 데스크톱 상단 길잡이 — 모바일(<= 640px)에서는 하단 탭바가 대신한다 */
const NAV_ITEMS: { to: string; label: string; testId: string }[] = [
  { to: '/', label: '모아보기', testId: 'nav-board' },
  { to: '/map', label: '포토맵', testId: 'nav-map' },
  { to: '/nearby', label: '내 주변', testId: 'nav-nearby' },
  { to: '/rooms', label: '공유방', testId: 'nav-rooms' },
]

function isActiveNav(pathname: string, to: string): boolean {
  if (to === '/') return pathname !== '/map' && pathname !== '/nearby' && pathname !== '/rooms'
  return pathname === to
}

export function TopBar({
  pathname,
  navigate,
  isSupabaseConfigured = false,
  user = null,
  syncStatus = 'idle',
  resolvedTheme,
  onToggleTheme,
  onAdd,
  onOpenMyInfo,
}: TopBarProps) {
  const meta = (user?.user_metadata ?? {}) as GoogleMeta
  const displayName = String(meta.full_name || meta.name || user?.email || '').trim()
  const loggedIn = Boolean(isSupabaseConfigured && user)
  const statusLabel = syncStatus === 'syncing' ? '동기화 중' : syncStatus === 'error' ? '동기화 오류' : '클라우드 연결됨'
  const infoLabel = loggedIn ? `${statusLabel} — 내 정보 열기` : '내 정보 열기'
  const infoTitle = loggedIn ? `${displayName || '내 계정'} · ${statusLabel}` : '내 정보'

  return (
    <header className="topbar">
      <div className="topbar-row">
        <button
          type="button"
          className="brand"
          onClick={() => navigate('/')}
          aria-label="코코플레이스 홈으로 이동"
        >
          <span className="brand-logo" aria-hidden="true">
            <img className="brand-logo-img" src="/icon-192.png?v=2" alt="" draggable={false} decoding="async" />
          </span>
          <span className="brand-title">코코플레이스</span>
        </button>

        <nav className="nav-tabs" aria-label="화면 전환">
          {NAV_ITEMS.map((item) => {
            const active = isActiveNav(pathname, item.to)
            return (
              <button
                key={item.to}
                type="button"
                className={`nav-tab${active ? ' active' : ''}`}
                onClick={() => navigate(item.to)}
                aria-current={active ? 'page' : undefined}
                data-testid={item.testId}
              >
                {item.label}
              </button>
            )
          })}
        </nav>

        <div className="topbar-actions">
          <ThemeQuickToggle resolved={resolvedTheme} onToggle={onToggleTheme} />

          {onAdd && (
            <button type="button" className="topbar-add-btn" onClick={onAdd}>
              <PlusIcon size={14} strokeWidth={2.2} />
              장소 담기
            </button>
          )}

          <button
            type="button"
            className={`myinfo-btn${loggedIn ? ' is-logged-in' : ''}${
              syncStatus === 'syncing' ? ' is-syncing' : ''
            }${syncStatus === 'error' ? ' is-error' : ''}`}
            onClick={() => onOpenMyInfo?.()}
            aria-label={infoLabel}
            aria-haspopup="dialog"
            title={infoTitle}
            data-testid="myinfo-btn"
          >
            <UserIcon size={20} />
            {loggedIn && (
              <span
                className={`myinfo-status-dot${syncStatus === 'error' ? ' is-error' : ''}`}
                aria-hidden="true"
                data-testid="myinfo-status-dot"
              />
            )}
          </button>
        </div>
      </div>
    </header>
  )
}
