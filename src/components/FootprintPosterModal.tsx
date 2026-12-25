import { useEffect, useMemo, useRef, useState } from 'react'
import type { Place } from '../types'
import {
  POSTER_HEIGHT,
  POSTER_WIDTH,
  buildFootprintStats,
  canvasToPngBlob,
  renderFootprintPoster,
} from '../lib/footprint'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { CloseIcon, DownloadIcon, PosterIcon, ShareIcon } from './Icons'

interface FootprintPosterModalProps {
  open: boolean
  /** 내 장소 전체 — 다녀온 곳(VISIT) 기록으로 포스터를 만든다 */
  places: Place[]
  onClose: () => void
  onNotify?: (message: string) => void
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/**
 * 📸 VISIT 도장 `발자국 포스터` 모달 — 1080×1350 크림·코랄 폴라로이드 요약 포스터를 미리 보고
 * PNG 파일로 저장하거나 공유 시트로 보낸다. 외부 사진이 막혀도 폴백 그래픽으로 항상 만들어진다.
 */
export function FootprintPosterModal({ open, places, onClose, onNotify }: FootprintPosterModalProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [rendering, setRendering] = useState(false)
  const [rendered, setRendered] = useState(false)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  const previewStats = useMemo(() => buildFootprintStats(places), [places])
  const hasVisited = previewStats.totalPlaces > 0
  const filename = `coco-places-footprint-${previewStats.year}.png`
  const shareSupported = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

  useBodyScrollLock(open)
  useSwipeToDismiss(sheetRef, open, onClose)
  useVisualViewportFit(open, sheetRef)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // 모달을 열면(또는 다녀온 곳이 바뀌면) 포스터를 새로 그려 미리보기 캔버스에 옮긴다
  useEffect(() => {
    if (!open) {
      setRendered(false)
      setFailed(false)
      return
    }
    let alive = true
    setRendering(true)
    setRendered(false)
    setFailed(false)
    void renderFootprintPoster(places)
      .then(({ canvas }) => {
        if (!alive) return
        const target = canvasRef.current
        if (!target) return
        target.width = POSTER_WIDTH
        target.height = POSTER_HEIGHT
        const ctx = target.getContext('2d')
        if (!ctx) throw new Error('canvas context unavailable')
        ctx.clearRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT)
        ctx.drawImage(canvas, 0, 0)
        setRendered(true)
      })
      .catch((err) => {
        console.warn('[코코플레이스] 발자국 포스터를 그리지 못했어요:', err)
        if (alive) setFailed(true)
      })
      .finally(() => {
        if (alive) setRendering(false)
      })
    return () => {
      alive = false
    }
  }, [open, places])

  if (!open) return null

  const handleSave = async () => {
    const canvas = canvasRef.current
    if (!canvas || !rendered || saving) return
    setSaving(true)
    try {
      const blob = await canvasToPngBlob(canvas)
      if (!blob) {
        onNotify?.('포스터 이미지를 저장하지 못했어요 — 다시 시도해 주세요')
        return
      }
      triggerDownload(blob, filename)
      onNotify?.('발자국 포스터 PNG를 저장했어요')
    } finally {
      setSaving(false)
    }
  }

  const handleShare = async () => {
    const canvas = canvasRef.current
    if (!canvas || !rendered || saving) return
    setSaving(true)
    try {
      const blob = await canvasToPngBlob(canvas)
      if (!blob) {
        onNotify?.('포스터 이미지를 공유하지 못했어요 — 다시 시도해 주세요')
        return
      }
      const file = new File([blob], filename, { type: 'image/png' })
      const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean }
      if (typeof nav.canShare === 'function' && !nav.canShare({ files: [file] })) {
        triggerDownload(blob, filename)
        onNotify?.('이 기기에서는 공유 대신 PNG 파일로 저장했어요')
        return
      }
      try {
        await nav.share({ files: [file], title: '나의 발자국 포스터', text: '코코플레이스와 함께 남긴 방문 기록' })
        onNotify?.('발자국 포스터를 공유했어요')
      } catch (err) {
        const name = err && typeof err === 'object' ? (err as { name?: string }).name : ''
        if (name === 'AbortError') return
        triggerDownload(blob, filename)
        onNotify?.('공유하지 못해 PNG 파일로 저장했어요')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className="modal-sheet footprint-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="footprint-title"
        data-testid="footprint-modal"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="footprint-title">
            <PosterIcon size={18} /> 방문 발자국 포스터
          </h2>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="발자국 포스터 닫기"
            data-testid="footprint-close"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body footprint-body">
          {!hasVisited ? (
            <div className="recommend-placeholder footprint-empty" data-testid="footprint-empty">
              <span className="recommend-placeholder-icon" aria-hidden="true">
                <PosterIcon size={28} />
              </span>
              <p>
                아직 다녀온 곳이 없어요.
                <br />
                모아보기에서 `VISIT` 도장을 찍으면 방문 발자국 포스터를 만들 수 있어요.
              </p>
            </div>
          ) : (
            <>
              <div className="footprint-preview" data-testid="footprint-preview">
                <canvas
                  ref={canvasRef}
                  className="footprint-canvas"
                  data-testid="footprint-canvas"
                  width={POSTER_WIDTH}
                  height={POSTER_HEIGHT}
                  role="img"
                  aria-label={`${previewStats.year} 나의 발자국 포스터 — 방문 장소 ${previewStats.totalPlaces}곳, 총 방문 ${previewStats.totalVisits}회`}
                />
                {rendering && (
                  <div className="footprint-loading" role="status" data-testid="footprint-loading">
                    <span className="app-loading-dot" aria-hidden="true" />
                    포스터를 만드는 중…
                  </div>
                )}
                {failed && !rendering && (
                  <div className="footprint-loading footprint-loading--error" role="alert" data-testid="footprint-error">
                    포스터를 그리지 못했어요. 닫고 다시 열어 주세요.
                  </div>
                )}
              </div>
              <p className="footprint-hint">
                1080×1350 PNG · 다녀온 곳 {previewStats.totalPlaces}곳 · 총 방문 {previewStats.totalVisits}회 · 커버 거리{' '}
                {(previewStats.coverMeters / 1000).toFixed(1)}km
                <br />
                사진이 불러와지지 않으면 크림·코랄 카드로 대신 그려요.
              </p>
            </>
          )}
        </div>

        {hasVisited && (
          <div className="modal-footer footprint-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose} data-testid="footprint-footer-close">
              닫기
            </button>
            <div className="footprint-footer-actions">
              {shareSupported && (
                <button
                  type="button"
                  className="btn btn-ghost footprint-share-btn"
                  onClick={() => void handleShare()}
                  disabled={!rendered || rendering || saving}
                  data-testid="footprint-share"
                >
                  <ShareIcon size={15} /> 공유
                </button>
              )}
              <button
                type="button"
                className="btn btn-key footprint-save-btn"
                onClick={() => void handleSave()}
                disabled={!rendered || rendering || saving}
                data-testid="footprint-save"
              >
                <DownloadIcon size={15} /> {saving ? '저장 중…' : 'PNG 저장'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
