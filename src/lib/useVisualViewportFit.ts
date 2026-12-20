import { useEffect } from 'react'
import type { RefObject } from 'react'

/**
 * 모바일(iOS Safari 등)에서 가상 키보드가 올라오면 window.visualViewport 의 높이가 줄어든다.
 * position: fixed 오버레이는 layout viewport 기준이라 그대로 두면 키보드 뒤로 가려져,
 * 로그인·비밀번호 입력칸에 포커스가 가면 바텀시트가 키보드에 가린다.
 *
 * 이 훅은 모달이 열려 있는 동안에만 window.visualViewport 의 resize/scroll 를 감지해
 * "지금 눈에 보이는 영역(키보드 위)"을 CSS 변수로 반영한다.
 *
 *   --modal-vv-height : 지금 보이는 영역의 높이(px)
 *   --modal-vv-top    : 지금 보이는 영역의 상단 위치(px, layout viewport 기준)
 *   html.modal-keyboard-open : 키보드로 보이는 영역이 줄어든 동안의 표시 클래스
 *
 * CSS 의 .modal-backdrop 은 이 값이 있으면 그 영역에 딱 맞춰지고(데스크톱·모달 닫힘 상태에서는
 * 값이 없어 기존처럼 화면 전체를 덮는다), .modal-sheet 는 키보드 위 영역 안에서만 스크롤된다.
 *
 * - 모달이 여러 겹으로 열려도 참조 카운트로 한 번만 붙고, 마지막 모달이 닫힐 때 변수·클래스를 지운다.
 * - 입력칸에 포커스가 가면 키보드가 다 올라온 뒤 scrollIntoView({ block: 'center' }) 로 입력칸이 보이게 한다.
 * - 일반 화면(모달 밖)과 데스크톱에는 아무 영향이 없다 (visualViewport.height == window.innerHeight).
 */

let activeCount = 0
let detachGlobal: (() => void) | null = null
let lastHeight = 0
let lastTop = 0
let lastKeyboardOpen = false

function writeCss() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.style.setProperty('--modal-vv-height', `${lastHeight}px`)
  root.style.setProperty('--modal-vv-top', `${lastTop}px`)
  root.classList.toggle('modal-keyboard-open', lastKeyboardOpen)
}

function clearCss() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  root.style.removeProperty('--modal-vv-height')
  root.style.removeProperty('--modal-vv-top')
  root.classList.remove('modal-keyboard-open')
}

function attachGlobalListeners(): () => void {
  const vv = window.visualViewport
  if (!vv) return () => {}

  let raf = 0
  const apply = () => {
    raf = 0
    lastHeight = Math.round(vv.height)
    lastTop = Math.round(vv.offsetTop)
    // 키보드가 올라와 보이는 영역이 줄어든 경우에만(주소창 높이 변화 정도인 수십 px 는 제외)
    lastKeyboardOpen = window.innerHeight - lastHeight > 80
    writeCss()
  }
  const schedule = () => {
    if (raf) return
    raf = window.requestAnimationFrame(apply)
  }

  apply()
  vv.addEventListener('resize', schedule)
  vv.addEventListener('scroll', schedule)
  window.addEventListener('orientationchange', schedule)

  return () => {
    if (raf) window.cancelAnimationFrame(raf)
    vv.removeEventListener('resize', schedule)
    vv.removeEventListener('scroll', schedule)
    window.removeEventListener('orientationchange', schedule)
  }
}

export function useVisualViewportFit(active: boolean, sheetRef?: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (!active) return
    if (typeof window === 'undefined') return

    activeCount += 1
    if (activeCount === 1) {
      detachGlobal = attachGlobalListeners()
    } else {
      // 이미 다른 모달이 붙어 있으면 최신 값으로 다시 적용
      writeCss()
    }

    const sheet = sheetRef?.current ?? null
    const timers = new Set<number>()
    const onFocusIn = (ev: FocusEvent) => {
      const target = ev.target
      if (!(target instanceof HTMLElement)) return
      if (!target.matches('input, textarea, select')) return
      // 키보드가 올라와 보이는 영역이 줄어드는 애니메이션이 끝난 뒤 입력칸을 시트 가운데로 가져온다
      const timer = window.setTimeout(() => {
        timers.delete(timer)
        const vv = window.visualViewport
        if (vv) {
          lastHeight = Math.round(vv.height)
          lastTop = Math.round(vv.offsetTop)
          lastKeyboardOpen = window.innerHeight - lastHeight > 80
          writeCss()
        }
        if (typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }
      }, 320)
      timers.add(timer)
    }
    sheet?.addEventListener('focusin', onFocusIn)

    return () => {
      sheet?.removeEventListener('focusin', onFocusIn)
      timers.forEach((timer) => window.clearTimeout(timer))
      timers.clear()
      activeCount = Math.max(0, activeCount - 1)
      if (activeCount === 0) {
        detachGlobal?.()
        detachGlobal = null
        clearCss()
      }
    }
  }, [active, sheetRef])
}
