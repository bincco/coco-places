import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'
import type { LegalTab } from './LegalModal'

interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  count: number
  /** Supabase 환경변수가 설정돼 있을 때만 계정/동기화 버튼을 보여 준다 */
  isSupabaseConfigured?: boolean
  user?: User | null
  syncStatus?: SyncStatus
  /** 로그인 버튼을 누르면 로그인 모달(LoginModal)을 연다 */
  onLogin?: () => void
  onLogout?: () => void
  onSyncNow?: () => void
  /** 계정 메뉴의 「비밀번호 변경」 → ChangePasswordModal 열기 */
  onChangePassword?: () => void
  /** 계정 메뉴의 「회원 탈퇴」 → DeleteAccountModal(확인) 열기 */
  onDeleteAccount?: () => void
  /** 계정 메뉴의 「개인정보처리방침」 / 「이용약관」 → LegalModal 열기 */
  onOpenLegal?: (tab: LegalTab) => void
}

interface GoogleMeta {
  full_name?: string
  name?: string
  avatar_url?: string
  picture?: string
}

export function TopBar({
  pathname,
  navigate,
  count,
  isSupabaseConfigured = false,
  user = null,
  syncStatus = 'idle',
  onLogin,
  onLogout,
  onSyncNow,
  onChangePassword,
  onDeleteAccount,
  onOpenLegal,
}: TopBarProps) {
  const isMap = pathname === '/map'
  const [menuOpen, setMenuOpen] = useState(false)
  const accountRef = useRef<HTMLDivElement>(null)

  // 메뉴 바깥을 누르거나 Esc 를 누르면 닫는다
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (ev: PointerEvent) => {
      if (accountRef.current && !accountRef.current.contains(ev.target as Node)) setMenuOpen(false)
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  // 로그인/로그아웃으로 user 가 바뀌면 열려 있던 계정 메뉴를 정리한다
  useEffect(() => {
    setMenuOpen(false)
  }, [user])

  const meta = (user?.user_metadata ?? {}) as GoogleMeta
  const displayName = String(meta.full_name || meta.name || user?.email || '').trim()
  const avatarUrl = typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : ''
  const initial = (displayName || user?.email || '?').trim().charAt(0).toUpperCase()
  const statusLabel = syncStatus === 'syncing' ? '동기화 중' : syncStatus === 'error' ? '동기화 오류' : '클라우드 연결됨'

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

        {isSupabaseConfigured && !user && (
          <div className="account-menu-wrap">
            <button
              type="button"
              className="account-btn account-btn--login"
              onClick={() => onLogin?.()}
              aria-haspopup="dialog"
              aria-label="로그인 창 열기"
              title="코코플레이스 아이디로 로그인"
            >
              <span>로그인</span>
            </button>
          </div>
        )}

        {isSupabaseConfigured && user && (
          <div className="account-menu-wrap" ref={accountRef}>
            <button
              type="button"
              className={`account-btn account-btn--user${syncStatus === 'syncing' ? ' is-syncing' : ''}${
                syncStatus === 'error' ? ' is-error' : ''
              }`}
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`${statusLabel} — ${displayName || '계정'} 메뉴 열기`}
              title={displayName || '계정'}
            >
              {avatarUrl ? (
                <img className="account-avatar" src={avatarUrl} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="account-avatar account-avatar--initial" aria-hidden="true">
                  {initial}
                </span>
              )}
              <span className="account-status">{statusLabel}</span>
            </button>

            {menuOpen && (
              <div className="account-popover" role="menu" aria-label="계정 메뉴">
                <div className="account-popover-head">
                  <strong className="account-popover-name">{displayName || '내 계정'}</strong>
                  {user.email && user.email !== displayName && (
                    <span className="account-popover-email">{user.email}</span>
                  )}
                </div>
                <p className="account-popover-note">이 계정의 클라우드에 장소가 저장돼요.</p>
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onSyncNow?.()
                  }}
                >
                  🔄 지금 다시 동기화
                </button>
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onChangePassword?.()
                  }}
                >
                  🔑 비밀번호 변경
                </button>
                <div className="account-popover-sep" role="separator" />
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenLegal?.('privacy')
                  }}
                >
                  📄 개인정보처리방침
                </button>
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onOpenLegal?.('terms')
                  }}
                >
                  📜 이용약관
                </button>
                <div className="account-popover-sep" role="separator" />
                <button
                  type="button"
                  className="account-popover-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onLogout?.()
                  }}
                >
                  로그아웃
                </button>
                <button
                  type="button"
                  className="account-popover-item account-popover-item--withdraw"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onDeleteAccount?.()
                  }}
                >
                  ⚠️ 회원 탈퇴
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
