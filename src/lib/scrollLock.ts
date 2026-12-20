import { useEffect } from 'react'

/**
 * iOS Safari 뒷페이지 스크롤 완전 잠금
 *
 * `document.body.style.overflow = 'hidden'` 만으로는 iOS Safari 에서 모달 헤더·배경을
 * 쓸어내릴 때 뒷페이지가 같이 스크롤(바운스)된다.
 * 그래서 모달이 하나라도 열려 있는 동안 body 를
 *   position: fixed; top: -${scrollY}px; left: 0; right: 0; width: 100%;
 * 로 고정해 두고, 모두 닫히면 원래 scrollY 로 되돌린다.
 *
 * 참조 카운트를 쓰기 때문에 상세 모달 → 수정 모달 전환, PlaceModal 위에 ApiKeyModal 이
 * 겹치는 경우처럼 모달이 이어서 열리고 닫혀도 스크롤 위치가 튀지 않는다.
 */

interface SavedBodyStyle {
  position: string
  top: string
  left: string
  right: string
  width: string
  overflow: string
}

/** 모달 안에서 스크롤이 허용되는 본문 영역 */
const SCROLLABLE_MODAL_SELECTOR = '.modal-body, .detail-body, .quick-review-body'
/** 이 이하의 미세한 움직임은 탭으로 취급해 touchmove 를 가로채지 않는다 */
const TOUCH_SLOP = 4

let lockCount = 0
let savedScrollY = 0
let savedStyle: SavedBodyStyle | null = null
let touchGuardAttached = false
let guardTouchId: number | null = null
let guardStartX = 0
let guardStartY = 0

function onGuardTouchStart(e: TouchEvent) {
  const t = e.touches[0]
  if (!t) return
  guardTouchId = t.identifier
  guardStartX = t.clientX
  guardStartY = t.clientY
}

function onGuardTouchMove(e: TouchEvent) {
  const target = e.target
  // 모달 본문(.modal-body · .detail-body · .quick-review-body)의 스크롤은 그대로 허용한다.
  // 본문이 맨 위(scrollTop <= 0)일 때 아래로 당기는 제스처는 useSwipeToDismiss 가 처리한다.
  if (target instanceof Element && target.closest(SCROLLABLE_MODAL_SELECTOR)) return

  let t: Touch | undefined
  if (guardTouchId !== null) {
    for (const touch of Array.from(e.touches)) {
      if (touch.identifier === guardTouchId) {
        t = touch
        break
      }
    }
  }
  if (!t) t = e.touches[0]
  if (!t) return

  const dx = t.clientX - guardStartX
  const dy = t.clientY - guardStartY
  // 5px 이내 미세 움직임은 탭(닫기 버튼·입력창 클릭 등)으로 취급해 건드리지 않는다
  if (Math.abs(dx) < TOUCH_SLOP && Math.abs(dy) < TOUCH_SLOP) return

  // 헤더·그랩 핸들·배경·푸터 위 touchmove 가 뒷페이지 스크롤·바운스를 일으키지 않게 막는다
  if (e.cancelable) e.preventDefault()
}

function attachTouchGuard() {
  if (touchGuardAttached) return
  touchGuardAttached = true
  guardTouchId = null
  document.addEventListener('touchstart', onGuardTouchStart, { passive: true })
  document.addEventListener('touchmove', onGuardTouchMove, { passive: false })
}

function detachTouchGuard() {
  if (!touchGuardAttached) return
  touchGuardAttached = false
  guardTouchId = null
  document.removeEventListener('touchstart', onGuardTouchStart)
  document.removeEventListener('touchmove', onGuardTouchMove)
}

function applyBodyLock() {
  const body = document.body
  // fixed 로 바꾸기 전에 현재 스크롤 위치를 기억해 둔다
  savedScrollY = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
  savedStyle = {
    position: body.style.position,
    top: body.style.top,
    left: body.style.left,
    right: body.style.right,
    width: body.style.width,
    overflow: body.style.overflow,
  }
  body.style.position = 'fixed'
  body.style.top = `-${savedScrollY}px`
  body.style.left = '0'
  body.style.right = '0'
  body.style.width = '100%'
  body.style.overflow = 'hidden'
  document.documentElement.classList.add('modal-scroll-locked')
  attachTouchGuard()
}

function releaseBodyLock() {
  const body = document.body
  if (savedStyle) {
    body.style.position = savedStyle.position
    body.style.top = savedStyle.top
    body.style.left = savedStyle.left
    body.style.right = savedStyle.right
    body.style.width = savedStyle.width
    body.style.overflow = savedStyle.overflow
  } else {
    body.style.position = ''
    body.style.top = ''
    body.style.left = ''
    body.style.right = ''
    body.style.width = ''
    body.style.overflow = ''
  }
  savedStyle = null
  document.documentElement.classList.remove('modal-scroll-locked')
  detachTouchGuard()
  // body 를 원래대로 돌린 뒤 모달을 열기 전 scrollY 그대로 복원
  window.scrollTo(0, savedScrollY)
}

/**
 * body 스크롤 잠금을 하나 더 요청한다. 반환된 함수를 부르면 해제되며,
 * 마지막 잠금이 해제될 때 원래 scrollY 로 복원된다. (한 번만 해제되도록 idempotent)
 */
export function lockBodyScroll(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {}
  lockCount += 1
  if (lockCount === 1) applyBodyLock()
  let released = false
  return () => {
    if (released) return
    released = true
    lockCount = Math.max(0, lockCount - 1)
    if (lockCount === 0) releaseBodyLock()
  }
}

/** 모달이 열려 있는 동안 body 를 position: fixed 로 잠그는 공통 훅 */
export function useBodyScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return
    return lockBodyScroll()
  }, [active])
}
