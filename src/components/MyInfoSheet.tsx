import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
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
  ArchiveIcon,
  BellIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  FileIcon,
  KeyIcon,
  LogoutIcon,
  PosterIcon,
  RefreshIcon,
  ScrollIcon,
  ShareIcon,
  SmartphoneIcon,
  UploadIcon,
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
  /** 이 기기에 저장된 내 장소 수 — 데이터 백업·복원 행 배지와 안내에 쓴다 */
  placeCount?: number
  /** 방문 발자국 포스터 행 — App 의 발자국 포스터 모달을 연다 */
  onOpenFootprint?: () => void
  /** 다녀온 곳(VISIT) 수 — 발자국 포스터 행 배지 */
  visitedCount?: number
  /** 데이터 백업·복원: 내 장소를 JSON 파일로 내려받기 */
  onExportData?: () => void
  /** 데이터 백업·복원: JSON 파일을 읽어 기존 장소와 합치기 */
  onImportData?: (file: File) => Promise<{ ok: boolean; message: string }>
  /** 위에 다른 모달(약관·비밀번호·탈퇴 확인 등)이 열려 있을 때는 Esc·배경 클릭으로 닫지 않는다 */
  suspended?: boolean
  /** 공유방 웹 푸시 알림 상태 — 내 정보의 `공유방 알림` 스위치가 따른다 */
  push?: { enabled: boolean; busy: boolean; iosNeedsInstall: boolean; supported: boolean }
  /** `공유방 알림` 스위치를 누르면 — App 의 usePushNotifications.toggle */
  onTogglePush?: () => void
}

interface UserMeta {
  full_name?: string
  name?: string
  avatar_url?: string
  picture?: string
}

/** 사용자가 만든 iCloud 단축어「🔗 링크로 코코플레이스 담기」 — 링크 공유용 (기존 URL 유지) */
export const SHORTCUT_ICLOUD_URL = 'https://www.icloud.com/shortcuts/daf1b5bbf0cb4d2a982bbd8b5275c408'

/** 사용자가 만든 iCloud 단축어「📸 캡처로 코코플레이스 담기」 — 화면 캡처 글자 읽기용 */
export const SHORTCUT_CAPTURE_ICLOUD_URL = 'https://www.icloud.com/shortcuts/8386895d83d54e17acc50fe5548a139f'

/** 안드로이드(갤럭시 등) 기기인지 — navigator.userAgent 의 'Android' 로 판단한다 */
export function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  return /Android/i.test(navigator.userAgent)
}

/**
 * 상단 사람 아이콘으로 여는 「내 정보」 시트 —
 * 계정(로그인·동기화·비밀번호·로그아웃·탈퇴) · 화면 모드 · 아이폰 단축어 · 약관을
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
  placeCount = 0,
  onOpenFootprint,
  visitedCount = 0,
  onExportData,
  onImportData,
  suspended = false,
  push,
  onTogglePush,
}: MyInfoSheetProps) {
  useBodyScrollLock(open)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)
  /** main: 내 정보 목록 · shortcut: 아이폰 단축어 상세 · share: 안드로이드 공유로 바로 담기 상세 · backup: 데이터 백업·복원 상세 */
  const [view, setView] = useState<'main' | 'shortcut' | 'share' | 'backup'>('main')
  const [importing, setImporting] = useState(false)
  const [backupStatus, setBackupStatus] = useState('')
  const [backupStatusOk, setBackupStatusOk] = useState(true)

  // 시트를 열 때마다 첫 화면(목록)으로 돌아온다
  useEffect(() => {
    if (open) {
      setView('main')
      setBackupStatus('')
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || suspended) return
      if (view !== 'main') setView('main')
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
  // 안드로이드(갤럭시)는 아이폰 단축어 대신 「공유로 바로 담기」 안내를 보여 준다
  const isAndroid = isAndroidDevice()
  const inShortcutView = view === 'shortcut'
  const inShareView = view === 'share'
  const inBackupView = view === 'backup'
  const viewTitle = inShareView ? '공유로 바로 담기' : inShortcutView ? '아이폰 단축어' : inBackupView ? '데이터 백업·복원' : '내 정보'

  const closeThen = (action?: () => void) => {
    onClose()
    action?.()
  }

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !onImportData) return
    setImporting(true)
    setBackupStatus('가져오는 중…')
    setBackupStatusOk(true)
    try {
      const result = await onImportData(file)
      setBackupStatus(result.message)
      setBackupStatusOk(result.ok)
    } catch {
      setBackupStatus('파일을 읽지 못했어요. 다시 시도해 주세요.')
      setBackupStatusOk(false)
    } finally {
      setImporting(false)
    }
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
            {view !== 'main' && (
              <button
                type="button"
                className="icon-btn myinfo-back-btn"
                onClick={() => setView('main')}
                aria-label="뒤로 가기"
                data-testid={inShortcutView ? 'shortcut-back-btn' : inShareView ? 'share-back-btn' : 'backup-back-btn'}
              >
                <ChevronLeftIcon size={17} />
              </button>
            )}
            <h2 className="modal-title" id="myinfo-title">
              {viewTitle}
            </h2>
          </div>
          <button type="button" className="icon-btn myinfo-close-btn" onClick={onClose} aria-label="내 정보 닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body myinfo-body">
          {inShareView ? (
            <section
              className="myinfo-shortcut-view myinfo-share-view"
              aria-label="공유로 바로 담기 안내"
              data-testid="myinfo-android-share-view"
            >
              <div className="myinfo-shortcut-card">
                <span className="myinfo-shortcut-card-icon" aria-hidden="true">
                  <ShareIcon size={24} />
                </span>
                <strong className="myinfo-shortcut-heading">크롬에서 홈 화면에 추가하면 공유로 바로 담아요</strong>
                <p className="myinfo-shortcut-desc">
                  크롬에서 코코플레이스를 <strong>홈 화면에 추가(앱 설치)</strong> 해 두면, 유튜브·인스타에서{' '}
                  <strong>공유 → 코코플레이스</strong>를 눌러 바로 담을 수 있어요. 링크뿐 아니라{' '}
                  <strong>캡처·갤러리 이미지</strong>를 공유해도 코코플레이스가 바로 떠서 글자를 읽어 장소를 자동으로
                  채워요.
                </p>
              </div>
              <ol className="myinfo-share-steps">
                <li>
                  크롬에서 코코플레이스를 연 뒤 오른쪽 위 <b>⋮</b> → <b>홈 화면에 추가</b> → <b>설치</b>를 눌러요.
                </li>
                <li>
                  유튜브·인스타·네이버지도에서 마음에 드는 장소를 연 뒤 <b>공유</b>를 눌러요.
                </li>
                <li>
                  링크뿐 아니라 화면을 캡처한 이미지나 갤러리 사진도 공유할 수 있어요 — 글자가 또렷한 캡처일수록 잘
                  읽어요.
                </li>
                <li>
                  뜨는 목록에서 <b>코코플레이스</b>를 고르면 장소 담기 화면이 저절로 열려요. 이미지로 공유하면 글자를
                  읽어 장소명·주소·메모를 자동으로 채워요.
                </li>
              </ol>
            </section>
          ) : inShortcutView ? (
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
                  아이폰 단축어를 추가해 두면 공유 화면에서 코코플레이스를 골라 장소를 바로 담을 수 있어요. 담는
                  방법에 맞는 단축어를 골라 추가해 주세요.
                </p>
              </div>
              <div className="myinfo-shortcut-option" data-testid="shortcut-link-option">
                <p className="myinfo-shortcut-desc">
                  <strong className="myinfo-shortcut-option-title">🔗 링크 공유용</strong>
                  유튜브·네이버·인스타 게시물의 링크를 공유하면 링크를 읽어 장소를 바로 채워요.
                </p>
                <a
                  className="btn btn-key myinfo-shortcut-add"
                  href={SHORTCUT_ICLOUD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="shortcut-add-btn"
                >
                  🔗 링크로 코코플레이스 담기
                </a>
              </div>
              <div className="myinfo-shortcut-option" data-testid="shortcut-capture-option">
                <p className="myinfo-shortcut-desc">
                  <strong className="myinfo-shortcut-option-title">📸 캡처 공유용</strong>
                  인스타·지도 화면을 캡처해 공유하면 아이폰이 글자를 읽어 장소·주소·메모를 바로 채워요.
                </p>
                <a
                  className="btn btn-key myinfo-shortcut-add"
                  href={SHORTCUT_CAPTURE_ICLOUD_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="shortcut-capture-add-btn"
                >
                  📸 캡처로 코코플레이스 담기
                </a>
              </div>
            </section>
          ) : inBackupView ? (
            <section className="myinfo-backup-view" aria-label="데이터 백업·복원" data-testid="myinfo-backup-view">
              <div className="myinfo-shortcut-card">
                <span className="myinfo-shortcut-card-icon" aria-hidden="true">
                  <ArchiveIcon size={24} />
                </span>
                <strong className="myinfo-shortcut-heading">내 장소 {placeCount}곳을 JSON 파일 하나로</strong>
                <p className="myinfo-shortcut-desc">
                  로그인하지 않아도 이 기기에 담은 장소를 파일로 내보내고, 다른 기기·브라우저에서 불러와 합칠 수
                  있어요. 이미 있는 장소는 중복으로 더하지 않아요.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-key myinfo-shortcut-add"
                onClick={() => {
                  setBackupStatus('')
                  onExportData?.()
                }}
                data-testid="backup-export-btn"
              >
                <DownloadIcon size={18} />
                JSON 파일로 내보내기
              </button>
              <button
                type="button"
                className="btn btn-ghost myinfo-shortcut-add myinfo-backup-import-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
                data-testid="backup-import-btn"
              >
                <UploadIcon size={18} />
                {importing ? '불러오는 중…' : 'JSON 파일 불러오기'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="myinfo-backup-file"
                onChange={handleImportFile}
                data-testid="backup-import-input"
                tabIndex={-1}
                aria-hidden="true"
              />
              {backupStatus && (
                <p
                  className={`myinfo-backup-status${backupStatusOk ? ' is-ok' : ' is-error'}`}
                  role="status"
                  data-testid="backup-status"
                >
                  {backupStatus}
                </p>
              )}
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
                {onTogglePush && (
                  <>
                    <button
                      type="button"
                      className="myinfo-item myinfo-push-row"
                      role="switch"
                      aria-checked={push?.enabled ? true : false}
                      aria-label="공유방 알림"
                      onClick={onTogglePush}
                      disabled={push?.busy}
                      data-testid="myinfo-push-toggle"
                    >
                      <span className="myinfo-item-icon myinfo-item-icon--accent" aria-hidden="true">
                        <BellIcon size={17} />
                      </span>
                      <span className="myinfo-item-label">공유방 알림</span>
                      <span className="push-switch-state" data-testid="myinfo-push-state">
                        {push?.busy ? '…' : push?.enabled ? '켜짐' : '꺼짐'}
                      </span>
                      <span className={`push-switch${push?.enabled ? ' is-on' : ''}`} aria-hidden="true">
                        <span className="push-switch-knob" />
                      </span>
                    </button>
                    {push?.iosNeedsInstall && (
                      <p className="myinfo-push-hint" data-testid="myinfo-push-ios-hint">
                        아이폰은 홈 화면에 추가한 앱에서 알림을 받을 수 있어요.
                      </p>
                    )}
                  </>
                )}
                {onOpenFootprint && (
                  <button
                    type="button"
                    className="myinfo-item"
                    onClick={() => closeThen(onOpenFootprint)}
                    data-testid="myinfo-footprint-row"
                  >
                    <span className="myinfo-item-icon" aria-hidden="true">
                      <PosterIcon size={17} />
                    </span>
                    <span className="myinfo-item-label">방문 발자국 포스터</span>
                    {visitedCount > 0 && (
                      <span className="myinfo-badge" data-testid="myinfo-footprint-count">
                        {visitedCount}곳
                      </span>
                    )}
                    <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                  </button>
                )}
                {isAndroid ? (
                  <button
                    type="button"
                    className="myinfo-item"
                    onClick={() => setView('share')}
                    data-testid="myinfo-share-row"
                  >
                    <span className="myinfo-item-icon" aria-hidden="true">
                      <ShareIcon size={17} />
                    </span>
                    <span className="myinfo-item-label">공유로 바로 담기</span>
                    <ChevronRightIcon size={14} className="myinfo-item-chevron" />
                  </button>
                ) : (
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
                )}
                <button
                  type="button"
                  className="myinfo-item"
                  onClick={() => {
                    setBackupStatus('')
                    setView('backup')
                  }}
                  data-testid="myinfo-backup-row"
                >
                  <span className="myinfo-item-icon" aria-hidden="true">
                    <ArchiveIcon size={17} />
                  </span>
                  <span className="myinfo-item-label">데이터 백업·복원</span>
                  <span className="myinfo-badge" data-testid="myinfo-place-count">{placeCount}곳</span>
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
