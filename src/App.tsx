import { useCallback, useEffect, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { TopBar } from './components/TopBar'
import { BoardPage } from './components/BoardPage'
import type { StatusFilter } from './components/BoardPage'
import { BottomTabBar } from './components/BottomTabBar'
import { MyInfoSheet } from './components/MyInfoSheet'
import { MapPage } from './components/MapPage'
import { PlaceModal } from './components/PlaceModal'
import type { PlaceFormData } from './components/PlaceModal'
import { PlaceDetailModal } from './components/PlaceDetailModal'
import { QuickReviewModal } from './components/QuickReviewModal'
import { ApiKeyModal } from './components/ApiKeyModal'
import { LoginModal } from './components/LoginModal'
import { LegalModal } from './components/LegalModal'
import type { LegalTab } from './components/LegalModal'
import { ChangePasswordModal } from './components/ChangePasswordModal'
import type { PasswordModalMode } from './components/ChangePasswordModal'
import { DeleteAccountModal } from './components/DeleteAccountModal'
import { usePathname } from './hooks/usePathname'
import { loadApiKeys, loadPlaces, newPlaceId, saveApiKeys, savePlaces } from './lib/storage'
import { useThemeMode } from './lib/theme'
import { hasAnyApiKey } from './lib/vision'
import { groupPlacesByStatus } from './lib/placeOrder'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import {
  deleteAccountWithServer,
  deleteRemotePlaces,
  diffPlaces,
  requestPasswordReset,
  signInWithEmailPassword,
  signOut,
  signUpWithEmailPassword,
  syncPlacesOnLogin,
  updatePassword,
  upsertRemotePlaces,
} from './lib/placeSync'
import type { SyncStatus } from './lib/placeSync'
import type { ApiKeys, Place } from './types'

interface ModalState {
  open: boolean
  place: Place | null
}

interface ToastState {
  message: string
  /** 토스트 안에서 누를 수 있는 액션 버튼 라벨 (예: `✏️ 한줄평`) */
  actionLabel?: string
  onAction?: () => void
}

interface ShowToastOptions {
  /** 토스트가 떠 있는 시간(ms). 기본 3000, `✏️ 한줄평` 토스트는 4500 */
  duration?: number
  actionLabel?: string
  onAction?: () => void
}

/**
 * Supabase 가 로그인·비밀번호 재설정 링크 처리를 실패하면 오류를 URL 해시(#…) 또는
 * 쿼리스트링(?…)에 담아 돌려보낸다. 둘 다에서 error · error_code · error_description 을
 * 읽어 안내 문구로 바꾸고, 주소창에서 오류 파라미터를 지운다(나머지 값은 유지).
 */
function takeAuthErrorFromUrl(): { message: string } | null {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const searchParams = new URLSearchParams(window.location.search)
  const read = (key: string) => searchParams.get(key) ?? hashParams.get(key)
  const error = read('error')
  const errorCode = read('error_code')
  const description = read('error_description')
  if (!error && !errorCode && !description) return null

  for (const key of ['error', 'error_code', 'error_description']) {
    searchParams.delete(key)
    hashParams.delete(key)
  }
  const search = searchParams.toString()
  const hash = hashParams.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + (hash ? `#${hash}` : ''),
  )

  const lower = `${error ?? ''} ${errorCode ?? ''} ${description ?? ''}`.toLowerCase()
  if (lower.includes('otp_expired') || lower.includes('expired') || lower.includes('invalid')) {
    return { message: '비밀번호 재설정 링크가 만료됐거나 이미 사용한 링크예요. 비밀번호 찾기를 다시 요청해 주세요.' }
  }
  if (lower.includes('access_denied')) {
    return { message: '로그인 링크에 접근할 수 없어요. 링크를 다시 요청해 주세요.' }
  }
  return { message: `로그인에 실패했어요: ${description || error || errorCode}` }
}

/** URL 에 비밀번호 찾기(recovery) 콜백(#access_token=…&type=recovery)이 담겨 있는지 */
function urlHasRecoveryToken(): boolean {
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))
  const searchParams = new URLSearchParams(window.location.search)
  const type = searchParams.get('type') ?? hashParams.get('type')
  const token = searchParams.get('access_token') ?? hashParams.get('access_token')
  return type === 'recovery' && Boolean(token)
}

/**
 * 아이폰 공유 단축어 딥링크(?add_url=<인코딩된 URL> 또는 ?url=<URL>)를 읽어 옵니다.
 * 읽은 뒤에는 add_url·url 파라미터만 주소창에서 지우고(새로고침 시 중복 실행 방지)
 * 나머지 쿼리·해시는 그대로 둡니다.
 */
function takeAddUrlFromLocation(): string | null {
  const params = new URLSearchParams(window.location.search)
  const rawAddUrl = (params.get('add_url') ?? '').trim()
  const rawUrl = (params.get('url') ?? '').trim()
  let value = ''
  if (rawAddUrl) value = rawAddUrl
  else if (/^https?:\/\//i.test(rawUrl)) value = rawUrl
  if (!value) return null
  params.delete('add_url')
  params.delete('url')
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  return value
}

export default function App() {
  const { pathname, navigate } = usePathname()
  // 화면 모드(기기 설정 · 라이트 · 다크) — localStorage 에 저장하고 <html data-theme> 로 적용
  const { mode: themeMode, resolved: resolvedTheme, setMode: setThemeMode } = useThemeMode()
  // 불러온 순서가 예전 데이터라도 항상 가볼 곳 위 / 다녀온 곳 아래로 정렬해 시작
  const [places, setPlaces] = useState<Place[]>(() => groupPlacesByStatus(loadPlaces()))
  // 방문 상태 필터 — 모바일 하단 탭바의 「가볼 곳」과 모아보기 상단 탭이 같은 값을 본다
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  // 모바일 하단 탭바의 「내 정보」 시트
  const [myInfoOpen, setMyInfoOpen] = useState(false)
  const [keys, setKeys] = useState<ApiKeys>(() => loadApiKeys())
  const [modal, setModal] = useState<ModalState>({ open: false, place: null })
  // 아이폰 공유 단축어(?add_url=)로 넘어온 링크 — 장소 담기 모달이 열리면 입력칸에 넣고 자동 채우기를 실행한다
  const [pendingSmartQuery, setPendingSmartQuery] = useState<string | null>(null)
  // 상세 보기 모달(읽기 전용)에 보여 줄 장소 id — places 가 바뀌면(✓ 토글 등) 항상 최신 상태로 다시 그린다
  const [detailId, setDetailId] = useState<string | null>(null)
  const detailPlace = detailId ? places.find((p) => p.id === detailId) ?? null : null
  const [apiKeyOpen, setApiKeyOpen] = useState(false)
  // 로그인 모달(이메일·비밀번호 로그인 / 새 계정 만들기 / 비밀번호 찾기)
  const [loginOpen, setLoginOpen] = useState(false)
  // 개인정보처리방침 · 이용약관 모달 — null 이면 닫힘, 값이 탭('privacy' | 'terms')
  const [legalTab, setLegalTab] = useState<LegalTab | null>(null)
  // 비밀번호 변경(계정 메뉴) · 새 비밀번호 설정(비밀번호 찾기 메일 링크로 돌아왔을 때)
  const [passwordModal, setPasswordModal] = useState<{ open: boolean; mode: PasswordModalMode }>({
    open: false,
    mode: 'change',
  })
  // 회원 탈퇴 확인 모달
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false)
  // ✓ 체크 토스트의 `✏️ 한줄평` 버튼으로 여는 한줄평 입력 팝업 — places 가 바뀌면 항상 최신 장소로 다시 그린다
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null)
  const quickReviewPlace = quickReviewId ? places.find((p) => p.id === quickReviewId) ?? null : null
  // 모아보기 꾹 누르기 편집 모드 · 포토맵 미리보기 카드 열림 여부 — 플로팅 + 버튼을 숨길지 결정
  const [boardEditing, setBoardEditing] = useState(false)
  const [mapPreviewOpen, setMapPreviewOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<number | null>(null)

  // 클라우드 동기화(Supabase + 이메일·비밀번호 로그인) 상태 — 환경변수가 없으면 아무것도 하지 않는다
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  const placesRef = useRef(places)
  placesRef.current = places
  /** 마지막으로 클라우드와 맞춘 목록 — 현재 places 와 비교해 바뀐 것만 upsert/delete 한다 */
  const lastSyncedRef = useRef<Place[] | null>(null)
  /** 초기 동기화(병합)를 마친 사용자 id */
  const syncedUserIdRef = useRef<string | null>(null)
  /** 초기 동기화가 진행 중인 사용자 id (StrictMode 중복 호출 방지) */
  const syncInFlightRef = useRef<string | null>(null)
  /** 대기 중인 동기화 작업 수 — '동기화 중' 표시를 유지할지 판단 */
  const pendingSyncRef = useRef(0)
  /** 원격 요청은 순서대로 하나씩 실행한다(빠른 연속 변경이 뒤바뀌지 않게) */
  const syncQueueRef = useRef<Promise<void>>(Promise.resolve())

  // places 변경 시 localStorage 저장
  useEffect(() => {
    savePlaces(places)
  }, [places])

  useEffect(() => {
    return () => {
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    }
  }, [])

  const dismissToast = useCallback(() => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current)
      toastTimer.current = null
    }
    setToast(null)
  }, [])

  const showToast = useCallback((message: string, options?: ShowToastOptions) => {
    setToast({ message, actionLabel: options?.actionLabel, onAction: options?.onAction })
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => {
      setToast(null)
      toastTimer.current = null
    }, options?.duration ?? 3000)
  }, [])

  // 📲 공유 단축어(?add_url=...) 딥링크 — 앱에 들어오면 한 번 읽고 주소창에서 파라미터를 지운 뒤 장소 담기 모달을 연다
  useEffect(() => {
    const incoming = takeAddUrlFromLocation()
    if (!incoming) return
    setDetailId(null)
    setQuickReviewId(null)
    setPendingSmartQuery(incoming)
    setModal({ open: true, place: null })
    if (pathname !== '/') navigate('/')
    showToast('📲 공유한 링크로 장소를 채우고 있어요')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 원격 CRUD 작업을 큐에 넣어 순서대로 실행한다. 실패해도 앱은 그대로 동작(콘솔 경고 + 토스트) */
  const enqueueSync = useCallback(
    (task: () => Promise<void>) => {
      if (!isSupabaseConfigured) return
      pendingSyncRef.current += 1
      setSyncStatus('syncing')
      syncQueueRef.current = syncQueueRef.current.then(async () => {
        try {
          await task()
          if (pendingSyncRef.current <= 1) setSyncStatus('synced')
        } catch (err) {
          console.warn('[코코플레이스] 클라우드 동기화 실패:', err)
          setSyncStatus('error')
          showToast('클라우드 동기화에 실패했어요 — 이 기기에는 저장돼요')
        } finally {
          pendingSyncRef.current -= 1
        }
      })
    },
    [showToast],
  )

  /** 로그인 직후(또는 다시 동기화) 원격 목록을 불러와 로컬과 병합하고 결과를 상태·localStorage 에 반영 */
  const runLoginSync = useCallback(
    async (userId: string) => {
      if (syncInFlightRef.current === userId) return
      syncInFlightRef.current = userId
      setSyncStatus('syncing')
      try {
        const result = await syncPlacesOnLogin(userId, placesRef.current)
        setPlaces(result.places)
        lastSyncedRef.current = result.places
        syncedUserIdRef.current = userId
        setSyncStatus('synced')
        if (result.remoteCount === 0 && result.uploadedCount > 0) {
          showToast(`클라우드에 장소 ${result.uploadedCount}곳을 처음 저장했어요`)
        } else if (result.uploadedCount > 0) {
          showToast(`클라우드와 동기화했어요 — 장소 ${result.uploadedCount}곳을 합쳤어요`)
        } else if (result.remoteCount > 0) {
          showToast(`클라우드에서 장소 ${result.remoteCount}곳을 불러왔어요`)
        } else {
          showToast('클라우드에 연결됐어요')
        }
      } catch (err) {
        console.warn('[코코플레이스] 클라우드 연결 동기화 실패:', err)
        setSyncStatus('error')
        showToast('클라우드 연결에 실패했어요 — 이 기기 저장소로 계속 쓸 수 있어요')
      } finally {
        syncInFlightRef.current = null
      }
    },
    [showToast],
  )

  // Supabase 가 설정돼 있을 때만 세션을 읽고 로그인/로그아웃 변화를 구독한다
  useEffect(() => {
    if (!supabase) return
    let active = true

    // 로그인·재설정 링크가 만료됐거나 잘못되면 Supabase 가 URL 해시 또는 쿼리스트링에 오류를 담아 돌려보낸다
    const authError = takeAuthErrorFromUrl()
    if (authError) showToast(authError.message, { duration: 5000 })

    // 비밀번호 찾기 링크의 PASSWORD_RECOVERY 이벤트를 놓쳤을 때를 대비해 URL 에 남아 있던 recovery 표시를 기억한다
    // (supabase-js 가 URL 해시를 곧 지우므로 구독 등록 전에 미리 읽어 둔다)
    const recoveryFromUrl = urlHasRecoveryToken()

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setAuthUser(data.session?.user ?? null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setAuthUser(null)
        return
      }
      if (session?.user) setAuthUser(session.user)
      if (session?.user && (event === 'PASSWORD_RECOVERY' || (event === 'INITIAL_SESSION' && recoveryFromUrl))) {
        // supabase-js 가 URL 해시를 비우며 남기는 빈 '#' 조각도 주소창에서 지운다
        // (URL 이 '#' 로 끝나면 location.hash 는 '' 로 읽히므로 href 로 판단한다)
        if (window.location.hash === '' && window.location.href.endsWith('#')) {
          window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
        }
        // 비밀번호 찾기 메일의 링크를 누르고 돌아온 경우 — 새 비밀번호 설정 모달을 자동으로 연다
        setPasswordModal({ open: true, mode: 'recovery' })
      }
    })

    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [showToast])

  // 로그인한 사용자가 정해지면(앱 시작 시 기존 세션 포함) 한 번 초기 동기화·병합하고, 열려 있던 로그인 모달을 닫는다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser) {
      syncedUserIdRef.current = null
      lastSyncedRef.current = null
      return
    }
    setLoginOpen(false)
    setMyInfoOpen(false)
    if (syncedUserIdRef.current === authUser.id) return
    void runLoginSync(authUser.id)
  }, [authUser, runLoginSync])

  // 로컬 상태가 바뀌면(추가·수정·삭제·방문 체크·한줄평·순서 변경) 바뀐 것만 원격에 반영한다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser) return
    if (syncedUserIdRef.current !== authUser.id) return
    const prev = lastSyncedRef.current
    if (prev === null) {
      lastSyncedRef.current = places
      return
    }
    const diff = diffPlaces(prev, places)
    if (diff.upserts.length === 0 && diff.deletes.length === 0) return
    const userId = authUser.id
    const snapshot = places
    enqueueSync(async () => {
      await deleteRemotePlaces(userId, diff.deletes)
      await upsertRemotePlaces(userId, diff.upserts)
      lastSyncedRef.current = snapshot
    })
  }, [places, authUser, enqueueSync])

  const handleLogout = useCallback(async () => {
    const { error } = await signOut()
    if (error) {
      showToast('로그아웃에 실패했어요')
      return
    }
    syncedUserIdRef.current = null
    lastSyncedRef.current = null
    setAuthUser(null)
    setSyncStatus('idle')
    showToast('로그아웃했어요 — 이 기기의 장소는 그대로 남아 있어요')
  }, [showToast])

  const handleSyncNow = useCallback(() => {
    if (!authUser) return
    const userId = authUser.id
    const prev = lastSyncedRef.current
    const diff = prev !== null ? diffPlaces(prev, placesRef.current) : null
    // 아직 못 올린 로컬 변경이 있으면 먼저 올린 뒤 다시 불러와 병합한다
    if (diff && (diff.upserts.length > 0 || diff.deletes.length > 0)) {
      const snapshot = placesRef.current
      enqueueSync(async () => {
        await deleteRemotePlaces(userId, diff.deletes)
        await upsertRemotePlaces(userId, diff.upserts)
        lastSyncedRef.current = snapshot
      })
    }
    enqueueSync(async () => {
      await runLoginSync(userId)
    })
  }, [authUser, enqueueSync, runLoginSync])

  // 비밀번호 변경(계정 메뉴) · 새 비밀번호 설정(비밀번호 찾기 메일 링크)에 성공했을 때
  const handlePasswordSuccess = useCallback(
    (mode: PasswordModalMode) => {
      setPasswordModal({ open: false, mode })
      showToast(mode === 'recovery' ? '새 비밀번호를 설정했어요. 이제 새 비밀번호로 로그인할 수 있어요.' : '비밀번호를 변경했어요.')
    },
    [showToast],
  )

  // 회원 탈퇴 — 서버가 본인 확인 후 클라우드 장소·계정을 삭제하고, 앱은 이 기기의 로컬 세션을 정리한다
  const handleDeleteAccount = useCallback(async (): Promise<{ error: string | null }> => {
    if (!supabase) return { error: 'Supabase 환경변수가 설정되지 않았어요' }
    const { data, error } = await supabase.auth.getSession()
    if (error || !data.session?.access_token) {
      return { error: '로그인이 만료됐어요. 다시 로그인한 뒤 시도해 주세요.' }
    }
    const result = await deleteAccountWithServer(data.session.access_token)
    if (result.error) return result

    // 계정은 이미 서버에서 삭제됐다 — 이 기기의 로컬 세션을 정리한다(서버 요청 오류는 무시)
    try {
      await supabase.auth.signOut({ scope: 'local' })
    } catch (err) {
      console.warn('[코코플레이스] 탈퇴 후 로컬 로그아웃 정리 중 오류:', err)
    }
    syncedUserIdRef.current = null
    lastSyncedRef.current = null
    setAuthUser(null)
    setSyncStatus('idle')
    setDeleteAccountOpen(false)
    setPasswordModal({ open: false, mode: 'change' })
    showToast('회원 탈퇴가 완료되었어요.', { duration: 4000 })
    return { error: null }
  }, [showToast])

  // 한줄평 팝업이 열려 있는데 장소가 사라졌다면(삭제 등) 팝업을 닫는다
  useEffect(() => {
    if (quickReviewId && !places.some((p) => p.id === quickReviewId)) setQuickReviewId(null)
  }, [quickReviewId, places])

  // 알 수 없는 경로는 모아보기로 정리
  useEffect(() => {
    if (pathname !== '/' && pathname !== '/map') {
      navigate('/')
    }
  }, [pathname, navigate])

  /**
   * 가볼 곳 위 / 다녀온 곳 아래로 순서를 한 번 정리한다.
   * 원탭 ✓ 토글 때는 부르지 않고, 초기 로드·탭/필터/보기 전환·모달 저장처럼 자연스러운 시점에만 부른다.
   */
  const normalizeOrder = useCallback(() => {
    setPlaces((prev) => {
      const next = groupPlacesByStatus(prev)
      return next.every((p, i) => p.id === prev[i].id) ? prev : next
    })
  }, [])

  // `✏️ 한줄평` 버튼: 토스트·다른 모달을 닫고 한줄평 입력 팝업을 연다
  const handleOpenQuickReview = useCallback(
    (id: string) => {
      dismissToast()
      setDetailId(null)
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
      setQuickReviewId(id)
    },
    [dismissToast],
  )

  const handleCloseQuickReview = useCallback(() => {
    setQuickReviewId(null)
  }, [])

  // 한줄평 저장 → 해당 장소 memo · updated_at 갱신 (places useEffect 가 localStorage 에 자동 저장)
  const handleSaveQuickReview = useCallback(
    (id: string, memo: string) => {
      const now = new Date().toISOString()
      setPlaces((prev) => prev.map((p) => (p.id === id ? { ...p, memo, updated_at: now } : p)))
      setQuickReviewId(null)
      showToast('한줄평을 남겼어요')
    },
    [showToast],
  )

  const handleToggleVisited = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
      const target = places.find((p) => p.id === id)
      const wasVisited = target?.status === 'visited'
      // 원탭 체크/해제: 배열 순서는 그 자리 그대로 두고 status·visited_at 만 바꾼다.
      // (즉시 그룹으로 점프하지 않아 실수로 눌러도 한 번 더 눌러 바로 해제할 수 있다)
      setPlaces((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p
          if (p.status === 'visited') {
            return { ...p, status: 'wish', visited_at: null, updated_at: now }
          }
          return { ...p, status: 'visited', visited_at: now, updated_at: now }
        }),
      )
      if (!target) return
      if (wasVisited) {
        // 체크 해제(visited → wish)는 일반 토스트만
        showToast(`「${target.title}」 다녀온 곳 해제`)
      } else {
        // 다녀온 곳 체크(wish → visited)에만 `✏️ 한줄평` 버튼을 함께 4.5초 동안 띄운다
        showToast('✓ 다녀온 곳으로 체크했어요', {
          duration: 4500,
          actionLabel: '✏️ 한줄평',
          onAction: () => handleOpenQuickReview(id),
        })
      }
    },
    [places, showToast, handleOpenQuickReview],
  )

  // 카드·리스트·앨범에서 장소를 누르면 상세 보기 모달을 연다(수정 폼이 아닌 읽기 전용 창)
  const handleOpenDetail = useCallback((place: Place) => {
    setModal({ open: false, place: null })
    setDetailId(place.id)
  }, [])

  const handleCloseDetail = useCallback(() => {
    setDetailId(null)
  }, [])

  // 상세 보기의 ✏️ 수정 · 포토맵 미리보기의 ✏️ 수정/메모 → 상세 창을 닫고 PlaceModal(수정 모드)로 전환
  const handleEdit = useCallback((place: Place) => {
    setDetailId(null)
    setPendingSmartQuery(null)
    setModal({ open: true, place })
  }, [])

  const handleAdd = useCallback(() => {
    setDetailId(null)
    setQuickReviewId(null)
    setPendingSmartQuery(null)
    setModal({ open: true, place: null })
  }, [])

  // 좌표·핀 기울기 등 제자리 수정 — 순서는 건드리지 않는다
  const handleUpdatePlace = useCallback((id: string, patch: Partial<Place>) => {
    setPlaces((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch, updated_at: new Date().toISOString() } : p)),
    )
  }, [])

  const handleSavePlace = useCallback(
    (data: PlaceFormData, existingId: string | null) => {
      const now = new Date().toISOString()
      if (existingId) {
        setPlaces((prev) =>
          groupPlacesByStatus(
            prev.map((p) => (p.id === existingId ? { ...p, ...data, updated_at: now } : p)),
          ),
        )
        showToast('장소를 저장했어요')
      } else {
        const place: Place = {
          id: newPlaceId(),
          ...data,
          created_at: now,
          updated_at: now,
        }
        setPlaces((prev) => groupPlacesByStatus([place, ...prev]))
        showToast('새 장소를 담았어요')
      }
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
    },
    [showToast],
  )

  const handleDeletePlace = useCallback(
    (id: string) => {
      const target = places.find((p) => p.id === id)
      setPlaces((prev) => prev.filter((p) => p.id !== id))
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
      showToast(target ? `「${target.title}」 삭제했어요` : '장소를 삭제했어요')
    },
    [places, showToast],
  )

  // 꾹 누르기 편집 모드에서 드래그로 바뀐 순서를 places 배열에 반영 (useEffect가 localStorage에 자동 저장)
  const handleReorderPlaces = useCallback((orderedIds: string[]) => {
    setPlaces((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]))
      const next: Place[] = []
      for (const id of orderedIds) {
        const place = byId.get(id)
        if (place) {
          next.push(place)
          byId.delete(id)
        }
      }
      // 목록에 없는 장소가 있으면 기존 순서대로 뒤에 유지
      for (const place of prev) {
        if (byId.has(place.id)) next.push(place)
      }
      // 드래그한 현재 화면 순서를 그대로 저장한다(방금 토글한 카드도 자유롭게 끌 수 있게).
      // 가볼 곳 위 / 다녀온 곳 아래 정리는 새로고침·탭/필터/보기 전환 시에 한다.
      if (next.length === prev.length && next.every((p, i) => p.id === prev[i].id)) return prev
      return next
    })
  }, [])

  // 모아보기 ↔ 포토맵 탭을 오갈 때도 가볼 곳 위 / 다녀온 곳 아래로 한 번 정리
  const handleNavigate = useCallback(
    (to: string) => {
      normalizeOrder()
      navigate(to)
    },
    [navigate, normalizeOrder],
  )

  /** 모바일 하단 탭바 「모아보기」 — 모아보기로 가고 상태 필터를 전체로 되돌린다 */
  const handleBoardHome = useCallback(() => {
    if (pathname !== '/') {
      handleNavigate('/')
    } else {
      normalizeOrder()
    }
    setStatusFilter('all')
  }, [pathname, handleNavigate, normalizeOrder])

  /** 모바일 하단 탭바 「가볼 곳」 — 모아보기로 가서 가볼 곳만 보기 (다시 누르면 전체) */
  const handleWishTabToggle = useCallback(() => {
    if (pathname !== '/') {
      handleNavigate('/')
      setStatusFilter('wish')
      return
    }
    normalizeOrder()
    setStatusFilter((prev) => (prev === 'wish' ? 'all' : 'wish'))
  }, [pathname, handleNavigate, normalizeOrder])

  /** 헤더의 해/달 아이콘 빠른 전환 — 지금 보이는 테마의 반대로 바로 바꾼다 */
  const handleToggleTheme = useCallback(() => {
    setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')
  }, [resolvedTheme, setThemeMode])

  // 브라우저 뒤로/앞으로 가기로 탭이 바뀔 때도 정리
  const prevPathnameRef = useRef(pathname)
  useEffect(() => {
    if (prevPathnameRef.current === pathname) return
    prevPathnameRef.current = pathname
    normalizeOrder()
  }, [pathname, normalizeOrder])

  const handleSaveKeys = useCallback(
    (next: ApiKeys) => {
      setKeys(next)
      saveApiKeys(next)
      setApiKeyOpen(false)
      showToast(hasAnyApiKey(next) ? 'AI 설정을 저장했어요' : 'AI 설정을 비웠어요')
    },
    [showToast],
  )

  // 플로팅 + 버튼은 편집 모드이거나 모달(장소 등록·수정, 상세 보기, 한줄평 팝업, AI 설정, 로그인, 약관, 비밀번호, 탈퇴 확인) · 포토맵 미리보기 카드가 열려 있으면 숨긴다
  const showFab =
    !boardEditing &&
    !modal.open &&
    !detailPlace &&
    !quickReviewPlace &&
    !apiKeyOpen &&
    !loginOpen &&
    !legalTab &&
    !passwordModal.open &&
    !deleteAccountOpen &&
    !myInfoOpen &&
    !mapPreviewOpen

  return (
    <div className="app-shell">
      <TopBar
        pathname={pathname}
        navigate={handleNavigate}
        isSupabaseConfigured={isSupabaseConfigured}
        user={authUser}
        syncStatus={syncStatus}
        themeMode={themeMode}
        resolvedTheme={resolvedTheme}
        onThemeChange={setThemeMode}
        onToggleTheme={handleToggleTheme}
        onAdd={handleAdd}
        onLogin={() => setLoginOpen(true)}
        onLogout={handleLogout}
        onSyncNow={handleSyncNow}
        onChangePassword={() => setPasswordModal({ open: true, mode: 'change' })}
        onDeleteAccount={() => setDeleteAccountOpen(true)}
        onOpenLegal={setLegalTab}
      />

      <MyInfoSheet
        open={myInfoOpen}
        onClose={() => setMyInfoOpen(false)}
        isSupabaseConfigured={isSupabaseConfigured}
        user={authUser}
        syncStatus={syncStatus}
        themeMode={themeMode}
        onThemeChange={setThemeMode}
        onLogin={() => setLoginOpen(true)}
        onLogout={handleLogout}
        onSyncNow={handleSyncNow}
        onChangePassword={() => setPasswordModal({ open: true, mode: 'change' })}
        onDeleteAccount={() => setDeleteAccountOpen(true)}
        onOpenLegal={setLegalTab}
        suspended={legalTab !== null || passwordModal.open || deleteAccountOpen}
      />

      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onEmailLogin={signInWithEmailPassword}
        onEmailSignUp={signUpWithEmailPassword}
        onPasswordReset={requestPasswordReset}
        onOpenLegal={setLegalTab}
        suspended={legalTab !== null}
      />

      <LegalModal open={legalTab !== null} initialTab={legalTab ?? 'privacy'} onClose={() => setLegalTab(null)} />

      <ChangePasswordModal
        open={passwordModal.open}
        mode={passwordModal.mode}
        onClose={() => setPasswordModal({ open: false, mode: passwordModal.mode })}
        onSubmit={updatePassword}
        onSuccess={handlePasswordSuccess}
      />

      <DeleteAccountModal
        open={deleteAccountOpen}
        onClose={() => setDeleteAccountOpen(false)}
        onConfirm={handleDeleteAccount}
      />

      <main>
        {pathname === '/map' ? (
          <MapPage
            places={places}
            onUpdatePlace={handleUpdatePlace}
            onEdit={handleEdit}
            onPreviewOpenChange={setMapPreviewOpen}
          />
        ) : (
          <BoardPage
            places={places}
            onToggleVisited={handleToggleVisited}
            onOpenDetail={handleOpenDetail}
            onAdd={handleAdd}
            onDeletePlace={handleDeletePlace}
            onReorderPlaces={handleReorderPlaces}
            onNormalizeOrder={normalizeOrder}
            onEditingChange={setBoardEditing}
            statusFilter={statusFilter}
            onStatusFilterChange={setStatusFilter}
            onNotify={showToast}
          />
        )}
      </main>

      <PlaceDetailModal
        place={detailPlace}
        onClose={handleCloseDetail}
        onEdit={handleEdit}
        onToggleVisited={handleToggleVisited}
      />

      <QuickReviewModal
        place={quickReviewPlace}
        onClose={handleCloseQuickReview}
        onSave={handleSaveQuickReview}
      />

      <PlaceModal
        open={modal.open}
        place={modal.place}
        keys={keys}
        suspended={apiKeyOpen}
        initialSmartQuery={pendingSmartQuery}
        onClose={() => {
          setModal({ open: false, place: null })
          setPendingSmartQuery(null)
        }}
        onSave={handleSavePlace}
        onDelete={handleDeletePlace}
        onOpenApiKeys={() => setApiKeyOpen(true)}
        apiKeyReady={hasAnyApiKey(keys)}
        onNotify={showToast}
      />

      <ApiKeyModal
        open={apiKeyOpen}
        keys={keys}
        onSave={handleSaveKeys}
        onClose={() => setApiKeyOpen(false)}
      />

      {showFab && (
        <button
          type="button"
          className="fab-add"
          onClick={handleAdd}
          aria-label="장소 담기"
          title="장소 담기"
        >
          <span className="fab-add-icon" aria-hidden="true">
            +
          </span>
        </button>
      )}

      <BottomTabBar
        pathname={pathname}
        wishActive={statusFilter === 'wish'}
        myInfoOpen={myInfoOpen}
        editing={boardEditing}
        onNavigate={handleNavigate}
        onBoardHome={handleBoardHome}
        onWishToggle={handleWishTabToggle}
        onAdd={handleAdd}
        onOpenMyInfo={() => setMyInfoOpen(true)}
      />

      {toast && (
        <div
          className={`toast${toast.actionLabel ? ' toast--action' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span className="toast-text">{toast.message}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                const action = toast.onAction
                dismissToast()
                action?.()
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
