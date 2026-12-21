import { useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import type { SyncStatus } from '../lib/placeSync'
import type { ThemeMode } from '../lib/theme'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import type { LegalTab } from './LegalModal'
import { ThemeSegmented } from './ThemeControl'
import {
  AlertIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FileIcon,
  KeyIcon,
  LogoutIcon,
  RefreshIcon,
  ScrollIcon,
  SmartphoneIcon,
  UserIcon,
} from './Icons'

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
  /** AI 설정(ApiKeyModal) 열기 — API 키·제공자(모델) 설정 */
  onOpenApiKeys?: () => void
  /** AI 키가 하나라도 저장돼 있는지 — 행 오른쪽 상태 배지 */
  apiKeyReady?: boolean
  /** 위에 다른 모달(약관·비밀번호·탈퇴 확인 등)이 열려 있을 때는 Esc·배경 클릭으로 닫지 않는다 */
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

/**
 * 상단 사람 아이콘으로 여는 「내 정보」 시트 —
 * 계정(로그인·동기화·비밀번호·로그아웃·탈퇴) · 화면 모드 · 아이폰 단축어 · AI 설정 · 약관을
 * 모두 같은 모양의 한 줄 리스트 행(아이콘 + 제목 + 배지/꺾쇠)으로 통일한다.
 * 아이폰 단축어 행을 누르면 같은 시트 안의 상세 화면으로 전환된다.
 */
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
  onOpenApiKeys,
  apiKeyReady = false,
  suspended = false,
}: MyInfoSheetProps) {
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)
  /** main: 내 정보 목록 · shortcut: 아이폰 단축어 상세 안내 */
  const [view, setView] = useState<'main' | 'shortcut'>('main')

  // 시트를 열 때마다 첫 화면(목록)으로 돌아온다
  useEffect(() => {
    if (open) setView('main')
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || suspended) return
      if (view === 'shortcut') setView('main')
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, suspended, onClose, view])

  if (!open) return null

  const meta = (user?.user_metadata ?? {}) as UserMeta
  const displayName = String(meta.full_name || meta.name || user?.email || '').trim()
  const avatarUrl =
    typeof meta.avatar_url === 'string' ? meta.avatar_url : typeof meta.picture === 'string' ? meta.picture : ''
  const initial = (displayName || user?.email || '?').trim().charAt(0).toUpperCase()
  const statusLabel = syncStatus === 'syncing' ? '동기화 중' : syncStatus === 'error' ? '동기화 오류' : '클라우드 연결됨'
  const statusClass = syncStatus === 'syncing' ? ' is-syncing' : syncStatus === 'error' ? ' is-error' : ''
  const loggedIn = Boolean(isSupabaseConfigured && user)
  const inShortcutView = view === 'shortcut'

  const closeThen = (action?: () => void) => {
    onClose()
    action?.()
  }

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
          <div className="myinfo-heading">
            {inShortcutView && (
              <button
                type="button"
                className="icon-btn myinfo-back-btn"
                onClick={() => setView('main')}
                aria-label="뒤로 가기"
                data-testid="shortcut-back-btn"
              >
                <ChevronLeftIcon size={17} />
              </button>
            )}
            <h2 className="modal-title" id="myinfo-title">
              {inShortcutView ? '아이폰 단축어' : '내 정보'}
            </h2>
          </div>
          <button type="button" className="icon-btn myinfo-close-btn" onClick={onClose} aria-label="내 정보 닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body myinfo-body">
          {inShortcutView ? (
            <section
              className="myinfo-shortcut-view"
              aria-label="아이폰 단축어 안내"
              data-testid="myinfo-shortcut-view"
            >
              <div className="myinfo-shortcut-card">
                <span className="myinfo-shortcut-card-icon" aria-hidden="true">
                  <SmartphoneIcon size={24} />
                </span>
                <strong className="myinfo-shortcut-heading">인스타·유튜브·네이버에서 공유해서 바로 담기</strong>
                <p className="myinfo-shortcut-desc">
                  인스타·유튜브·네이버에서 공유 → &apos;📍 코코플레이스 담기&apos;로 바로 저장할 수 있어요.
                </p>
              </div>
              <a
                className="btn btn-key myinfo-shortcut-add"
                href={SHORTCUT_ICLOUD_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="shortcut-add-btn"
              >
                <SmartphoneIcon size={18} />
                아이폰 단축어 바로 추가
              </a>
            </section>
          ) : (
            <>
              {loggedIn && user ? (
                <section className="myinfo-account-section" aria-label="계정">
                  <div className="myinfo-account">
                    <span className="myinfo-avatar" aria-hidden="true">
                      {avatarUrl ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" /> : initial}
                    </span>
                    <div className="myinfo-account-text">
                      <strong className="myinfo-account-name">{displayName || '내 계정'}</strong>
                      {user.email && user.email !== displayName && (
                        <span className="myinfo-account-email">{user.email}</span>
                      )}
                    </div>
                    <span className={`myinfo-sync${statusClass}`} data-testid="myinfo-sync-status">
                      <span className="myinfo-sync-dot" aria-hidden="true" />
                      {statusLabel}
                    </span>
                  </div>
                  <nav className="myinfo-menu" aria-label="계정 관리 메뉴">
                    <button
                      type="button"
                      className="myinfo-item"
                      onClick={() => closeThen(onSyncNow)}
                      data-testid="myinfo-sync-now"
                    >
                      <span className="myinfo-item-icon" aria-hidden="true">
                        <RefreshIcon size={17} />
                      </span>
                      <span className="myinfo-item-label">클라우드 다시 동기화</span>
                      <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                    </button>
                    <button
                      type="button"
                      className="myinfo-item"
                      onClick={() => closeThen(onChangePassword)}
                      data-testid="myinfo-change-password"
                    >
                      <span className="myinfo-item-icon" aria-hidden="true">
                        <KeyIcon size={17} />
                      </span>
                      <span className="myinfo-item-label">비밀번호 변경</span>
                      <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                    </button>
                  </nav>
                </section>
              ) : (
                isSupabaseConfigured && (
                  <section aria-label="로그인">
                    <button
                      type="button"
                      className="myinfo-item myinfo-login-row"
                      onClick={() => closeThen(onLogin)}
                      data-testid="myinfo-login"
                    >
                      <span className="myinfo-item-icon myinfo-item-icon--accent" aria-hidden="true">
                        <UserIcon size={17} />
                      </span>
                      <span className="myinfo-item-label">로그인하고 기기 간 동기화하기</span>
                      <span className="myinfo-login-cta">로그인</span>
                    </button>
                  </section>
                )
              )}

              <section className="myinfo-section" aria-label="화면 모드">
                <div className="myinfo-section-head">
                  <span className="myinfo-section-title">화면 모드</span>
                  <span className="myinfo-section-hint">기기 설정을 따르거나 라이트·다크를 고정해요</span>
                </div>
                <ThemeSegmented
                  mode={themeMode}
                  onChange={onThemeChange}
                  name="theme-mode-sheet"
                  className="myinfo-segmented"
                />
              </section>

              <nav className="myinfo-menu" aria-label="내 정보 메뉴">
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => setView('shortcut')}
                  data-testid="myinfo-shortcut-row"
                >
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <SmartphoneIcon size={17} />
                  </span>
                  <span className="myinfo-item-label">아이폰 단축어</span>
                  <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                </button>
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => closeThen(onOpenApiKeys)}
                  data-testid="myinfo-ai-btn"
                >
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <KeyIcon size={17} />
                  </span>
                  <span className="myinfo-item-label">AI 설정</span>
                  <span className={`myinfo-badge${apiKeyReady ? ' is-ready' : ''}`} data-testid="myinfo-ai-state">
                    {apiKeyReady ? '연결됨' : 'AI 키 미설정'}
                  </span>
                  <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                </button>
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => closeThen(() => onOpenLegal?.('privacy'))}
                  data-testid="myinfo-privacy"
                >
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <FileIcon size={17} />
                  </span>
                  <span className="myinfo-item-label">개인정보처리방침</span>
                  <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                </button>
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => closeThen(() => onOpenLegal?.('terms'))}
                  data-testid="myinfo-terms"
                >
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <ScrollIcon size={17} />
                  </span>
                  <span className="myinfo-item-label">이용약관</span>
                  <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                </button>
              </nav>

              {loggedIn && (
                <nav className="myinfo-menu myinfo-menu--session" aria-label="로그인 메뉴">
                  <button
                    type="button"
                    className="myinfo-item"
                    onClick={() => closeThen(onLogout)}
                    data-testid="myinfo-logout"
                  >
                    <span className="myinfo-item-icon" aria-hidden="true">
                      <LogoutIcon size={17} />
                    </span>
                    <span className="myinfo-item-label">로그아웃</span>
                    <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                  </button>
                  <button
                    type="button"
                    className="myinfo-item myinfo-item--withdraw"
                    onClick={() => closeThen(onDeleteAccount)}
                    data-testid="myinfo-withdraw"
                  >
                    <span className="myinfo-item-icon" aria-hidden="true">
                      <AlertIcon size={17} />
                    </span>
                    <span className="myinfo-item-label">회원 탈퇴</span>
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
