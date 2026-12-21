import { useEffect, useRef } from 'react'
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
  ChevronRightIcon,
  CloseIcon,
  FileIcon,
  KeyIcon,
  PhoneIcon,
  RefreshIcon,
  ScrollIcon,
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
  /** 비로그인 상태의 「비밀번호 찾기」 — 로그인 모달의 비밀번호 찾기로 안내 */
  onFindPassword?: () => void
  onLogout?: () => void
  onSyncNow?: () => void
  onChangePassword?: () => void
  onDeleteAccount?: () => void
  onOpenLegal?: (tab: LegalTab) => void
  /** AI 설정(ApiKeyModal) 열기 — API 키·제공자(모델) 설정 */
  onOpenApiKeys?: () => void
  /** AI 키가 하나라도 저장돼 있는지 — 버튼 옆 상태 배지 */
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
 * 계정(로그인·동기화·비밀번호·로그아웃·탈퇴) · 화면 모드 · 아이폰 단축어 · AI 설정 · 약관을 한 곳에 모은다.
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
  onFindPassword,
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
  const loggedIn = Boolean(isSupabaseConfigured && user)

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
          <button type="button" className="icon-btn myinfo-close-btn" onClick={onClose} aria-label="내 정보 닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body myinfo-body">
          <section className={`myinfo-account${loggedIn ? '' : ' myinfo-account--guest'}`} aria-label="계정">
            {loggedIn && user ? (
              <>
                <span className="myinfo-avatar" aria-hidden="true">
                  {avatarUrl ? <img src={avatarUrl} alt="" referrerPolicy="no-referrer" /> : initial}
                </span>
                <div className="myinfo-account-text">
                  <strong className="myinfo-account-name">{displayName || '내 계정'}</strong>
                  {user.email && user.email !== displayName && (
                    <span className="myinfo-account-email">{user.email}</span>
                  )}
                  <span className={`myinfo-sync${statusClass}`} data-testid="myinfo-sync-status">
                    <span className="myinfo-sync-dot" aria-hidden="true" />
                    {statusLabel}
                  </span>
                  <div className="myinfo-account-actions">
                    <button
                      type="button"
                      className="myinfo-mini-btn"
                      onClick={() => {
                        onClose()
                        onSyncNow?.()
                      }}
                      data-testid="myinfo-sync-now"
                    >
                      <RefreshIcon size={14} />
                      지금 다시 동기화
                    </button>
                    <button
                      type="button"
                      className="myinfo-mini-btn"
                      onClick={() => {
                        onClose()
                        onChangePassword?.()
                      }}
                      data-testid="myinfo-change-password"
                    >
                      <KeyIcon size={14} />
                      비밀번호 변경
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="myinfo-account-text">
                  <strong className="myinfo-account-name">로그인하고 어느 기기에서든 이어서 보세요</strong>
                  <span className="myinfo-account-email">저장한 장소가 클라우드에 안전하게 보관돼요.</span>
                  {isSupabaseConfigured && (
                    <button
                      type="button"
                      className="myinfo-find-btn"
                      onClick={() => {
                        onClose()
                        onFindPassword?.()
                      }}
                      data-testid="myinfo-find-password"
                    >
                      비밀번호 찾기
                    </button>
                  )}
                </div>
                {isSupabaseConfigured && (
                  <button
                    type="button"
                    className="btn btn-key btn-sm myinfo-login-btn"
                    onClick={() => {
                      onClose()
                      onLogin?.()
                    }}
                    data-testid="myinfo-login"
                  >
                    로그인
                  </button>
                )}
              </>
            )}
          </section>

          <section className="myinfo-section" aria-label="화면 모드">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">화면 모드</span>
              <span className="myinfo-section-hint">기기 설정을 따르거나 라이트·다크를 고정해요</span>
            </div>
            <ThemeSegmented mode={themeMode} onChange={onThemeChange} name="theme-mode-sheet" className="myinfo-segmented" />
          </section>

          <section className="myinfo-section myinfo-shortcut" aria-label="아이폰 단축어">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title myinfo-shortcut-title">
                <PhoneIcon size={15} />
                아이폰 단축어로 인스타/유튜브에서 바로 담기
              </span>
            </div>
            <p className="myinfo-shortcut-desc">
              버튼을 눌러 단축어를 추가하면 인스타·유튜브·네이버에서 공유 → &apos;📍 코코플레이스 담기&apos;로 바로 저장할 수
              있어요.
            </p>
            <a
              className="btn btn-key myinfo-shortcut-add"
              href={SHORTCUT_ICLOUD_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="shortcut-add-btn"
            >
              <PhoneIcon size={17} />
              아이폰 단축어 바로 추가
            </a>
          </section>

          <section className="myinfo-section myinfo-ai" aria-label="AI 설정">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title myinfo-shortcut-title">
                <KeyIcon size={15} />
                AI 설정
              </span>
              <span className="myinfo-section-hint">사진·링크 자동 채우기</span>
            </div>
            <p className="myinfo-shortcut-desc">
              장소·주소·사진 검색(카카오·네이버)은 기본으로 준비돼 있어요. 사진·링크 자동 채우기에 쓸 AI 키와 모델은
              여기서 설정할 수 있어요.
            </p>
            <button
              type="button"
              className="settings-ai-btn"
              data-testid="myinfo-ai-btn"
              onClick={() => {
                onClose()
                onOpenApiKeys?.()
              }}
            >
              <span className="settings-ai-btn-label myinfo-ai-btn-label">
                <KeyIcon size={16} />
                AI 설정 열기
              </span>
              <span className={`settings-ai-state${apiKeyReady ? ' is-ready' : ''}`}>
                {apiKeyReady ? 'AI 키 설정됨' : 'AI 키 미설정'}
              </span>
              <ChevronRightIcon size={14} className="myinfo-item-chevron" />
            </button>
          </section>

          <nav className="myinfo-menu" aria-label="내 정보 메뉴">
            <button
              type="button"
              className="myinfo-item"
              onClick={() => {
                onClose()
                onOpenLegal?.('privacy')
              }}
            >
              <span className="myinfo-item-icon" aria-hidden="true">
                <FileIcon size={17} />
              </span>
              개인정보처리방침
              <ChevronRightIcon size={14} className="myinfo-item-chevron" />
            </button>
            <button
              type="button"
              className="myinfo-item"
              onClick={() => {
                onClose()
                onOpenLegal?.('terms')
              }}
            >
              <span className="myinfo-item-icon" aria-hidden="true">
                <ScrollIcon size={17} />
              </span>
              이용약관
              <ChevronRightIcon size={14} className="myinfo-item-chevron" />
            </button>

            {loggedIn && (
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
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <AlertIcon size={17} />
                  </span>
                  회원 탈퇴
                </button>
              </>
            )}
          </nav>
        </div>
      </div>
    </div>
  )
}
