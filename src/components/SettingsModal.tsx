import { useEffect, useRef } from 'react'
import type { ThemeMode } from '../lib/theme'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import type { LegalTab } from './LegalModal'
import { SHORTCUT_ICLOUD_URL } from './MyInfoSheet'
import { ThemeSegmented } from './ThemeControl'

interface SettingsModalProps {
  open: boolean
  onClose: () => void
  /** 화면 모드 (기기 설정 · 라이트 · 다크) */
  themeMode: ThemeMode
  onThemeChange: (mode: ThemeMode) => void
  /** 🔑 AI 설정(ApiKeyModal) 열기 — 지도·장소 검색은 서버 함수에 키를 숨겨 기본 제공된다 */
  onOpenApiKeys?: () => void
  /** AI 키가 하나라도 저장돼 있는지 — 버튼 옆 상태 배지 */
  apiKeyReady?: boolean
  /** 📄 개인정보처리방침 / 📜 이용약관 → LegalModal 열기 */
  onOpenLegal?: (tab: LegalTab) => void
  /** 위에 다른 모달(AI 설정 등)이 열려 있을 때는 Esc·배경 클릭으로 닫지 않는다 */
  suspended?: boolean
}

/**
 * 상단 우측 ⚙️ 설정 창 — 화면 모드 · 아이폰 단축어 · AI/지도 검색 설정 · 약관을 한 곳에 모은다.
 * 계정 관련(로그인·비밀번호 변경·로그아웃·회원 탈퇴)은 상단 계정 버튼 메뉴가 맡는다.
 */
export function SettingsModal({
  open,
  onClose,
  themeMode,
  onThemeChange,
  onOpenApiKeys,
  apiKeyReady = false,
  onOpenLegal,
  suspended = false,
}: SettingsModalProps) {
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

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !suspended) onClose()
      }}
    >
      <div
        className="modal-sheet settings-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        data-testid="settings-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" id="settings-title">
            ⚙️ 설정
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="설정 닫기">
            ✕
          </button>
        </div>

        <div className="modal-body myinfo-body settings-body">
          <section className="myinfo-section" aria-label="화면 모드">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">화면 모드</span>
              <span className="myinfo-section-hint">기기 설정을 따르거나 라이트·다크를 고정해요</span>
            </div>
            <ThemeSegmented
              mode={themeMode}
              onChange={onThemeChange}
              name="theme-mode-settings"
              className="myinfo-segmented"
            />
          </section>

          <section className="myinfo-section myinfo-shortcut" aria-label="아이폰 단축어">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">📲 아이폰 단축어</span>
            </div>
            <p className="myinfo-shortcut-desc">
              버튼을 눌러 단축어를 추가하면 인스타·유튜브·네이버에서 공유 → &apos;📍 코코플레이스 담기&apos;로 바로
              저장할 수 있어요.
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

          <section className="myinfo-section" aria-label="AI · 지도 검색 설정">
            <div className="myinfo-section-head">
              <span className="myinfo-section-title">🔑 AI · 지도 검색 설정</span>
            </div>
            <p className="settings-desc">
              🗺️ 장소·주소·사진 검색(카카오·네이버)은 기본으로 준비돼 있어요. 사진·링크 자동 채우기에 쓸 AI 키는 여기서
              넣을 수 있어요.
            </p>
            <button
              type="button"
              className="settings-ai-btn"
              data-testid="settings-ai-btn"
              onClick={() => onOpenApiKeys?.()}
            >
              <span className="settings-ai-btn-label">🔑 AI 설정 열기</span>
              <span className={`settings-ai-state${apiKeyReady ? ' is-ready' : ''}`}>
                {apiKeyReady ? 'AI 키 설정됨' : 'AI 키 미설정'}
              </span>
            </button>
          </section>

          <nav className="myinfo-menu settings-legal-menu" aria-label="약관 및 정보">
            <button
              type="button"
              className="myinfo-item"
              data-testid="settings-privacy-btn"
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
              data-testid="settings-terms-btn"
              onClick={() => {
                onClose()
                onOpenLegal?.('terms')
              }}
            >
              <span aria-hidden="true">📜</span> 이용약관
            </button>
          </nav>
        </div>
      </div>
    </div>
  )
}
