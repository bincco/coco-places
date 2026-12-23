import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { Room } from '../types'
import { fetchRoomStats, isRoomOwner } from '../lib/roomSync'
import type { RoomStats } from '../lib/roomSync'
import { ChevronRightIcon, HomeIcon, PeopleIcon, PlusIcon, TrashIcon } from './Icons'

interface RoomsPageProps {
  rooms: Room[]
  activeRoomId: string | null
  activeRoom: Room | null
  isLoggedIn: boolean
  isSupabaseConfigured?: boolean
  /** 현재 로그인한 사용자 id — 방장(삭제)과 참여자(나가기)를 구분한다 */
  currentUserId?: string | null
  /** 공유방을 고르면 `/rooms` 안에서 그 방의 모아보기(BoardPage)를 연다 */
  onSelectRoom: (roomId: string) => void
  /** 「내 장소로 돌아가기」 — 개인 장소로 전환해 모아보기로 이동 */
  onGoHome: () => void
  /** 「+ 방 만들기」 · 「초대코드 입력」 — RoomModal 열기 (비로그인이면 로그인 안내) */
  onCreateRoom: () => void
  onJoinRoom: () => void
  onLogin: () => void
  /** 꾹 눌러 위아래로 순서를 바꿨을 때 — App 이 순서를 저장하고 RoomBar 와 함께 반영한다 */
  onReorderRooms: (orderedIds: string[]) => void
  /** 스와이프 🗑️ 버튼 → App 의 삭제/나가기 확인 창 열기 */
  onRequestRemoveRoom: (room: Room) => void
}

/** 꾹 누르기로 순서 변경을 시작하는 시간(ms) */
const LONG_PRESS_MS = 450
/** 이만큼 손가락이 움직이면 롱프레스·탭을 취소한다 */
const LONG_PRESS_MOVE_TOLERANCE = 10
/** 가로 스와이프로 인정하는 최소 이동 거리(px) */
const SWIPE_SLOP = 8
/** 스와이프 시 열리는 삭제/나가기 버튼 너비(px) — styles.css 의 .room-swipe-action 과 맞춘다 */
const SWIPE_ACTION_WIDTH = 96
/** 순서가 바뀐 뒤 연달아 또 바뀌지 않게 잠깐 쉬는 시간(ms) */
const SWAP_COOLDOWN_MS = 120

interface SwipeGesture {
  pointerId: number
  roomId: string
  startX: number
  startY: number
  /** 스와이프 시작 시점의 카드 위치(이미 열려 있으면 -SWIPE_ACTION_WIDTH) */
  baseOffset: number
  /** 현재까지의 카드 이동량(px) */
  offset: number
  mode: 'pending' | 'swipe' | 'scroll' | 'reorder'
  timer: number
  onMove: (ev: PointerEvent) => void
  onEnd: (ev: PointerEvent) => void
}

interface ReorderDrag {
  roomId: string
  pointerId: number
  /** 누른 지점이 카드 위쪽에서 얼마나 아래인지(px) — 손가락을 따라오게 할 때 쓴다 */
  grabOffsetY: number
  lastClientY: number
  /** 현재 끌고 있는 순서(방 id 목록) */
  order: string[]
  cooldownUntil: number
}

interface FlipState {
  prevTops: Map<string, number>
  fingerY: number
  grabOffsetY: number
}

/** 순서 변경 드래그 중에는 페이지 스크롤(터치)을 막는다 */
function blockTouchMove(ev: TouchEvent) {
  if (ev.cancelable) ev.preventDefault()
}

/**
 * 공유방 목록 — 모임별 공유방을 보고, 새 방을 만들거나 초대 코드로 참여하며,
 * 언제든 「내 장소」로 돌아갈 수 있는 방법을 함께 보여 준다.
 * 카드를 왼쪽으로 스와이프하면 🗑️ 삭제(방장)/나가기(멤버) 버튼이 나오고,
 * 꾹 누른 채 위아래로 끌면 순서를 바꿀 수 있다(상단 모임방 바와 즉시 연동).
 */
export function RoomsPage({
  rooms,
  activeRoomId,
  activeRoom,
  isLoggedIn,
  isSupabaseConfigured = true,
  currentUserId = null,
  onSelectRoom,
  onGoHome,
  onCreateRoom,
  onJoinRoom,
  onLogin,
  onReorderRooms,
  onRequestRemoveRoom,
}: RoomsPageProps) {
  const [stats, setStats] = useState<Record<string, RoomStats | 'error'>>({})

  // 방 구성(개수·id 집합)이 바뀔 때만 멤버 수·장소 수를 다시 불러온다 — 순서 변경만으로는 다시 부르지 않는다
  const statsKey = useMemo(
    () =>
      rooms
        .map((room) => room.id)
        .slice()
        .sort()
        .join(','),
    [rooms],
  )

  useEffect(() => {
    if (!isLoggedIn || !statsKey) {
      setStats({})
      return
    }
    let cancelled = false
    const roomIds = statsKey.split(',')
    Promise.allSettled(roomIds.map((id) => fetchRoomStats(id))).then((results) => {
      if (cancelled) return
      const next: Record<string, RoomStats | 'error'> = {}
      results.forEach((result, index) => {
        next[roomIds[index]] = result.status === 'fulfilled' ? result.value : 'error'
      })
      setStats(next)
    })
    return () => {
      cancelled = true
    }
  }, [statsKey, isLoggedIn])

  // ---------------- 스와이프로 삭제/나가기 버튼 열기 ----------------
  const [openSwipeId, setOpenSwipeId] = useState<string | null>(null)
  const [swipeDrag, setSwipeDrag] = useState<{ id: string; offset: number } | null>(null)

  // ---------------- 꾹 눌러 위아래 순서 변경 ----------------
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [orderOverride, setOrderOverride] = useState<string[] | null>(null)

  const itemRefs = useRef<Map<string, HTMLLIElement>>(new Map())
  const gestureRef = useRef<SwipeGesture | null>(null)
  const dragRef = useRef<ReorderDrag | null>(null)
  const flipRef = useRef<FlipState | null>(null)
  const suppressClickUntilRef = useRef(0)
  const orderedIdsRef = useRef<string[]>([])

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
    // 드래그 중 새로 생긴 방이 있으면 뒤에 붙인다
    for (const room of rooms) {
      if (byId.has(room.id)) result.push(room)
    }
    return result
  }, [rooms, orderOverride])

  orderedIdsRef.current = orderedRooms.map((room) => room.id)

  // 순서가 바뀐 뒤(FLIP) 카드들을 제자리로 부드럽게 옮긴다 — 끌고 있는 카드는 손가락을 따라오게 한다
  useLayoutEffect(() => {
    const flip = flipRef.current
    if (!flip) return
    flipRef.current = null
    const drag = dragRef.current
    itemRefs.current.forEach((el, id) => {
      const top = el.offsetTop
      const prevTop = flip.prevTops.get(id)
      if (drag && id === drag.roomId) {
        // fingerY(뷰포트 기준)를 카드의 offsetTop 과 같은 offsetParent 기준 좌표로 바꾼 뒤 이동량을 계산한다
        const parentTop = el.offsetParent instanceof HTMLElement ? el.offsetParent.getBoundingClientRect().top : 0
        const targetTop = flip.fingerY - parentTop - flip.grabOffsetY
        el.style.transition = 'none'
        el.style.transform = `translate3d(0, ${targetTop - top}px, 0) scale(1.02)`
      } else if (prevTop !== undefined && Math.abs(prevTop - top) > 0.5) {
        el.style.transition = 'none'
        el.style.transform = `translate3d(0, ${prevTop - top}px, 0)`
        requestAnimationFrame(() => {
          el.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)'
          el.style.transform = ''
        })
      }
    })
  }, [orderOverride])

  /** 다른 곳을 누르거나 방이 사라지면 열려 있던 스와이프를 닫는다 */
  useEffect(() => {
    if (!openSwipeId) return
    const onDocPointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null
      const li = itemRefs.current.get(openSwipeId)
      if (li && target && li.contains(target)) return
      setOpenSwipeId(null)
    }
    document.addEventListener('pointerdown', onDocPointerDown)
    return () => document.removeEventListener('pointerdown', onDocPointerDown)
  }, [openSwipeId])

  useEffect(() => {
    if (openSwipeId && !rooms.some((room) => room.id === openSwipeId)) setOpenSwipeId(null)
  }, [rooms, openSwipeId])

  // 언마운트 시 남은 타이머·드래그 리스너 정리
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

  const clearGestureTimer = (gesture: SwipeGesture) => {
    if (gesture.timer) {
      window.clearTimeout(gesture.timer)
      gesture.timer = 0
    }
  }

  const cleanupGesture = useCallback((gesture: SwipeGesture) => {
    if (gesture.timer) {
      window.clearTimeout(gesture.timer)
      gesture.timer = 0
    }
    window.removeEventListener('pointermove', gesture.onMove)
    window.removeEventListener('pointerup', gesture.onEnd)
    window.removeEventListener('pointercancel', gesture.onEnd)
    if (gestureRef.current === gesture) gestureRef.current = null
  }, [])

  const swapReorder = useCallback(
    (drag: ReorderDrag, from: number, to: number, fingerY: number) => {
      const prevTops = new Map<string, number>()
      itemRefs.current.forEach((el, id) => prevTops.set(id, el.offsetTop))
      const next = drag.order.slice()
      const [moved] = next.splice(from, 1)
      if (moved !== drag.roomId) return
      next.splice(to, 0, moved)
      drag.order = next
      drag.cooldownUntil = performance.now() + SWAP_COOLDOWN_MS
      flipRef.current = { prevTops, fingerY, grabOffsetY: drag.grabOffsetY }
      setOrderOverride(next)
      onReorderRooms(next)
    },
    [onReorderRooms],
  )

  const handleReorderMove = useCallback(
    (ev: PointerEvent) => {
      const drag = dragRef.current
      if (!drag || ev.pointerId !== drag.pointerId) return
      if (ev.cancelable) ev.preventDefault()
      drag.lastClientY = ev.clientY
      const el = itemRefs.current.get(drag.roomId)
      if (!el) return
      // ev.clientY 는 뷰포트 기준, el.offsetTop 은 offsetParent 기준 — 같은 좌표계로 맞춰야 제자리에서 손가락을 따라온다
      const parentTop = el.offsetParent instanceof HTMLElement ? el.offsetParent.getBoundingClientRect().top : 0
      const contentY = ev.clientY - parentTop
      const targetTop = contentY - drag.grabOffsetY
      el.style.transition = 'none'
      el.style.transform = `translate3d(0, ${targetTop - el.offsetTop}px, 0) scale(1.02)`
      if (performance.now() < drag.cooldownUntil) return
      const order = drag.order
      const idx = order.indexOf(drag.roomId)
      const center = targetTop + el.offsetHeight / 2
      if (idx > 0) {
        const prevEl = itemRefs.current.get(order[idx - 1])
        if (prevEl && center < prevEl.offsetTop + prevEl.offsetHeight / 2) {
          swapReorder(drag, idx, idx - 1, ev.clientY)
          return
        }
      }
      if (idx < order.length - 1) {
        const nextEl = itemRefs.current.get(order[idx + 1])
        if (nextEl && center > nextEl.offsetTop + nextEl.offsetHeight / 2) {
          swapReorder(drag, idx, idx + 1, ev.clientY)
        }
      }
    },
    [swapReorder],
  )

  const beginReorder = useCallback(
    (roomId: string, gesture: SwipeGesture, clientY: number) => {
      const el = itemRefs.current.get(roomId)
      if (!el) return
      const parentTop = el.offsetParent instanceof HTMLElement ? el.offsetParent.getBoundingClientRect().top : 0
      const order = orderedIdsRef.current.slice()
      dragRef.current = {
        roomId,
        pointerId: gesture.pointerId,
        grabOffsetY: clientY - parentTop - el.offsetTop,
        lastClientY: clientY,
        order,
        cooldownUntil: 0,
      }
      gesture.mode = 'reorder'
      gesture.offset = gesture.baseOffset
      setOpenSwipeId(null)
      setSwipeDrag(null)
      setOrderOverride(order)
      setDraggingId(roomId)
      suppressClickUntilRef.current = Date.now() + 800
      document.body.classList.add('cp-room-dragging')
      window.addEventListener('touchmove', blockTouchMove, { passive: false })
      el.style.transition = 'none'
      el.style.transform = 'translate3d(0, 0, 0) scale(1.02)'
      if (typeof navigator.vibrate === 'function') navigator.vibrate(8)
    },
    [],
  )

  const finishReorder = useCallback(() => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    window.removeEventListener('touchmove', blockTouchMove)
    document.body.classList.remove('cp-room-dragging')
    const el = itemRefs.current.get(drag.roomId)
    if (el) {
      el.style.transition = 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)'
      el.style.transform = ''
    }
    // 다른 카드들의 남은 FLIP 애니메이션이 끝난 뒤 인라인 스타일을 정리한다
    window.setTimeout(() => {
      if (dragRef.current) return
      itemRefs.current.forEach((node) => {
        node.style.transition = ''
        node.style.transform = ''
      })
    }, 220)
    const finalOrder = drag.order
    setDraggingId(null)
    setOrderOverride(null)
    onReorderRooms(finalOrder)
    suppressClickUntilRef.current = Date.now() + 350
    if (typeof navigator.vibrate === 'function') navigator.vibrate(4)
  }, [onReorderRooms])

  const updateSwipe = (gesture: SwipeGesture, clientX: number) => {
    let offset = gesture.baseOffset + (clientX - gesture.startX)
    if (offset > 0) offset *= 0.2
    else if (offset < -SWIPE_ACTION_WIDTH) offset = -SWIPE_ACTION_WIDTH + (offset + SWIPE_ACTION_WIDTH) * 0.15
    gesture.offset = offset
    setSwipeDrag({ id: gesture.roomId, offset })
  }

  const onRowPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, room: Room) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (dragRef.current) return
    const pointerId = e.pointerId
    const startX = e.clientX
    const startY = e.clientY
    if (openSwipeId && openSwipeId !== room.id) setOpenSwipeId(null)
    const baseOffset = openSwipeId === room.id ? -SWIPE_ACTION_WIDTH : 0
    const gesture: SwipeGesture = {
      pointerId,
      roomId: room.id,
      startX,
      startY,
      baseOffset,
      offset: baseOffset,
      mode: 'pending',
      timer: 0,
      onMove: () => {},
      onEnd: () => {},
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || gestureRef.current !== gesture) return
      if (gesture.mode === 'reorder') {
        handleReorderMove(ev)
        return
      }
      if (gesture.mode === 'scroll') return
      if (gesture.mode === 'swipe') {
        if (ev.cancelable) ev.preventDefault()
        updateSwipe(gesture, ev.clientX)
        return
      }
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) clearGestureTimer(gesture)
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_SLOP) return
      // 가로 이동이 세로 이동보다 뚜렷하게 우세할 때만 스와이프 — 세로 스크롤과 충돌하지 않는다
      if (Math.abs(dx) > Math.abs(dy) * 1.15) {
        gesture.mode = 'swipe'
        suppressClickUntilRef.current = Date.now() + 500
        updateSwipe(gesture, ev.clientX)
      } else {
        gesture.mode = 'scroll'
      }
    }

    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || gestureRef.current !== gesture) return
      cleanupGesture(gesture)
      if (gesture.mode === 'reorder') {
        finishReorder()
        return
      }
      if (gesture.mode === 'swipe') {
        const shouldOpen = gesture.offset < -SWIPE_ACTION_WIDTH * 0.42
        setSwipeDrag(null)
        setOpenSwipeId(shouldOpen ? gesture.roomId : null)
        suppressClickUntilRef.current = Date.now() + 320
      }
    }

    gesture.onMove = onMove
    gesture.onEnd = onEnd
    gestureRef.current = gesture
    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
    gesture.timer = window.setTimeout(() => {
      if (gestureRef.current !== gesture || gesture.mode !== 'pending') return
      gesture.timer = 0
      beginReorder(room.id, gesture, startY)
    }, LONG_PRESS_MS)
  }

  const handleRowClick = (room: Room) => {
    if (Date.now() < suppressClickUntilRef.current) return
    if (openSwipeId === room.id) {
      setOpenSwipeId(null)
      return
    }
    onSelectRoom(room.id)
  }

  return (
    <section className="rooms-page" aria-label="공유방" data-testid="rooms-page">
      <div className="page-hero">
        <h2 className="page-hero-title">공유방</h2>
        <p className="page-hero-sub">모임별로 장소를 함께 담고 봐요</p>
      </div>

      {activeRoomId ? (
        <div className="rooms-current rooms-current--room" data-testid="rooms-current-room">
          <div className="rooms-current-text">
            <strong>지금 「{activeRoom?.emoji || '👥'} {activeRoom?.name || '공유방'}」 공유방을 보고 있어요</strong>
            <span>내 장소로 돌아가면 개인 장소만 따로 볼 수 있어요.</span>
          </div>
          <button
            type="button"
            className="btn btn-key btn-sm rooms-go-home-btn"
            onClick={onGoHome}
            data-testid="rooms-go-home"
          >
            <HomeIcon size={14} />
            내 장소로 돌아가기
          </button>
        </div>
      ) : (
        <div className="rooms-current rooms-current--home" data-testid="rooms-current-home">
          <span className="rooms-current-icon" aria-hidden="true">
            <HomeIcon size={16} />
          </span>
          <div className="rooms-current-text">
            <strong>지금은 내 장소를 보고 있어요</strong>
            <span>공유방에 들어가 있어도 아래 목록이나 「내 장소로 돌아가기」로 언제든 돌아올 수 있어요.</span>
          </div>
        </div>
      )}

      {!isSupabaseConfigured ? (
        <div className="empty-card">
          <h3 className="empty-title">공유방을 쓸 수 없어요</h3>
          <p className="empty-desc">클라우드 연결 설정이 되어 있지 않아요. 이 기기 저장소로 계속 사용할 수 있어요.</p>
        </div>
      ) : !isLoggedIn ? (
        <div className="empty-card">
          <div className="empty-icon" aria-hidden="true">
            <PeopleIcon size={26} />
          </div>
          <h3 className="empty-title">로그인하고 공유방을 만들어 보세요</h3>
          <p className="empty-desc">가족·친구와 초대 링크로 장소를 함께 담고 볼 수 있어요.</p>
          <div className="empty-actions">
            <button type="button" className="btn btn-key" onClick={onLogin} data-testid="rooms-login-btn">
              로그인
            </button>
          </div>
        </div>
      ) : (
        <>
          {rooms.length > 0 ? (
            <>
              <ul className="room-list" aria-label="내 공유방 목록" data-testid="room-list">
                {orderedRooms.map((room) => {
                  const stat = stats[room.id]
                  const isCurrent = room.id === activeRoomId
                  const owner = isRoomOwner(room, currentUserId)
                  const isSwiping = swipeDrag?.id === room.id
                  const isSwipeOpen = openSwipeId === room.id
                  const isSwiped = isSwipeOpen || isSwiping
                  const isDragging = draggingId === room.id
                  let offset = 0
                  if (isSwiping && swipeDrag) offset = swipeDrag.offset
                  else if (isSwipeOpen) offset = -SWIPE_ACTION_WIDTH
                  const rowStyle =
                    offset !== 0
                      ? {
                          transform: `translate3d(${Math.round(offset)}px, 0, 0)`,
                          transition: isSwiping ? 'none' : 'transform 200ms cubic-bezier(0.22, 0.8, 0.36, 1)',
                        }
                      : undefined
                  let statText = '멤버·장소 불러오는 중…'
                  if (stat === 'error') statText = '멤버·장소 수를 불러오지 못했어요'
                  else if (stat) statText = `멤버 ${stat.members}명 · 장소 ${stat.places}곳`
                  return (
                    <li
                      key={room.id}
                      ref={(el) => {
                        if (el) itemRefs.current.set(room.id, el)
                        else itemRefs.current.delete(room.id)
                      }}
                      className={[
                        'room-list-item',
                        isDragging ? 'is-dragging' : '',
                        isSwiped ? 'is-swiped' : '',
                        isSwipeOpen ? 'is-open' : '',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      data-room-id={room.id}
                      data-swiped={isSwiped ? 'true' : 'false'}
                      data-dragging={isDragging ? 'true' : 'false'}
                      data-testid={`room-item-${room.id}`}
                    >
                      <button
                        type="button"
                        className="room-swipe-action"
                        aria-label={owner ? `${room.name} 공유방 삭제` : `${room.name} 공유방에서 나가기`}
                        data-testid={`room-swipe-action-${room.id}`}
                        tabIndex={isSwiped ? 0 : -1}
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpenSwipeId(null)
                          setSwipeDrag(null)
                          onRequestRemoveRoom(room)
                        }}
                      >
                        <TrashIcon size={17} strokeWidth={2} />
                        <span className="room-swipe-action-label">{owner ? '삭제' : '나가기'}</span>
                      </button>
                      <button
                        type="button"
                        className={`room-row${isCurrent ? ' is-current' : ''}${isSwiping ? ' is-swiping' : ''}`}
                        style={rowStyle}
                        onPointerDown={(e) => onRowPointerDown(e, room)}
                        onClick={() => handleRowClick(room)}
                        onContextMenu={(e) => e.preventDefault()}
                        data-testid={`room-row-${room.id}`}
                        aria-label={`${room.name} 공유방 열기`}
                      >
                        <span className="room-row-emoji" aria-hidden="true">
                          {room.emoji || '👥'}
                        </span>
                        <span className="room-row-text">
                          <strong className="room-row-name">
                            {room.name}
                            {isCurrent && <span className="room-row-badge">보는 중</span>}
                          </strong>
                          <span className="room-row-meta">{statText}</span>
                        </span>
                        <ChevronRightIcon size={16} className="room-row-arrow" />
                      </button>
                    </li>
                  )
                })}
              </ul>
              <p className="rooms-gesture-hint">
                방을 왼쪽으로 밀면 삭제·나가기, 꾹 누른 채 위아래로 끌면 순서를 바꿀 수 있어요.
              </p>
            </>
          ) : (
            <div className="rooms-empty" data-testid="rooms-empty">
              <p className="rooms-empty-title">아직 참여 중인 공유방이 없어요</p>
              <p className="rooms-empty-desc">방을 만들거나 친구에게 받은 초대 코드로 참여해 보세요.</p>
            </div>
          )}

          <div className="rooms-actions">
            <button
              type="button"
              className="rooms-action-btn rooms-action-btn--primary"
              onClick={onCreateRoom}
              data-testid="rooms-create-btn"
            >
              <PlusIcon size={16} strokeWidth={2.2} />
              방 만들기
            </button>
            <button
              type="button"
              className="rooms-action-btn"
              onClick={onJoinRoom}
              data-testid="rooms-join-btn"
            >
              초대코드 입력
            </button>
          </div>

          <p className="rooms-home-hint">
            공유방을 누르면 그 방의 장소를 이 공유방 메뉴 안에서 보여 드려요. 방 화면 왼쪽 위 「공유방」 버튼으로 언제든 목록으로
            돌아올 수 있고, 하단 「모아보기」를 누르면 내 장소만 보여 드려요.
          </p>
        </>
      )}
    </section>
  )
}
