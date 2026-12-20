import { useCallback, useEffect, useState } from 'react'

function normalize(pathname: string): string {
  if (!pathname) return '/'
  const cleaned = pathname.replace(/\/+$/, '')
  return cleaned === '' ? '/' : cleaned
}

/**
 * 아주 가벼운 History API 라우터 훅.
 * '/' → 모아보기, '/map' → 포토맵
 */
export function usePathname(): { pathname: string; navigate: (to: string) => void } {
  const [pathname, setPathname] = useState<string>(() => normalize(window.location.pathname))

  useEffect(() => {
    const onPop = () => setPathname(normalize(window.location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const navigate = useCallback((to: string) => {
    const target = normalize(to)
    if (normalize(window.location.pathname) !== target) {
      window.history.pushState({}, '', target)
    }
    setPathname(target)
  }, [])

  return { pathname, navigate }
}
