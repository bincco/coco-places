import { useCallback, useEffect, useRef, useState } from 'react'
import { TopBar } from './components/TopBar'
import { BoardPage } from './components/BoardPage'
import { MapPage } from './components/MapPage'
import { PlaceModal } from './components/PlaceModal'
import type { PlaceFormData } from './components/PlaceModal'
import { PlaceDetailModal } from './components/PlaceDetailModal'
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
  const [toast, setToast] = useState('')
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

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 3000)
  }, [])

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

  const handleToggleVisited = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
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
      const target = places.find((p) => p.id === id)
      if (target) {
        showToast(
          target.status === 'visited'
            ? `「${target.title}」 다녀온 곳 해제`
            : `✓ 「${target.title}」 다녀온 곳으로 표시 (방문일 기록)`,
        )
      }
    },
    [places, showToast],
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

  return (
    <div className="app-shell">
      <TopBar
        pathname={pathname}
        navigate={handleNavigate}
        onAdd={handleAdd}
        count={places.length}
      />

      <main>
        {pathname === '/map' ? (
          <MapPage places={places} onUpdatePlace={handleUpdatePlace} onEdit={handleEdit} />
        ) : (
          <BoardPage
            places={places}
            onToggleVisited={handleToggleVisited}
            onOpenDetail={handleOpenDetail}
            onAdd={handleAdd}
            onDeletePlace={handleDeletePlace}
            onReorderPlaces={handleReorderPlaces}
            onNormalizeOrder={normalizeOrder}
          />
        )}
      </main>

      <PlaceDetailModal
        place={detailPlace}
        onClose={handleCloseDetail}
        onEdit={handleEdit}
        onToggleVisited={handleToggleVisited}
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

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  )
}
