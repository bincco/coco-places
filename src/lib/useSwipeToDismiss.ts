import { useEffect, useRef } from 'react'

/**
 * 모달 시트를 아래로 쓸어내려 닫는 제스처 훅 (iOS 시트 느낌)
 *
 * - 헤더(.modal-header · .detail-header · .quick-review-header) 또는 그랩 핸들(.sheet-handle)을
 *   아래로 끌면 시트(.modal-sheet)가 손가락을 따라 translateY(dy) 로 내려온다.
 * - 본문(.modal-body · .detail-body · .quick-review-body)이 맨 위(scrollTop <= 0)일 때
 *   아래로 당겨도 시트가 내려온다. 입력 요소(input/textarea/select)나 이미 스크롤된 본문의
 *   스크롤은 방해하지 않는다.
 * - options.headerOnly 를 true 로 넘기면 본문 당김은 무시하고 그랩 핸들·헤더로만 닫힌다
 *   (내용이 짧은 창에서 본문을 스와이프해도 시트가 내려가지 않게 고정할 때 쓴다).
 * - 손을 뗐을 때 dy >= 85px 이거나 아래 방향 속도 vy > 0.45px/ms 면 슬라이드 아웃 후 onClose(),
 *   그보다 작으면 transition: transform 0.22s ease 로 제자리(0px) 복귀한다.
 * - 5px 이내 움직임은 탭으로 취급해 버튼·입력창 클릭을 그대로 둔다.
 */

/** 이 거리(px) 이상 아래로 내렸다 놓으면 닫는다 */
export const SWIPE_CLOSE_DISTANCE = 85
/** 이 속도(px/ms, 아래 방향 +)보다 빠르게 튕기면 거리가 짧아도 닫는다 */
export const SWIPE_CLOSE_VELOCITY = 0.45

const TAP_SLOP = 5
/** 제자리 복귀 transition 시간(ms) — styles.css 의 .is-snapping 0.22s 와 맞춤 */
const SNAP_BACK_MS = 220
/** 아래로 슬라이드 아웃 후 onClose() 까지 기다리는 시간(ms) — styles.css .is-dismissing 200ms 보다 조금 길게 */
const DISMISS_MS = 220
/** 속도 계산에 쓰는 최근 구간(ms) */
const VELOCITY_WINDOW_MS = 120
/** 손가락이 이 시간(ms) 넘게 멈춰 있었다면 튕김 속도는 0으로 본다 */
const VELOCITY_PAUSE_MS = 100

const BODY_SELECTOR = '.modal-body, .detail-body, .quick-review-body'
const HEADER_SELECTOR = '.modal-header, .detail-header, .quick-review-header, .sheet-handle'
const NO_DRAG_SELECTOR = 'input, textarea, select, option, [contenteditable="true"], [contenteditable=""]'

interface SheetRef {
  readonly current: HTMLElement | null
}

export interface SwipeToDismissOptions {
  /** true 면 그랩 핸들·헤더로만 아래로 쓸어 닫기 — 본문(.modal-body) 당김은 무시한다 */
  headerOnly?: boolean
}

type Mode = 'idle' | 'pending' | 'dragging' | 'ignored'

export function useSwipeToDismiss(
  sheetRef: SheetRef,
  active: boolean,
  onClose: () => void,
  options?: SwipeToDismissOptions,
): void {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const headerOnly = Boolean(options?.headerOnly)

  useEffect(() => {
    if (!active) return
    const sheet = sheetRef.current
    if (!sheet) return
    const scrollEl = sheet.querySelector<HTMLElement>(BODY_SELECTOR)

    let mode: Mode = 'idle'
    let fromBody = false
    let startX = 0
    let startY = 0
    let lastMoveTime = 0
    let samples: Array<{ y: number; t: number }> = []
    let snapTimer: number | null = null
    let dismissTimer: number | null = null

    const clearSnapTimer = () => {
      if (snapTimer !== null) {
        window.clearTimeout(snapTimer)
        snapTimer = null
      }
    }

    const computeVelocity = (endY: number, now: number): number => {
      // 손을 떼기 직전에 잠깐 멈췄다면 관성(튕김)으로 보지 않는다
      if (now - lastMoveTime > VELOCITY_PAUSE_MS) return 0
      const cutoff = now - VELOCITY_WINDOW_MS
      let first = samples[0]
      for (const s of samples) {
        if (s.t >= cutoff) {
          first = s
          break
        }
      }
      if (!first) return 0
      const dt = now - first.t
      if (dt <= 0) return 0
      return (endY - first.y) / dt
    }

    const onTouchStart = (e: TouchEvent) => {
      if (dismissTimer !== null) return // 닫히는 중에는 새 제스처를 무시
      if (e.touches.length !== 1) {
        mode = 'idle'
        return
      }
      const target = e.target
      if (!(target instanceof Element)) {
        mode = 'idle'
        return
      }
      // 입력 요소 위 터치는 커서 이동·선택·키보드 조작을 방해하지 않는다
      if (target.closest(NO_DRAG_SELECTOR)) {
        mode = 'idle'
        return
      }
      const inBody = target.closest(BODY_SELECTOR) !== null
      const inHeader = target.closest(HEADER_SELECTOR) !== null
      if (!inBody && !inHeader) {
        mode = 'idle'
        return
      }
      if (inBody) {
        // headerOnly 면 본문에서는 시트를 끌지 않는다(내용이 짧은 창에서 스와이프해도 시트가 내려가지 않게)
        if (headerOnly || !scrollEl || scrollEl.scrollTop > 0) {
          mode = 'idle'
          return
        }
      }

      // 혹시 제자리 복귀 애니메이션 중이면 끊고 손가락을 바로 따라오게 한다
      if (snapTimer !== null) {
        clearSnapTimer()
        sheet.classList.remove('is-snapping')
      }

      const t = e.touches[0]
      fromBody = inBody
      startX = t.clientX
      startY = t.clientY
      lastMoveTime = performance.now()
      samples = [{ y: startY, t: lastMoveTime }]
      mode = 'pending'
    }

    const onTouchMove = (e: TouchEvent) => {
      if (mode === 'idle' || mode === 'ignored') return
      const touch = e.touches[0]
      if (!touch) return
      const now = performance.now()
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (mode === 'pending') {
        // 5px 이내 미세 움직임은 탭 후보 → 아직 아무것도 하지 않는다
        if (Math.abs(dx) < TAP_SLOP && Math.abs(dy) < TAP_SLOP) return
        // 위로(스크롤) 또는 가로 방향이면 시트 드래그가 아니라 일반 동작으로 양보
        if (dy <= 0 || Math.abs(dy) < Math.abs(dx)) {
          mode = 'ignored'
          return
        }
        if (fromBody && (!scrollEl || scrollEl.scrollTop > 0)) {
          mode = 'ignored'
          return
        }
        mode = 'dragging'
        // 열릴 때의 modal-rise 애니메이션이 인라인 transform 을 덮어쓰지 않게 이 시트에서는 끈다.
        // (클래스로 animation: none 을 걸었다가 떼면 애니메이션이 처음부터 다시 시작하므로 인라인으로 고정)
        sheet.style.animation = 'none'
        sheet.classList.add('is-dragging')
      }

      if (mode === 'dragging') {
        if (e.cancelable) e.preventDefault()
        sheet.style.transform = `translateY(${Math.max(0, dy)}px)`
        lastMoveTime = now
        samples.push({ y: touch.clientY, t: now })
        if (samples.length > 8) samples.shift()
      }
    }

    const finish = (e: TouchEvent, cancelled: boolean) => {
      if (mode !== 'dragging') {
        mode = 'idle'
        return
      }
      const touch = e.changedTouches[0]
      const now = performance.now()
      const endY = touch ? touch.clientY : startY
      const dy = Math.max(0, endY - startY)
      const vy = cancelled ? 0 : computeVelocity(endY, now)
      mode = 'idle'
      sheet.classList.remove('is-dragging')

      const shouldClose = !cancelled && (dy >= SWIPE_CLOSE_DISTANCE || (dy > TAP_SLOP && vy > SWIPE_CLOSE_VELOCITY))
      if (shouldClose) {
        // 아래로 슬라이드 아웃된 뒤 닫는다
        sheet.classList.add('is-dismissing')
        void sheet.offsetHeight // transition 이 적용된 상태를 먼저 반영
        const outDistance = Math.max(dy + 80, (window.innerHeight || 800) * 0.5)
        sheet.style.transform = `translateY(${outDistance}px)`
        dismissTimer = window.setTimeout(() => {
          dismissTimer = null
          onCloseRef.current()
        }, DISMISS_MS)
      } else {
        // 기준 미만: transition: transform 0.22s ease 로 제자리(0px) 복귀
        sheet.classList.add('is-snapping')
        void sheet.offsetHeight
        sheet.style.transform = 'translateY(0px)'
        snapTimer = window.setTimeout(() => {
          snapTimer = null
          sheet.classList.remove('is-snapping')
          sheet.style.transform = ''
        }, SNAP_BACK_MS + 40)
      }
    }

    const onTouchEnd = (e: TouchEvent) => finish(e, false)
    const onTouchCancel = (e: TouchEvent) => finish(e, true)

    sheet.addEventListener('touchstart', onTouchStart, { passive: true })
    sheet.addEventListener('touchmove', onTouchMove, { passive: false })
    sheet.addEventListener('touchend', onTouchEnd, { passive: true })
    sheet.addEventListener('touchcancel', onTouchCancel, { passive: true })

    return () => {
      sheet.removeEventListener('touchstart', onTouchStart)
      sheet.removeEventListener('touchmove', onTouchMove)
      sheet.removeEventListener('touchend', onTouchEnd)
      sheet.removeEventListener('touchcancel', onTouchCancel)
      if (snapTimer !== null) window.clearTimeout(snapTimer)
      if (dismissTimer !== null) window.clearTimeout(dismissTimer)
      snapTimer = null
      dismissTimer = null
      sheet.classList.remove('is-dragging', 'is-snapping', 'is-dismissing')
      sheet.style.transform = ''
    }
  }, [active, sheetRef, headerOnly])
}
