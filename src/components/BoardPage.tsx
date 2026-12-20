import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Place, PlaceStatus } from '../types'
import { PlaceCard } from './PlaceCard'

interface BoardPageProps {
  places: Place[]
  onToggleVisited: (id: string) => void
  onEdit: (place: Place) => void
  onAdd: () => void
  onDeletePlace?: (id: string) => void
  onReorderPlaces?: (orderedIds: string[]) => void
}

type StatusFilter = 'all' | PlaceStatus

/** 꾹 누르기(롱프레스)로 편집 모드에 들어가기까지 기다리는 시간 */
const LONG_PRESS_MS = 480
/** 이 거리(px) 이상 움직이면 스크롤·드래그로 보고 롱프레스를 취소 */
const LONG_PRESS_MOVE_TOLERANCE = 8
/** 드래그 중 화면 가장자리 자동 스크롤 영역·속도 */
const DRAG_EDGE_SCROLL_ZONE = 84
const DRAG_EDGE_SCROLL_STEP = 12

interface LongPressState {
  timer: number
  onMove: (ev: PointerEvent) => void
  onEnd: (ev: PointerEvent) => void
}

interface DragState {
  id: string
  pointerId: number
  el: HTMLElement
  startX: number
  startY: number
  grabOffsetX: number
  grabOffsetY: number
  lastClientX: number
  lastClientY: number
  tx: number
  ty: number
  onMove: (ev: PointerEvent) => void
  onEnd: (ev: PointerEvent) => void
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko'))
}

export function BoardPage({ places, onToggleVisited, onEdit, onAdd, onDeletePlace, onReorderPlaces }: BoardPageProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [regionFilter, setRegionFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [search, setSearch] = useState('')

  const [editMode, setEditMode] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Place | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map())
  const longPressRef = useRef<LongPressState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const rafRef = useRef<number | null>(null)
  const prevRectsRef = useRef<Map<string, DOMRect> | null>(null)

  const placesRef = useRef(places)
  placesRef.current = places
  const onReorderRef = useRef(onReorderPlaces)
  onReorderRef.current = onReorderPlaces

  const regions = useMemo(() => uniqueSorted(places.map((p) => p.region)), [places])
  const categories = useMemo(() => uniqueSorted(places.map((p) => p.category)), [places])

  const counts = useMemo(
    () => ({
      all: places.length,
      visited: places.filter((p) => p.status === 'visited').length,
      wish: places.filter((p) => p.status === 'wish').length,
    }),
    [places],
  )

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return places.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (regionFilter !== 'all' && p.region !== regionFilter) return false
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false
      if (q) {
        const haystack = [p.title, p.summary, p.memo, p.region, p.category].join(' ').toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [places, statusFilter, regionFilter, categoryFilter, search])

  const isFullView = statusFilter === 'all' && regionFilter === 'all' && categoryFilter === 'all' && !search.trim()
  /** 순서 변경(드래그)은 필터/검색이 없는 전체 보기에서만 가능 */
  const canReorder = isFullView

  const registerCard = useCallback((id: string, el: HTMLElement | null) => {
    if (el) cardRefs.current.set(id, el)
    else cardRefs.current.delete(id)
  }, [])

  const clearLongPress = useCallback(() => {
    const lp = longPressRef.current
    if (!lp) return
    window.clearTimeout(lp.timer)
    window.removeEventListener('pointermove', lp.onMove)
    window.removeEventListener('pointerup', lp.onEnd)
    window.removeEventListener('pointercancel', lp.onEnd)
    longPressRef.current = null
  }, [])

  const detachDrag = useCallback((drag: DragState) => {
    window.removeEventListener('pointermove', drag.onMove)
    window.removeEventListener('pointerup', drag.onEnd)
    window.removeEventListener('pointercancel', drag.onEnd)
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    document.body.classList.remove('cp-dragging')
  }, [])

  const finishDrag = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    detachDrag(drag)
    drag.el.style.transform = ''
    setDraggingId(null)
  }, [detachDrag])

  const exitEditMode = useCallback(() => {
    clearLongPress()
    finishDrag()
    setPendingDelete(null)
    setEditMode(false)
  }, [clearLongPress, finishDrag])

  // Esc 로 편집 모드 종료 (삭제 확인 창이 열려 있으면 확인 창부터 닫기)
  useEffect(() => {
    if (!editMode) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (pendingDelete) {
        setPendingDelete(null)
        return
      }
      exitEditMode()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editMode, pendingDelete, exitEditMode])

  // 언마운트 시 남은 타이머·드래그 리스너 정리
  useEffect(() => {
    return () => {
      const lp = longPressRef.current
      if (lp) {
        window.clearTimeout(lp.timer)
        window.removeEventListener('pointermove', lp.onMove)
        window.removeEventListener('pointerup', lp.onEnd)
        window.removeEventListener('pointercancel', lp.onEnd)
        longPressRef.current = null
      }
      const drag = dragRef.current
      if (drag) {
        dragRef.current = null
        window.removeEventListener('pointermove', drag.onMove)
        window.removeEventListener('pointerup', drag.onEnd)
        window.removeEventListener('pointercancel', drag.onEnd)
        if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
        document.body.classList.remove('cp-dragging')
      }
    }
  }, [])

  const startLongPress = (e: ReactPointerEvent<HTMLElement>, place: Place) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const target = e.target instanceof Element ? e.target : null
    // 링크·버튼을 직접 누른 경우는 평소처럼 동작하도록 롱프레스 대상에서 제외
    if (target?.closest('button, a, input, select, textarea, [role="button"]')) return
    clearLongPress()
    const pointerId = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > LONG_PRESS_MOVE_TOLERANCE) clearLongPress()
    }
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      clearLongPress()
    }
    const timer = window.setTimeout(() => {
      clearLongPress()
      setPendingDelete(null)
      setEditMode(true)
      if (typeof navigator.vibrate === 'function') navigator.vibrate(8)
    }, LONG_PRESS_MS)
    longPressRef.current = { timer, onMove, onEnd }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    // place 는 시그니처 유지용(현재는 편집 모드 진입만 함)
    void place
  }

  const updateDragTransform = (drag: DragState, clientX: number, clientY: number) => {
    const el = drag.el
    drag.lastClientX = clientX
    drag.lastClientY = clientY
    const parent = el.offsetParent instanceof HTMLElement ? el.offsetParent : null
    // offsetLeft/offsetTop 은 transform 영향을 받지 않는 레이아웃 위치
    const baseLeft = parent ? parent.getBoundingClientRect().left + parent.clientLeft + el.offsetLeft : 0
    const baseTop = parent ? parent.getBoundingClientRect().top + parent.clientTop + el.offsetTop : 0
    drag.tx = clientX - drag.grabOffsetX - baseLeft
    drag.ty = clientY - drag.grabOffsetY - baseTop
    el.style.transform = `translate3d(${drag.tx}px, ${drag.ty}px, 0) scale(1.03)`
  }

  const captureCardRects = () => {
    const rects = new Map<string, DOMRect>()
    cardRefs.current.forEach((el, id) => {
      rects.set(id, el.getBoundingClientRect())
    })
    return rects
  }

  const maybeReorderAt = (drag: DragState, clientX: number, clientY: number) => {
    // 드래그 중인 카드 아래에 깔린 다른 카드 찾기
    const stack = document.elementsFromPoint(clientX, clientY)
    let targetId: string | null = null
    for (const node of stack) {
      if (!(node instanceof HTMLElement)) continue
      const card = node.closest<HTMLElement>('[data-place-id]')
      const id = card?.dataset.placeId
      if (id && id !== drag.id) {
        targetId = id
        break
      }
    }
    if (!targetId) return
    const current = placesRef.current
    const from = current.findIndex((p) => p.id === drag.id)
    const to = current.findIndex((p) => p.id === targetId)
    if (from < 0 || to < 0 || from === to) return
    const next = [...current]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    prevRectsRef.current = captureCardRects()
    placesRef.current = next
    onReorderRef.current?.(next.map((p) => p.id))
  }

  const handleDragMove = (drag: DragState, clientX: number, clientY: number) => {
    updateDragTransform(drag, clientX, clientY)
    maybeReorderAt(drag, clientX, clientY)
  }

  const startAutoScrollLoop = (drag: DragState) => {
    const tick = () => {
      if (dragRef.current !== drag) return
      const y = drag.lastClientY
      let delta = 0
      if (y < DRAG_EDGE_SCROLL_ZONE) delta = -DRAG_EDGE_SCROLL_STEP
      else if (y > window.innerHeight - DRAG_EDGE_SCROLL_ZONE) delta = DRAG_EDGE_SCROLL_STEP
      if (delta !== 0) {
        const before = window.scrollY
        window.scrollBy(0, delta)
        if (window.scrollY !== before) {
          updateDragTransform(drag, drag.lastClientX, drag.lastClientY)
          maybeReorderAt(drag, drag.lastClientX, drag.lastClientY)
        }
      }
      rafRef.current = window.requestAnimationFrame(tick)
    }
    rafRef.current = window.requestAnimationFrame(tick)
  }

  const startDrag = (e: ReactPointerEvent<HTMLElement>, place: Place) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!canReorder) return
    const el = e.currentTarget as HTMLElement
    e.preventDefault()
    clearLongPress()
    setPendingDelete(null)

    const rect = el.getBoundingClientRect()
    const grabOffsetX = e.clientX - rect.left
    const grabOffsetY = e.clientY - rect.top
    const pointerId = e.pointerId

    const drag: DragState = {
      id: place.id,
      pointerId,
      el,
      startX: e.clientX,
      startY: e.clientY,
      grabOffsetX,
      grabOffsetY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      tx: 0,
      ty: 0,
      onMove: () => undefined,
      onEnd: () => undefined,
    }
    drag.onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      ev.preventDefault()
      handleDragMove(drag, ev.clientX, ev.clientY)
    }
    drag.onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      finishDrag()
    }

    dragRef.current = drag
    document.body.classList.add('cp-dragging')
    setDraggingId(place.id)
    updateDragTransform(drag, e.clientX, e.clientY)
    window.addEventListener('pointermove', drag.onMove, { passive: false })
    window.addEventListener('pointerup', drag.onEnd)
    window.addEventListener('pointercancel', drag.onEnd)
    startAutoScrollLoop(drag)
  }

  const handleCardPointerDown = (e: ReactPointerEvent<HTMLElement>, place: Place) => {
    if (!editMode) {
      startLongPress(e, place)
      return
    }
    startDrag(e, place)
  }

  // 드래그로 순서가 바뀌면: 자리 옮겨진 다른 카드는 FLIP(Web Animations)으로 부드럽게 이동,
  // 드래그 중인 카드는 새 자리 기준으로 transform 재계산해 손가락 아래에 붙어 있게 함
  useLayoutEffect(() => {
    const prev = prevRectsRef.current
    if (prev) {
      prevRectsRef.current = null
      const dragId = dragRef.current?.id
      cardRefs.current.forEach((el, id) => {
        if (id === dragId) return
        const old = prev.get(id)
        if (!old) return
        const neu = el.getBoundingClientRect()
        const dx = old.left - neu.left
        const dy = old.top - neu.top
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
        if (typeof el.animate === 'function') {
          el.animate(
            [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
            { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
          )
        }
      })
    }
    const drag = dragRef.current
    if (drag) updateDragTransform(drag, drag.lastClientX, drag.lastClientY)
  }, [filtered])

  const resetFilters = () => {
    setStatusFilter('all')
    setRegionFilter('all')
    setCategoryFilter('all')
    setSearch('')
  }

  const requestDelete = useCallback((place: Place) => {
    setPendingDelete(place)
  }, [])

  const confirmDelete = useCallback(() => {
    const target = pendingDelete
    if (!target) return
    setPendingDelete(null)
    onDeletePlace?.(target.id)
  }, [pendingDelete, onDeletePlace])

  const cancelDelete = useCallback(() => {
    setPendingDelete(null)
  }, [])

  return (
    <section className={`board-page${editMode ? ' is-editing' : ''}`} aria-label="모아보기">
      <div className="filter-panel">
        <div className="status-tabs" role="tablist" aria-label="방문 상태 필터">
          {(
            [
              ['all', '전체', counts.all],
              ['wish', '가볼 곳', counts.wish],
              ['visited', '다녀온 곳', counts.visited],
            ] as [StatusFilter, string, number][]
          ).map(([value, label, n]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={statusFilter === value}
              className={`status-tab${statusFilter === value ? ' active' : ''}`}
              onClick={() => setStatusFilter(value)}
            >
              {label}
              <span className="status-tab-count">{n}</span>
            </button>
          ))}
        </div>

        <div className="filter-row">
          <label className="select-wrap">
            <span className="sr-only">지역 필터</span>
            <select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} aria-label="지역 필터">
              <option value="all">전체 지역</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>

          <label className="select-wrap">
            <span className="sr-only">카테고리 필터</span>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="카테고리 필터"
            >
              <option value="all">전체 카테고리</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <div className="search-wrap">
            <span className="search-icon" aria-hidden="true">
              🔍
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="장소명·메모 검색"
              aria-label="장소 검색"
            />
          </div>
        </div>
      </div>

      {editMode && (
        <div className="edit-bar" role="status" aria-live="polite">
          <div className="edit-bar-text">
            <span className="edit-bar-title">
              {canReorder ? '✋ 카드를 끌어 순서를 바꾸거나 ✕로 삭제하세요' : '✕를 눌러 삭제할 수 있어요'}
            </span>
            {!canReorder && (
              <span className="edit-bar-sub">
                순서 변경은 전체 보기에서 가능해요
                <button type="button" className="edit-bar-link" onClick={resetFilters}>
                  전체 보기로
                </button>
              </span>
            )}
          </div>
          <button type="button" className="edit-done-btn" onClick={exitEditMode}>
            완료
          </button>
        </div>
      )}

      <div className="board-summary">
        <span>
          {filtered.length}곳 표시 중 <span className="quiet">· 전체 {places.length}곳</span>
        </span>
        {(statusFilter !== 'all' || regionFilter !== 'all' || categoryFilter !== 'all' || search.trim() !== '') && (
          <button type="button" className="text-btn" onClick={resetFilters}>
            필터 초기화
          </button>
        )}
      </div>

      {filtered.length > 0 ? (
        <div className={`places-grid${editMode ? ' is-editing' : ''}${editMode && canReorder ? ' can-reorder' : ''}`}>
          {filtered.map((place) => (
            <PlaceCard
              key={place.id}
              place={place}
              onToggleVisited={onToggleVisited}
              onEdit={onEdit}
              editing={editMode}
              dragging={draggingId === place.id}
              confirmingDelete={pendingDelete?.id === place.id}
              onRequestDelete={requestDelete}
              onConfirmDelete={confirmDelete}
              onCancelDelete={cancelDelete}
              onCardPointerDown={handleCardPointerDown}
              registerCard={registerCard}
            />
          ))}
        </div>
      ) : (
        <div className="empty-card">
          <div className="empty-emoji" aria-hidden="true">
            📭
          </div>
          <h3 className="empty-title">{places.length === 0 ? '아직 수집한 장소가 없어요' : '조건에 맞는 장소가 없어요'}</h3>
          <p className="empty-desc">
            {places.length === 0
              ? '캡처 이미지나 링크로 가고 싶은 곳, 다녀온 곳을 모아 보세요.'
              : '필터를 바꾸거나 검색어를 지워 보세요.'}
          </p>
          <div className="empty-actions">
            {places.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                필터 초기화
              </button>
            )}
            <button type="button" className="btn btn-key" onClick={onAdd}>
              + 장소 담기
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
