import { useEffect, useRef, useState } from 'react'
import type { ApiKeys, Provider } from '../types'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CloseIcon, KeyIcon } from './Icons'

interface ApiKeyModalProps {
  open: boolean
  keys: ApiKeys
  onSave: (keys: ApiKeys) => void
  onClose: () => void
}

export function ApiKeyModal({ open, keys, onSave, onClose }: ApiKeyModalProps) {
  // iOS Safari 뒷페이지 스크롤 완전 잠금 — PlaceModal 위에 겹쳐 떠도 참조 카운트로 안전
  useBodyScrollLock(open)
  const [provider, setProvider] = useState<Provider>(keys.provider)
  const [gemini, setGemini] = useState(keys.gemini)
  const [openai, setOpenai] = useState(keys.openai)
  const [showGemini, setShowGemini] = useState(false)
  const [showOpenai, setShowOpenai] = useState(false)
  const sheetRef = useRef<HTMLDivElement | null>(null)

  // 헤더·그랩 핸들(또는 맨 위 본문)에서 아래로 쓸어내리면 닫기
  useSwipeToDismiss(sheetRef, open, onClose)
  // iOS 키보드가 올라와도 입력칸이 가려지지 않게 보이는 영역에 맞춘다
  useVisualViewportFit(open, sheetRef)

  useEffect(() => {
    if (open) {
      setProvider(keys.provider)
      setGemini(keys.gemini)
      setOpenai(keys.openai)
      setShowGemini(false)
      setShowOpenai(false)
    }
  }, [open, keys])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  const envGemini = Boolean(import.meta.env.VITE_GEMINI_API_KEY)
  const envOpenai = Boolean(import.meta.env.VITE_OPENAI_API_KEY)
  const envOg = Boolean(import.meta.env.VITE_OG_FUNCTION_URL)

  const handleSave = () => {
    onSave({ provider, gemini: gemini.trim(), openai: openai.trim() })
  }

  const handleClear = () => {
    setGemini('')
    setOpenai('')
  }

  return (
    <div className="modal-backdrop open" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal-sheet api-key-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-key-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="api-key-title">
            <KeyIcon size={18} />
            AI 설정
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-desc">
            사진에서 장소명·전화·주소·지역·카테고리·요약을 자동으로 채우려면 Vision AI 키가 필요해요.
            입력한 키는 <strong>이 브라우저의 localStorage에만</strong> 저장되며 서버로 보내지지 않습니다.
          </p>

          <fieldset className="field-group">
            <legend className="field-label">사용할 Vision AI</legend>
            <div className="segmented" role="radiogroup" aria-label="Vision AI 제공자 선택">
              <button
                type="button"
                role="radio"
                aria-checked={provider === 'gemini'}
                className={`seg-btn${provider === 'gemini' ? ' active' : ''}`}
                onClick={() => setProvider('gemini')}
              >
                Google Gemini <span className="seg-sub">gemini-3.5-flash-lite</span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={provider === 'openai'}
                className={`seg-btn${provider === 'openai' ? ' active' : ''}`}
                onClick={() => setProvider('openai')}
              >
                OpenAI <span className="seg-sub">gpt-4o-mini</span>
              </button>
            </div>
          </fieldset>

          <div className="field">
            <label className="field-label" htmlFor="gemini-key">
              Gemini API 키 {envGemini && <span className="env-badge">환경변수 VITE_GEMINI_API_KEY 감지됨</span>}
            </label>
            <div className="input-with-btn">
              <input
                id="gemini-key"
                type={showGemini ? 'text' : 'password'}
                value={gemini}
                onChange={(e) => setGemini(e.target.value)}
                placeholder="AIza... (비워 두면 환경변수 사용)"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowGemini((v) => !v)}>
                {showGemini ? '숨기기' : '보기'}
              </button>
            </div>
            <p className="field-hint">
              무료 키 발급:{' '}
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">
                aistudio.google.com/apikey
              </a>
            </p>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="openai-key">
              OpenAI API 키 {envOpenai && <span className="env-badge">환경변수 VITE_OPENAI_API_KEY 감지됨</span>}
            </label>
            <div className="input-with-btn">
              <input
                id="openai-key"
                type={showOpenai ? 'text' : 'password'}
                value={openai}
                onChange={(e) => setOpenai(e.target.value)}
                placeholder="sk-... (비워 두면 환경변수 사용)"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowOpenai((v) => !v)}>
                {showOpenai ? '숨기기' : '보기'}
              </button>
            </div>
          </div>

          <div className="info-banner subtle">
            <strong>링크 OG 추출 함수:</strong>{' '}
            {envOg
              ? 'VITE_OG_FUNCTION_URL 이 설정되어 있어 그 주소를 사용해요.'
              : '내장 /api/og 함수로 링크의 제목·설명·대표 이미지를 자동으로 채워요. (VITE_OG_FUNCTION_URL 을 넣으면 그 주소를 대신 사용)'}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear}>
            입력 비우기
          </button>
          <div className="modal-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              취소
            </button>
            <button type="button" className="btn btn-key" onClick={handleSave}>
              저장
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
