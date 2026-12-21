import { useEffect, useRef } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'
import type { ThemeMode } from '../lib/theme'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import type { LegalTab } from './LegalModal'
import { ThemeSegmented } from './ThemeControl'

interface MyInfoSheetProps {
  open: boolean
  onClose: () => void
  isSupabaseConfigured?: boolean
  user?: User | null
  syncStatus?: SyncStatus
  /** 화면 모드 (기기 설정 · 라이트 · 다크) */
  themeMode: ThemeMode
  onThemeChange: (mode: ThemeMode) => void
  onLogin?: () => void
  onLogout?: () => void
  onSyncNow?: () => void
  onChangePassword?: () => void
  onDeleteAccount?: () => void
  onOpenLegal?: (tab: LegalTab) => void
  /** 위에 다른 모달(약관 등)이 열려 있을 때는 Esc·배경 클릭으로 닫지 않는다 */
  suspended?: boolean
}

interface UserMeta {
  full_name?: string
  name?: string
  avatar_url?: string
  picture?: string
}

/** 사용자가 만든 iCloud 단축어「📍 코코플레이스 담기」 — 버튼 한 번으로 단축어 앱에 추가 */
export const SHORTCUT_ICLOUD_URL = 'https://www.icloud.com/shortcuts/daf1b5bbf0cb4d2a982bbd8b5275c408'

/** 모바일 하단 탭바의 「내 정보」 — 계정 · 화면 모드 · 비밀번호 · 약관 · 탈퇴 메뉴를 한 시트에 모은다 */
export function MyInfoSheet({
  open,
  onClose,
  isSupabaseConfigured = false,
  user = null,
  syncStatus = 'idle',
  themeMode,
  onThemeChange,
  onLogin,
  onLogout,
  onSyncNow,
  onChangePassword,
  onDeleteAccount,
  onOpenLegal,
  suspended = false,
}: MyInfoSheetProps) {
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !suspended) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, suspended, onClose])

  if (!open) return null

  const meta = (user?.user_metadata ?? {}) as UserMeta
  const displayName = String(meta.full_name || meta.name || user?.email || '').trim()
  const avatarUrl =
    typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : ''
  const initial = (displayName || user?.email || '?').trim().charAt(0).toUpperCase()
  const statusLabel = syncStatus === 'syncing' ? '동기화 중' : syncStatus === 'error' ? '동기화 오류' : '클라우드 연결됨'
  const statusClass = syncStatus === 'syncing' ? ' is-syncing' : syncStatus === 'error' ? ' is-error' : ''

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !suspended) onClose()
      }}
    >
      <div
        className="modal-sheet myinfo-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="myinfo-title"
        data-testid="myinfo-sheet"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" id="myinfo-title">
            내 정보
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="내 정보 닫기">
            ✕
          </button>
        </div>

        <div className="modal-body myinfo-body">
          {isSupabaseConfigured && (
            <section className="myinfo-account" aria-label="계정">
              {user ? (
                <>
                  <span className="myinfo-avatar" aria-hidden="true">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      initial
                    )}
                  </span>
                  <div className="myinfo-account-text">
                    <strong className="myinfo-account-name">{displayName || '내 계정'}</strong>
                    {user.email && user.email !== displayName && (
                      <span className="myinfo-account-email">{user.email}</span>
                    )}
                    <span className={`myinfo-sync${statusClass}`}>
                      <span className="myinfo-sync-dot" aria-hidden="true" />
                      {statusLabel}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="myinfo-account-text">
                    <strong className="myinfo-account-name">로그인하고 어느 기기에서든 이어서 보세요</strong>
                    <span className="myinfo-account-email">저장한 장소가 클라우드에 안전하게 보관돼요.</span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-key btn-sm myinfo-login-btn"
                    onClick={() => {
                      onClose()
                      onLogin?.()
                    }}
                  >
                    로그인
                  </button>
                </>
              )}
            </section>
          )}

          <section className="myinfo-section" aria-label="화면 모드">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">화면 모드</span>
              <span className="myinfo-section-hint">기기 설정을 따르거나 라이트·다크를 고정해요</span>
            </div>
            <ThemeSegmented mode={themeMode} onChange={onThemeChange} name="theme-mode-sheet" className="myinfo-segmented" />
          </section>

          <section className="myinfo-section myinfo-shortcut" aria-label="아이폰 단축어">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">📲 아이폰 단축어로 인스타/유튜브에서 바로 담기</span>
            </div>
            <p className="myinfo-shortcut-desc">
              버튼을 눌러 단축어를 추가하면 인스타·유튜브·네이버에서 공유 → &apos;📍 코코플레이스 담기&apos;로 바로 저장할 수 있어요.
            </p>
            <a
              className="btn btn-key myinfo-shortcut-add"
              href={SHORTCUT_ICLOUD_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="shortcut-add-btn"
            >
              📲 아이폰 단축어 바로 추가
            </a>
          </section>

          <nav className="myinfo-menu" aria-label="내 정보 메뉴">
            {isSupabaseConfigured && user && (
              <button
                type="button"
                className="myinfo-item"
                onClick={() => {
                  onClose()
                  onSyncNow?.()
                }}
              >
                <span aria-hidden="true">🔄</span> 지금 다시 동기화
              </button>
            )}
            {isSupabaseConfigured && user && (
              <button
                type="button"
                className="myinfo-item"
                onClick={() => {
                  onClose()
                  onChangePassword?.()
                }}
              >
                <span aria-hidden="true">🔑</span> 비밀번호 변경
              </button>
            )}
            <button
              type="button"
              className="myinfo-item"
              onClick={() => {
                onClose()
                onOpenLegal?.('privacy')
              }}
            >
              <span aria-hidden="true">📄</span> 개인정보처리방침
            </button>
            <button
              type="button"
              className="myinfo-item"
              onClick={() => {
                onClose()
                onOpenLegal?.('terms')
              }}
            >
              <span aria-hidden="true">📜</span> 이용약관
            </button>
            {isSupabaseConfigured && user && (
              <>
                <div className="myinfo-sep" role="separator" />
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => {
                    onClose()
                    onLogout?.()
                  }}
                >
                  로그아웃
                </button>
                <button
                  type="button"
                  className="myinfo-item myinfo-item--withdraw"
                  onClick={() => {
                    onClose()
                    onDeleteAccount?.()
                  }}
                >
                  <span aria-hidden="true">⚠️</span> 회원 탈퇴
                </button>
              </>
            )}
          </nav>
        </div>
      </div>
    </div>
  )
}
