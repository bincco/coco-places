import { useEffect, useRef, useState } from 'react'

interface TopBarProps {
  pathname: string
  navigate: (to: string) => void
  onAdd: () => void
  onReset: () => void
  onOpenApiKeys: () => void
  apiKeyReady: boolean
  count: number
}

export function TopBar({ pathname, navigate, onAdd, onReset, onOpenApiKeys, apiKeyReady, count }: TopBarProps) {
  const [confirming, setConfirming] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    if (!confirming) return
    timerRef.current = window.setTimeout(() => setConfirming(false), 6000)
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [confirming])

  useEffect(() => {
    setConfirming(false)
  }, [pathname])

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
          {confirming ? (
            <span className="inline-confirm" role="group" aria-label="샘플 복원 확인">
              <span className="inline-confirm-text">샘플로 되돌릴까요?</span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  setConfirming(false)
                  onReset()
                }}
              >
                복원
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>
                취소
              </button>
            </span>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirming(true)}>
              샘플 복원
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm api-key-btn"
            onClick={onOpenApiKeys}
            title="사진 자동 채우기용 AI 설정"
          >
            <span className={`key-dot${apiKeyReady ? ' on' : ''}`} aria-hidden="true" />
            AI 설정
          </button>
          <button type="button" className="btn btn-key btn-sm" onClick={onAdd}>
            + 장소 담기
          </button>
        </div>
      </div>
    </header>
  )
}
