import { useCallback, useEffect, useRef, useState } from 'react'
import { TopBar } from './components/TopBar'
import { BoardPage } from './components/BoardPage'
import { MapPage } from './components/MapPage'
import { PlaceModal } from './components/PlaceModal'
import type { PlaceFormData } from './components/PlaceModal'
import { PlaceDetailModal } from './components/PlaceDetailModal'
import { QuickReviewModal } from './components/QuickReviewModal'
import { ApiKeyModal } from './components/ApiKeyModal'
import { usePathname } from './hooks/usePathname'
import { loadApiKeys, loadPlaces, newPlaceId, saveApiKeys, savePlaces } from './lib/storage'
import { hasAnyApiKey } from './lib/vision'
import { groupPlacesByStatus } from './lib/placeOrder'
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

export default function App() {
  const { pathname, navigate } = usePathname()
  // 불러온 순서가 예전 데이터라도 항상 가볼 곳 위 / 다녀온 곳 아래로 정렬해 시작
  const [places, setPlaces] = useState<Place[]>(() => groupPlacesByStatus(loadPlaces()))
  const [keys, setKeys] = useState<ApiKeys>(() => loadApiKeys())
  const [modal, setModal] = useState<ModalState>({ open: false, place: null })
  // 상세 보기 모달(읽기 전용)에 보여 줄 장소 id — places 가 바뀌면(✓ 토글 등) 항상 최신 상태로 다시 그린다
  const [detailId, setDetailId] = useState<string | null>(null)
  const detailPlace = detailId ? places.find((p) => p.id === detailId) ?? null : null
  const [apiKeyOpen, setApiKeyOpen] = useState(false)
  // ✓ 체크 토스트의 `✏️ 한줄평` 버튼으로 여는 한줄평 입력 팝업 — places 가 바뀌면 항상 최신 장소로 다시 그린다
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null)
  const quickReviewPlace = quickReviewId ? places.find((p) => p.id === quickReviewId) ?? null : null
  // 모아보기 꾹 누르기 편집 모드 · 포토맵 미리보기 카드 열림 여부 — 플로팅 + 버튼을 숨길지 결정
  const [boardEditing, setBoardEditing] = useState(false)
  const [mapPreviewOpen, setMapPreviewOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<number | null>(null)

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
    setModal({ open: true, place })
  }, [])

  const handleAdd = useCallback(() => {
    setDetailId(null)
    setQuickReviewId(null)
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
    },
    [showToast],
  )

  const handleDeletePlace = useCallback(
    (id: string) => {
      const target = places.find((p) => p.id === id)
      setPlaces((prev) => prev.filter((p) => p.id !== id))
      setModal({ open: false, place: null })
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

  // 플로팅 + 버튼은 편집 모드이거나 모달(장소 등록·수정, 상세 보기, 한줄평 팝업, AI 설정) · 포토맵 미리보기 카드가 열려 있으면 숨긴다
  const showFab =
    !boardEditing && !modal.open && !detailPlace && !quickReviewPlace && !apiKeyOpen && !mapPreviewOpen

  return (
    <div className="app-shell">
      <TopBar pathname={pathname} navigate={handleNavigate} count={places.length} />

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
        onClose={() => setModal({ open: false, place: null })}
        onSave={handleSavePlace}
        onDelete={handleDeletePlace}
        onOpenApiKeys={() => setApiKeyOpen(true)}
        apiKeyReady={hasAnyApiKey(keys)}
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
