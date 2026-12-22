import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Room, RoomTab } from '../types'
import { isRoomOwner } from '../lib/roomSync'
import { HomeIcon, LinkIcon, PeopleIcon, PlusIcon } from './Icons'

interface RoomBarProps {
  rooms: Room[]
  activeRoomId: string | null
  activeRoom: Room | null
  isLoggedIn: boolean
  currentUserId?: string | null
  onSelectRoom: (roomId: string | null) => void
  onOpenRoomModal: (tab: RoomTab) => void
  onRequireLogin: () => void
  /** 편집 모드에서 좌우로 순서를 바꿨을 때 — App 이 저장하고 방 목록(RoomsPage)과 즉시 연동한다 */
  onReorderRooms?: (orderedIds: string[]) => void
  /** 칩의 × 버튼 → App 의 삭제/나가기 확인 창 열기 */
  onRequestRemoveRoom?: (room: Room) => void
  /** 삭제·나가기가 실제로 끝난 뒤 편집 모드를 끝내라는 신호(App 이 숫자를 올린다) */
  editResetSignal?: number
  /** 확인 창 등 다른 모달이 위에 떠 있는 동안에는 바깥 탭으로 편집 모드를 풀지 않는다 */
  suspended?: boolean
  /** 모아보기(board) · 포토맵(map) — 스타일 톤만 살짝 다르다 */
  variant?: 'board' | 'map'
}

/** 꾹 누르면 편집 모드가 켜지는 시간(ms) */
const LONG_PRESS_MS = 450
const LONG_PRESS_MOVE_TOLERANCE = 10
/** 편집 모드에서 이만큼 움직이면 순서 변경 드래그로 본다 */
const DRAG_SLOP = 5
/** 순서가 바뀐 뒤 연달아 또 바뀌지 않게 잠깐 쉬는 시간(ms) */
const SWAP_COOLDOWN_MS = 120

interface ChipGesture {
  pointerId: number
  roomId: string
  startX: number
  startY: number
  mode: 'pending' | 'drag' | 'scroll'
  timer: number
  onMove: (ev: PointerEvent) => void
  onEnd: (ev: PointerEvent) => void
}

interface ChipDrag {
  roomId: string
  pointerId: number
  /** 누른 지점이 칩 왼쪽에서 얼마나 오른쪽인지(스크롤 포함 콘텐츠 좌표, px) */
  grabOffsetX: number
  lastClientX: number
  /** 현재 끌고 있는 순서(방 id 목록) */
  order: string[]
  cooldownUntil: number
}

interface ChipFlip {
  prevLefts: Map<string, number>
  pointerX: number
  grabOffsetX: number
}

/** 순서 변경 드래그 중에는 터치 스크롤을 막는다 */
function blockTouchMove(ev: TouchEvent) {
  if (ev.cancelable) ev.preventDefault()
}

/**
 * 공유방 전환 바 — 내 장소 + 참여한 공유방 칩들 + 초대·멤버 + 방 만들기 / 참여.
 * 공유방을 보고 있을 때만 보인다(내 장소일 때는 첫 화면 공간을 넓히려 숨긴다).
 * 공유방 칩을 꾹 누르면 편집 모드가 켜져 각 칩 오른쪽에 × 버튼이 나오고,
 * 칩을 좌우로 끌어 순서를 바꿀 수 있다. 바깥 빈 곳을 누르거나 Escape 로 끝난다.
 */
export function RoomBar({
  rooms,
  activeRoomId,
  activeRoom,
  isLoggedIn,
  currentUserId = null,
  onSelectRoom,
  onOpenRoomModal,
  onRequireLogin,
  onReorderRooms,
  onRequestRemoveRoom,
  editResetSignal = 0,
  suspended = false,
  variant = 'board',
}: RoomBarProps) {
  const [editing, setEditing] = useState(false)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [orderOverride, setOrderOverride] = useState<string[] | null>(null)

  const barRef = useRef<HTMLDivElement | null>(null)
  const chipRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const gestureRef = useRef<ChipGesture | null>(null)
  const dragRef = useRef<ChipDrag | null>(null)
  const flipRef = useRef<ChipFlip | null>(null)
  const suppressClickUntilRef = useRef(0)
  const orderedIdsRef = useRef<string[]>([])
  const resetSignalRef = useRef(editResetSignal)

  const orderedRooms = useMemo(() => {
    if (!orderOverride) return rooms
    const byId = new Map(rooms.map((room) => [room.id, room] as const))
    const result: Room[] = []
    for (const id of orderOverride) {
      const room = byId.get(id)
      if (room) {
        result.push(room)
        byId.delete(id)
      }
    }
    for (const room of rooms) {
      if (byId.has(room.id)) result.push(room)
    }
    return result
  }, [rooms, orderOverride])

  orderedIdsRef.current = orderedRooms.map((room) => room.id)

  // 순서가 바뀐 뒤(FLIP) 칩들을 제자리로 부드럽게 옮긴다 — 끌고 있는 칩은 손가락을 따라오게 한다
  useLayoutEffect(() => {
    const flip = flipRef.current
    if (!flip) return
    flipRef.current = null
    const drag = dragRef.current
    const bar = barRef.current
    const contentX = bar ? flip.pointerX - bar.getBoundingClientRect().left + bar.scrollLeft : flip.pointerX
    chipRefs.current.forEach((el, id) => {
      const left = el.offsetLeft
      const prevLeft = flip.prevLefts.get(id)
      if (drag && id === drag.roomId) {
        el.style.transition = 'none'
        el.style.transform = `translate3d(${contentX - flip.grabOffsetX - left}px, 0, 0) scale(1.04)`
      } else if (prevLeft !== undefined && Math.abs(prevLeft - left) > 0.5) {
        el.style.transition = 'none'
        el.style.transform = `translate3d(${prevLeft - left}px, 0, 0)`
        requestAnimationFrame(() => {
          el.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)'
          el.style.transform = ''
        })
      }
    })
  }, [orderOverride])

  const clearGestureTimer = (gesture: ChipGesture) => {
    if (gesture.timer) {
      window.clearTimeout(gesture.timer)
      gesture.timer = 0
    }
  }

  const cleanupGesture = useCallback((gesture: ChipGesture) => {
    if (gesture.timer) {
      window.clearTimeout(gesture.timer)
      gesture.timer = 0
    }
    window.removeEventListener('pointermove', gesture.onMove)
    window.removeEventListener('pointerup', gesture.onEnd)
    window.removeEventListener('pointercancel', gesture.onEnd)
    if (gestureRef.current === gesture) gestureRef.current = null
  }, [])

  const swapChip = useCallback(
    (drag: ChipDrag, from: number, to: number, pointerX: number) => {
      const prevLefts = new Map<string, number>()
      chipRefs.current.forEach((el, id) => prevLefts.set(id, el.offsetLeft))
      const next = drag.order.slice()
      const [moved] = next.splice(from, 1)
      if (moved !== drag.roomId) return
      next.splice(to, 0, moved)
      drag.order = next
      drag.cooldownUntil = performance.now() + SWAP_COOLDOWN_MS
      flipRef.current = { prevLefts, pointerX, grabOffsetX: drag.grabOffsetX }
      setOrderOverride(next)
      onReorderRooms?.(next)
    },
    [onReorderRooms],
  )

  const handleDragMove = useCallback(
    (ev: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || ev.pointerId !== drag.pointerId) return
      if (ev.cancelable) ev.preventDefault()
      drag.lastClientX = ev.clientX
      const bar = barRef.current
      const el = chipRefs.current.get(drag.roomId)
      if (!bar || !el) return
      const contentX = ev.clientX - bar.getBoundingClientRect().left + bar.scrollLeft
      const targetLeft = contentX - drag.grabOffsetX
      el.style.transition = 'none'
      el.style.transform = `translate3d(${targetLeft - el.offsetLeft}px, 0, 0) scale(1.04)`
      if (performance.now() < drag.cooldownUntil) return
      const order = drag.order
      const idx = order.indexOf(drag.roomId)
      const center = targetLeft + el.offsetWidth / 2
      if (idx > 0) {
        const prevEl = chipRefs.current.get(order[idx - 1])
        if (prevEl && center < prevEl.offsetLeft + prevEl.offsetWidth / 2) {
          swapChip(drag, idx, idx - 1, ev.clientX)
          return
        }
      }
      if (idx < order.length - 1) {
        const nextEl = chipRefs.current.get(order[idx + 1])
        if (nextEl && center > nextEl.offsetLeft + nextEl.offsetWidth / 2) {
          swapChip(drag, idx, idx + 1, ev.clientX)
        }
      }
    },
    [swapChip],
  )

  const beginChipDrag = useCallback((roomId: string, pointerId: number, clientX: number) => {
    const bar = barRef.current
    const el = chipRefs.current.get(roomId)
    if (!bar || !el) return
    const contentX = clientX - bar.getBoundingClientRect().left + bar.scrollLeft
    dragRef.current = {
      roomId,
      pointerId,
      grabOffsetX: contentX - el.offsetLeft,
      lastClientX: clientX,
      order: orderedIdsRef.current.slice(),
      cooldownUntil: 0,
    }
    setDraggingId(roomId)
    suppressClickUntilRef.current = Date.now() + 800
    document.body.classList.add('cp-room-dragging')
    window.addEventListener('touchmove', blockTouchMove, { passive: false })
    el.style.transition = 'none'
    el.style.transform = 'translate3d(0, 0, 0) scale(1.04)'
  }, [])

  const finishChipDrag = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    window.removeEventListener('touchmove', blockTouchMove)
    document.body.classList.remove('cp-room-dragging')
    const el = chipRefs.current.get(drag.roomId)
    if (el) {
      el.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)'
      el.style.transform = ''
    }
    window.setTimeout(() => {
      if (dragRef.current) return
      chipRefs.current.forEach((node) => {
        node.style.transition = ''
        node.style.transform = ''
      })
    }, 220)
    const finalOrder = drag.order
    setDraggingId(null)
    setOrderOverride(null)
    onReorderRooms?.(finalOrder)
    suppressClickUntilRef.current = Date.now() + 350
  }, [onReorderRooms])

  const cancelGesture = useCallback(() => {
    const gesture = gestureRef.current
    if (gesture) cleanupGesture(gesture)
  }, [cleanupGesture])

  const exitEditMode = useCallback(() => {
    cancelGesture()
    finishChipDrag()
    setEditing(false)
    setDraggingId(null)
    setOrderOverride(null)
  }, [cancelGesture, finishChipDrag])

  // 편집 모드: 모임방 바 바깥(빈 곳)을 누르거나 Escape 를 누르면 깔끔하게 해제
  useEffect(() => {
    if (!editing || suspended) return
    const onPointerDown = (ev: PointerEvent) => {
      if (dragRef.current) return
      const bar = barRef.current
      const target = ev.target instanceof Node ? ev.target : null
      if (bar && target && bar.contains(target)) return
      exitEditMode()
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') exitEditMode()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [editing, suspended, exitEditMode])

  // 삭제·나가기가 끝나면(App 이 신호를 올림) 편집 모드 종료
  useEffect(() => {
    if (resetSignalRef.current === editResetSignal) return
    resetSignalRef.current = editResetSignal
    if (editing) exitEditMode()
  }, [editResetSignal, editing, exitEditMode])

  // 남은 공유방이 없으면 편집 모드 유지 불필요
  useEffect(() => {
    if (editing && rooms.length === 0) exitEditMode()
  }, [rooms.length, editing, exitEditMode])

  // 언마운트 시 남은 타이머·드래그 정리
  useEffect(
    () => () => {
      const gesture = gestureRef.current
      if (gesture) {
        window.clearTimeout(gesture.timer)
        window.removeEventListener('pointermove', gesture.onMove)
        window.removeEventListener('pointerup', gesture.onEnd)
        window.removeEventListener('pointercancel', gesture.onEnd)
        gestureRef.current = null
      }
      if (dragRef.current) {
        dragRef.current = null
        window.removeEventListener('touchmove', blockTouchMove)
        document.body.classList.remove('cp-room-dragging')
      }
    },
    [],
  )

  const onChipPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, room: Room) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (dragRef.current) return
    const pointerId = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    const wasEditing = editing
    const gesture: ChipGesture = {
      pointerId,
      roomId: room.id,
      startX,
      startY,
      mode: 'pending',
      timer: 0,
      onMove: () => {},
      onEnd: () => {},
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || gestureRef.current !== gesture) return
      if (gesture.mode === 'drag') {
        handleDragMove(ev)
        return
      }
      if (gesture.mode === 'scroll') return
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (Math.max(Math.abs(dx), Math.abs(dy)) < (wasEditing ? DRAG_SLOP : LONG_PRESS_MOVE_TOLERANCE)) return
      if (wasEditing && Math.abs(dx) >= Math.abs(dy)) {
        // 편집 모드: 좌우로 끌면 바로 순서 변경
        gesture.mode = 'drag'
        suppressClickUntilRef.current = Date.now() + 500
        beginChipDrag(room.id, pointerId, ev.clientX)
        handleDragMove(ev)
        return
      }
      // 일반 모드에서 움직이면 롱프레스 취소 — 가로 스크롤은 평소처럼 브라우저에 맡긴다
      clearGestureTimer(gesture)
      gesture.mode = 'scroll'
    }

    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || gestureRef.current !== gesture) return
      cleanupGesture(gesture)
      if (gesture.mode === 'drag') finishChipDrag()
    }

    gesture.onMove = onMove
    gesture.onEnd = onEnd
    gestureRef.current = gesture
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    if (!wasEditing) {
      gesture.timer = window.setTimeout(() => {
        if (gestureRef.current !== gesture || gesture.mode !== 'pending') return
        gesture.timer = 0
        setEditing(true)
        gesture.mode = 'drag'
        suppressClickUntilRef.current = Date.now() + 800
        beginChipDrag(room.id, pointerId, startX)
        if (typeof navigator.vibrate === 'function') navigator.vibrate(8)
      }, LONG_PRESS_MS)
    }
  }

  const handleChipClick = (room: Room) => {
    if (Date.now() < suppressClickUntilRef.current) return
    if (editing) return
    onSelectRoom(room.id)
  }

  return (
    <div
      ref={barRef}
      className={`room-bar room-bar--${variant}${editing ? ' is-editing' : ''}`}
      role="tablist"
      aria-label="공유방 선택"
      data-testid="room-bar"
      data-editing={editing ? 'true' : 'false'}
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeRoomId === null}
        className={`room-chip${activeRoomId === null ? ' active' : ''}`}
        onClick={() => {
          if (Date.now() < suppressClickUntilRef.current) return
          if (editing) exitEditMode()
          onSelectRoom(null)
        }}
        data-testid="room-chip-home"
      >
        <span className="room-chip-emoji" aria-hidden="true">
          <HomeIcon size={15} />
        </span>
        내 장소
      </button>

      {orderedRooms.map((room) => {
        const isActive = activeRoomId === room.id
        const owner = isRoomOwner(room, currentUserId)
        const isDragging = draggingId === room.id
        return (
          <div
            key={room.id}
            ref={(el) => {
              if (el) chipRefs.current.set(room.id, el)
              else chipRefs.current.delete(room.id)
            }}
            className={`room-chip-wrap${editing ? ' is-editing' : ''}${isDragging ? ' is-dragging' : ''}`}
            role="presentation"
            data-testid={`room-chip-wrap-${room.id}`}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`room-chip${isActive ? ' active' : ''}${editing ? ' is-editing' : ''}`}
              onClick={() => handleChipClick(room)}
              onPointerDown={(e) => onChipPointerDown(e, room)}
              onContextMenu={(e) => e.preventDefault()}
              data-testid={`room-chip-${room.id}`}
              title={editing ? `${room.name} — 좌우로 끌어 순서 변경` : `${room.name} 공유방 보기`}
            >
              <span className="room-chip-emoji" aria-hidden="true">
                {room.emoji ? room.emoji : <PeopleIcon size={15} />}
              </span>
              {room.name}
            </button>
            {editing && (
              <button
                type="button"
                className="room-chip-remove"
                aria-label={owner ? `${room.name} 공유방 삭제` : `${room.name} 공유방에서 나가기`}
                title={owner ? '공유방 삭제' : '공유방 나가기'}
                data-testid={`room-chip-remove-${room.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  onRequestRemoveRoom?.(room)
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
        )
      })}

      {activeRoom && (
        <button
          type="button"
          className="room-chip room-chip--invite"
          onClick={() => {
            if (editing) exitEditMode()
            onOpenRoomModal('info')
          }}
          data-testid="room-invite-btn"
          title="초대 링크 · 멤버 보기"
        >
          <LinkIcon size={14} /> 초대·멤버
        </button>
      )}

      {isLoggedIn ? (
        <button
          type="button"
          className="room-chip room-chip--add"
          onClick={() => {
            if (editing) exitEditMode()
            onOpenRoomModal('create')
          }}
          data-testid="room-add-btn"
        >
          <PlusIcon size={14} strokeWidth={2.2} /> 방 만들기 / 참여
        </button>
      ) : (
        <button
          type="button"
          className="room-chip room-chip--add"
          onClick={() => {
            if (editing) exitEditMode()
            onRequireLogin()
          }}
          data-testid="room-add-btn"
        >
          <PlusIcon size={14} strokeWidth={2.2} /> 공유방
        </button>
      )}
    </div>
  )
}
