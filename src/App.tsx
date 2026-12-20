import { useCallback, useEffect, useRef, useState } from 'react'
import { TopBar } from './components/TopBar'
import { BoardPage } from './components/BoardPage'
import { MapPage } from './components/MapPage'
import { PlaceModal } from './components/PlaceModal'
import type { PlaceFormData } from './components/PlaceModal'
import { ApiKeyModal } from './components/ApiKeyModal'
import { usePathname } from './hooks/usePathname'
import { loadApiKeys, loadPlaces, newPlaceId, saveApiKeys, savePlaces } from './lib/storage'
import { hasAnyApiKey } from './lib/vision'
import type { ApiKeys, Place } from './types'

interface ModalState {
  open: boolean
  place: Place | null
}

export default function App() {
  const { pathname, navigate } = usePathname()
  const [places, setPlaces] = useState<Place[]>(() => loadPlaces())
  const [keys, setKeys] = useState<ApiKeys>(() => loadApiKeys())
  const [modal, setModal] = useState<ModalState>({ open: false, place: null })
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

  const handleToggleVisited = useCallback(
    (id: string) => {
      const now = new Date().toISOString()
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

  const handleEdit = useCallback((place: Place) => {
    setModal({ open: true, place })
  }, [])

  const handleAdd = useCallback(() => {
    setModal({ open: true, place: null })
  }, [])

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
          prev.map((p) => (p.id === existingId ? { ...p, ...data, updated_at: now } : p)),
        )
        showToast('장소를 저장했어요')
      } else {
        const place: Place = {
          id: newPlaceId(),
          ...data,
          created_at: now,
          updated_at: now,
        }
        setPlaces((prev) => [place, ...prev])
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
      if (next.length === prev.length && next.every((p, i) => p.id === prev[i].id)) return prev
      return next
    })
  }, [])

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
        navigate={navigate}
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
            onEdit={handleEdit}
            onAdd={handleAdd}
            onDeletePlace={handleDeletePlace}
            onReorderPlaces={handleReorderPlaces}
          />
        )}
      </main>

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
