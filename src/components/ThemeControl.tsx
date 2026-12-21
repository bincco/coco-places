import { THEME_OPTIONS } from '../lib/theme'
import type { ThemeMode } from '../lib/theme'
import { MoonIcon, SunIcon, ThemeSystemIcon } from './Icons'

interface ThemeSegmentedProps {
  mode: ThemeMode
  onChange: (mode: ThemeMode) => void
  /** 같은 화면에 여러 개가 있을 수 있어 라디오 name 을 구분한다 */
  name?: string
  className?: string
}

function ThemeModeIcon({ mode, size = 14 }: { mode: ThemeMode; size?: number }) {
  if (mode === 'light') return <SunIcon size={size} />
  if (mode === 'dark') return <MoonIcon size={size} />
  return <ThemeSystemIcon size={size} />
}

/**
 * 화면 모드 3단 세그먼트 — 기기 설정 · 라이트 · 다크
 * 내 정보 시트(MyInfoSheet)에서 쓴다.
 */
export function ThemeSegmented({ mode, onChange, name = 'theme-mode', className }: ThemeSegmentedProps) {
  return (
    <div
      className={`theme-segmented${className ? ` ${className}` : ''}`}
      role="radiogroup"
      aria-label="화면 모드"
      data-theme-group={name}
    >
      {THEME_OPTIONS.map((opt) => {
        const active = mode === opt.value
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            data-theme-mode={opt.value}
            className={`theme-seg-btn${active ? ' active' : ''}`}
            onClick={() => onChange(opt.value)}
          >
            <span className="theme-seg-icon" aria-hidden="true">
              <ThemeModeIcon mode={opt.value} size={14} />
            </span>
            <span className="theme-seg-label">{opt.label}</span>
          </button>
        )
      })}
    </div>
  )
}

interface ThemeQuickToggleProps {
  resolved: 'light' | 'dark'
  onToggle: () => void
}

/** 헤더의 빠른 전환 아이콘 버튼 — 지금 보이는 테마의 반대(라이트 ↔ 다크)로 한 번에 바꾼다 */
export function ThemeQuickToggle({ resolved, onToggle }: ThemeQuickToggleProps) {
  const nextLabel = resolved === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'
  return (
    <button
      type="button"
      className="theme-quick-btn"
      onClick={onToggle}
      aria-label={nextLabel}
      title={nextLabel}
      data-testid="theme-quick-toggle"
    >
      <span aria-hidden="true" className="theme-quick-icon">
        {resolved === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      </span>
    </button>
  )
}
