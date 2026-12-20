import { useCallback, useEffect, useState } from 'react'

/**
 * 화면 모드(테마) — 기기 설정 · 라이트 · 다크 3단 선택
 * - localStorage `coco_place_theme_v1` 에 'system' | 'light' | 'dark' 저장 (기본값 'system')
 * - 실제로 적용되는 값(라이트/다크)은 <html data-theme="light|dark"> 와 color-scheme 으로 내보낸다
 * - 'system' 일 때는 prefers-color-scheme 변경을 실시간으로 따라간다
 */
export type ThemeMode = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'coco_place_theme_v1'
const DARK_QUERY = '(prefers-color-scheme: dark)'

/** 브라우저 UI(주소창·상태바) 색 — 크림 라이트 / 코코넛 다크 */
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#FAF6F0',
  dark: '#16120F',
}

export interface ThemeOption {
  value: ThemeMode
  label: string
  icon: string
}

export const THEME_OPTIONS: ThemeOption[] = [
  { value: 'system', label: '기기 설정', icon: '🌓' },
  { value: 'light', label: '라이트', icon: '☀️' },
  { value: 'dark', label: '다크', icon: '🌙' },
]

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

export function loadThemeMode(): ThemeMode {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemeMode(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode)
  } catch {
    // 저장소를 쓸 수 없는 환경(사생활 모드 등)에서는 이번 화면에만 적용한다
  }
}

function systemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(DARK_QUERY).matches
}

export function resolveTheme(mode: ThemeMode): ResolvedTheme {
  if (mode === 'light' || mode === 'dark') return mode
  return systemPrefersDark() ? 'dark' : 'light'
}

/** <html data-theme> · color-scheme · theme-color 메타를 실제 테마로 맞춘다 */
export function applyTheme(mode: ThemeMode): ResolvedTheme {
  const resolved = resolveTheme(mode)
  const root = document.documentElement
  root.dataset.theme = resolved
  root.style.colorScheme = resolved
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved])
  return resolved
}

/** 테마 모드 상태 + 실제 테마 — 'system' 이면 OS 설정 변경을 실시간 반영 */
export function useThemeMode() {
  const [mode, setModeState] = useState<ThemeMode>(() => loadThemeMode())
  const [resolved, setResolved] = useState<ResolvedTheme>(() => resolveTheme(loadThemeMode()))

  useEffect(() => {
    saveThemeMode(mode)
    setResolved(applyTheme(mode))
    if (mode !== 'system' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(DARK_QUERY)
    const onChange = () => setResolved(applyTheme('system'))
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange)
      return () => mq.removeEventListener('change', onChange)
    }
    // 구형 Safari(iOS 13 이하) 호환
    mq.addListener(onChange)
    return () => mq.removeListener(onChange)
  }, [mode])

  const setMode = useCallback((next: ThemeMode) => {
    if (!isThemeMode(next)) return
    // 같은 모드여도 다시 눌렀을 때 값이 그대로면 저장소만 다시 맞춘다
    setModeState((prev) => (prev === next ? prev : next))
    saveThemeMode(next)
    applyTheme(next)
  }, [])

  return { mode, resolved, setMode }
}
