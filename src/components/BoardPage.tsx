import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { Place, PlaceStatus, ViewMode, VoteKind } from '../types'
import { EMPTY_VOTE_STATS } from '../lib/votes'
import type { VoteStats } from '../lib/votes'
import { loadViewMode, saveViewMode } from '../lib/storage'
import { inferRegionFromAddress } from '../lib/kakao'
import {
  describeGeolocationError,
  getCurrentPosition,
  hasCoords,
  haversineMeters,
} from '../lib/geo'
import type { LatLng } from '../lib/geo'
import { PLACE_SEARCH_PLACEHOLDER, matchesPlaceSearch } from '../lib/search'
import { normalizeTags, orderTags } from '../lib/tags'
import { PlaceCard } from './PlaceCard'
import { PlaceListItem } from './PlaceListItem'
import { PlaceAlbumItem } from './PlaceAlbumItem'
import {
  AlbumViewIcon,
  CameraIcon,
  CardViewIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  CourseIcon,
  DiceIcon,
  DownloadIcon,
  FilterIcon,
  InboxIcon,
  ListViewIcon,
  PeopleIcon,
  PinIcon,
  ResetIcon,
  SearchIcon,
  TagIcon,
} from './Icons'

interface BoardPageProps {
  places: Place[]
  onToggleVisited: (id: string) => void
  /** 카드·행·타일을 누르면 상세 보기 모달(PlaceDetailModal) 열기 */
  onOpenDetail: (place: Place) => void
  onAdd: () => void
  onDeletePlace?: (id: string) => void
  onReorderPlaces?: (orderedIds: string[]) => void
  /** 보기·필터·상태 탭을 바꿀 때 가볼 곳 위 / 다녀온 곳 아래로 순서를 한 번 정리해 달라는 요청 */
  onNormalizeOrder?: () => void
  /** 꾹 누르기 편집 모드 진입/종료를 App 에 알려 플로팅 + 버튼을 숨기거나 되돌린다 */
  onEditingChange?: (editing: boolean) => void
  /** 방문 상태 필터 — 하단 탭바의 「가볼 곳」과 함께 쓰도록 App 에서 관리한다 */
  statusFilter: StatusFilter
  onStatusFilterChange: (value: StatusFilter) => void
  /** 가까운 순 정렬 안내 등 모달 밖 토스트 */
  onNotify?: (message: string) => void
  /** 모아보기 상단 공유방 전환 바 (App 이 RoomBar 를 넘겨준다) */
  roomBar?: ReactNode
  /** 지금 보고 있는 공유방 — 있으면 빈 화면·안내 문구가 공유방 맥락으로 바뀐다 */
  roomContext?: { name: string; emoji: string } | null
  /** 공유방 장소별 투표 집계 (없으면 내 장소 → 투표 UI · 인기순 숨김) */
  voteStats?: Map<string, VoteStats> | null
  /** 공유방 장소 투표 토글 — 같은 버튼을 다시 누르면 취소 */
  onVote?: (placeId: string, vote: VoteKind) => void
  /** 히어로 `나들이 코스` 버튼 — App 의 코스 모달을 연다 */
  onOpenCourses?: () => void
  /** 히어로 `🎲 룰렛` 버튼 — App 의 조건 맞춤 오늘 어디 갈까? 룰렛 모달을 연다 */
  onOpenRoulette?: () => void
  /** 방문(VISIT) 영역 `발자국 포스터` — App 의 발자국 포스터 모달을 연다 */
  onOpenFootprint?: () => void
  /** 공유방 맥락일 때 히어로에 `초대·멤버` 버튼을 보여 주고, 누르면 App 의 방 정보·초대 모달(openRoomModal('info'))을 연다 */
  onOpenRoomInfo?: () => void
  /** 공유방 맥락일 때 빈 화면에서 `내 장소 가져오기` 보조 버튼으로 연결한다 */
  onImportFromMyPlaces?: () => void
}

export type StatusFilter = 'all' | PlaceStatus

/** 꾹 누르기(롱프레스)로 편집 모드에 들어가기까지 기다리는 시간 */
const LONG_PRESS_MS = 480
/** 이 거리(px) 이상 움직이면 스크롤·드래그로 보고 롱프레스를 취소 */
const LONG_PRESS_MOVE_TOLERANCE = 8
/** 드래그 중 화면 가장자리 자동 스크롤 영역·속도 */
const DRAG_EDGE_SCROLL_ZONE = 84
const DRAG_EDGE_SCROLL_STEP = 12
/** 한 번 순서를 바꾼 뒤 FLIP 이동(220ms)이 끝날 때까지 추가 교환을 막는 쿨다운(ms) */
const SWAP_COOLDOWN_MS = 260
/** 대상 카드 영역 안쪽(가로·세로 20%~80%)에 들어왔을 때만 교환 — 경계선에서의 왕복(핑퐁) 방지 */
const SWAP_EDGE_MARGIN = 0.2
/** 자리가 바뀐 다른 카드의 FLIP 이동 애니메이션 시간(ms) */
const FLIP_DURATION_MS = 220
/** 1열(리스트)에서 드래그 행의 가로 흔들림 허용 범위(px) */
const MOBILE_DRAG_X_LIMIT = 18

/** 모아보기 보기 방식 메뉴 — [값, 라벨] (아이콘은 얇은 라인 SVG 로 그린다) */
const VIEW_OPTIONS: [ViewMode, string][] = [
  ['card', '카드'],
  ['list', '리스트'],
  ['album', '앨범'],
]

/** 보기 방식 라벨 — 버튼 aria-label·title 에 쓴다 */
function viewModeLabel(mode: ViewMode): string {
  return VIEW_OPTIONS.find(([value]) => value === mode)?.[1] ?? '카드'
}

function ViewModeIcon({ mode }: { mode: ViewMode }) {
  if (mode === 'list') return <ListViewIcon />
  if (mode === 'album') return <AlbumViewIcon />
  return <CardViewIcon />
}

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
  /** 이 시각(performance.now)까지는 추가 교환을 하지 않는다 */
  cooldownUntil: number
  /** 1열(리스트)일 때만 가로 이동을 ±MOBILE_DRAG_X_LIMIT px로 제한 */
  clampX: boolean
  onMove: (ev: PointerEvent) => void
  onEnd: (ev: PointerEvent) => void
}

interface Box {
  left: number
  top: number
  width: number
  height: number
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko'))
}

/** 저장된 region(짧은 지역명 또는 상세 주소)에서 배지·필터용 짧은 지역명을 얻습니다. */
function regionLabel(region: string): string {
  return (inferRegionFromAddress(region) || region).trim()
}

/**
 * transform·애니메이션에 영향을 받지 않는 레이아웃 슬롯 좌표(뷰포트 기준).
 * offsetLeft/offsetTop/offsetWidth/offsetHeight 는 회전(cp-jiggle)·FLIP 이동 중에도 레이아웃 자리를 그대로 준다.
 */
function getLayoutBox(el: HTMLElement): Box {
  const parent = el.offsetParent instanceof HTMLElement ? el.offsetParent : null
  let left = el.offsetLeft
  let top = el.offsetTop
  if (parent) {
    const parentRect = parent.getBoundingClientRect()
    left = parentRect.left + parent.clientLeft + el.offsetLeft
    top = parentRect.top + parent.clientTop + el.offsetTop
  }
  return { left, top, width: el.offsetWidth, height: el.offsetHeight }
}

/** 그리드의 현재 열 수 (computed grid-template-columns 의 트랙 수). flex(리스트) 등 그리드가 아니면 1열로 본다 */
function getGridColumnCount(grid: HTMLElement): number {
  const cs = window.getComputedStyle(grid)
  if (cs.display !== 'grid' && cs.display !== 'inline-grid') return 1
  const template = cs.gridTemplateColumns
  if (!template || template === 'none') return 1
  return template.trim().split(/\s+/).filter(Boolean).length
}

/**
 * 실제 열 수가 1열일 때만(리스트 보기) 드래그 행의 가로 흔들림을 ±18px 로 억제한다.
 * 카드(2~4열)·앨범(3~5열) 보기에서는 모바일 폭이라도 가로 이동을 막지 않아 옆 열로 자연스럽게 끌 수 있다.
 */
function shouldClampDragX(grid: HTMLElement | null): boolean {
  return grid ? getGridColumnCount(grid) <= 1 : false
}

export function BoardPage({
  places,
  onToggleVisited,
  onOpenDetail,
  onAdd,
  onDeletePlace,
  onReorderPlaces,
  onNormalizeOrder,
  onEditingChange,
  statusFilter,
  onStatusFilterChange,
  onNotify,
  roomBar,
  roomContext = null,
  voteStats = null,
  onVote,
  onOpenCourses,
  onOpenRoulette,
  onOpenFootprint,
  onOpenRoomInfo,
  onImportFromMyPlaces,
}: BoardPageProps) {
  const [regionFilter, setRegionFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  // 실용 태그 필터 — 고른 태그를 모두 가진 장소만 (여러 개 선택 가능)
  const [tagFilters, setTagFilters] = useState<string[]>([])
  const [search, setSearch] = useState('')
  // 🎛️ 필터 패널(상태 칩·지역·카테고리·가까운 순) 접기/펼치기 — 기본은 접힘(초미니멀 상단)
  const [filterOpen, setFilterOpen] = useState(false)
  // 🔍 검색 입력칸 접기/펼치기 — 기본은 접힘. 검색어가 있으면 접혀 있어도 🔍 버튼에 코랄 활성 표시가 남는다
  const [searchOpen, setSearchOpen] = useState(false)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  // 마지막으로 고른 보기 방식(카드·리스트·앨범) — localStorage(coco_place_view_v1)에 저장해 새로고침 후에도 유지
  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode())
  // 보기 방식 세로 메뉴(팝오버) — 보기 아이콘 버튼을 누르면 열리고, 항목 선택·바깥 클릭·Escape 로 닫힌다
  const [viewMenuOpen, setViewMenuOpen] = useState(false)
  const viewMenuRef = useRef<HTMLDivElement | null>(null)
  const viewMenuBtnRef = useRef<HTMLButtonElement | null>(null)
  // 📍 가까운 순 — 기본 OFF(내 순서). 켜면 현재 위치 기준 Haversine 거리순 + 거리 배지
  const [nearbyOn, setNearbyOn] = useState(false)
  // 👍 인기순 — 공유방 장소를 `가고 싶어요` 표 많은 순으로 정렬 (가까운 순과 서로 배타)
  const [popularOn, setPopularOn] = useState(false)
  const [nearbyPos, setNearbyPos] = useState<LatLng | null>(null)
  const [nearbyBusy, setNearbyBusy] = useState(false)
  const nearbyOnRef = useRef(nearbyOn)
  nearbyOnRef.current = nearbyOn

  const [editMode, setEditMode] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<Place | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)

  // 편집 모드 상태를 App 에 알린다 — 편집 중에는 우측 하단 플로팅 + 버튼을 숨기고, 편집 종료·화면 이탈 시 되돌린다
  useEffect(() => {
    onEditingChange?.(editMode)
    return () => {
      if (editMode) onEditingChange?.(false)
    }
  }, [editMode, onEditingChange])

  const cardRefs = useRef<Map<string, HTMLElement>>(new Map())
  const longPressRef = useRef<LongPressState | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const rafRef = useRef<number | null>(null)
  const prevSlotsRef = useRef<Map<string, Box> | null>(null)
  const flipAnimsRef = useRef<Map<string, Animation>>(new Map())

  useEffect(() => {
    saveViewMode(viewMode)
  }, [viewMode])

  // 🔍 버튼으로 검색 입력칸이 펼쳐지면 바로 포커스한다.
  // 클릭 처리와 같은 태스크 안에서 실행되는 useLayoutEffect 라야 모바일(iOS)에서도 키보드가 바로 올라온다.
  useLayoutEffect(() => {
    if (searchOpen) searchInputRef.current?.focus()
  }, [searchOpen])

  // 보기 방식 세로 메뉴: 바깥 클릭(pointerdown)·Escape 로 닫는다. Escape 시 포커스를 보기 버튼으로 돌려놓는다
  useEffect(() => {
    if (!viewMenuOpen) return
    const onPointerDown = (e: PointerEvent) => {
      const root = viewMenuRef.current
      if (root && e.target instanceof Node && !root.contains(e.target)) setViewMenuOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setViewMenuOpen(false)
      viewMenuBtnRef.current?.focus()
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [viewMenuOpen])

  const placesRef = useRef(places)
  placesRef.current = places
  const onReorderRef = useRef(onReorderPlaces)
  onReorderRef.current = onReorderPlaces

  const regions = useMemo(() => uniqueSorted(places.map((p) => regionLabel(p.region))), [places])
  const categories = useMemo(() => uniqueSorted(places.map((p) => p.category)), [places])
  // 필터에 보여 줄 태그 — 지금 장소들에 붙어 있는 실용 태그만 (프리셋 순서 우선)
  const availableTags = useMemo(() => {
    const set = new Set<string>()
    places.forEach((p) => normalizeTags(p.tags).forEach((t) => set.add(t)))
    return orderTags(Array.from(set))
  }, [places])

  const counts = useMemo(
    () => ({
      all: places.length,
      visited: places.filter((p) => p.status === 'visited').length,
      wish: places.filter((p) => p.status === 'wish').length,
    }),
    [places],
  )

  // 표시 순서는 places 배열 순서 그대로 — 원탭 ✓ 토글 때 카드가 즉시 점프하지 않도록 매 렌더마다 강제 재정렬하지 않는다.
  // 가볼 곳 위 / 다녀온 곳 아래 정리는 초기 로드·탭/필터/보기 전환·모달 저장 시에만 한다.
  const filtered = useMemo(() => {
    return places.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false
      if (regionFilter !== 'all' && regionLabel(p.region) !== regionFilter) return false
      if (categoryFilter !== 'all' && p.category !== categoryFilter) return false
      if (tagFilters.length > 0) {
        const tags = normalizeTags(p.tags)
        if (!tagFilters.every((tag) => tags.includes(tag))) return false
      }
      if (search.trim() && !matchesPlaceSearch(p, search)) return false
      return true
    })
  }, [places, statusFilter, regionFilter, categoryFilter, tagFilters, search])

  // 📍 가까운 순이 켜져 있으면: 상태 그룹(가볼 곳 위 / 다녀온 곳 아래) 안에서 가까운 순으로,
  // 좌표가 없는 장소는 같은 그룹의 맨 뒤로 보낸다. 끄면 기존 내 순서 그대로.
  // 👍 인기순이 켜져 있으면(공유방): `가고 싶어요` 표 많은 순 → 패스 적은 순 → 원래 순서.
  const displayed = useMemo(() => {
    if (popularOn && voteStats) {
      const rows = filtered.map((p, idx) => {
        const stats = voteStats.get(p.id)
        return { p, idx, want: stats?.want ?? 0, pass: stats?.pass ?? 0 }
      })
      rows.sort((a, b) => b.want - a.want || a.pass - b.pass || a.idx - b.idx)
      return rows.map((r) => r.p)
    }
    if (!nearbyOn || !nearbyPos) return filtered
    const rows = filtered.map((p, idx) => ({
      p,
      idx,
      dist: hasCoords(p) ? haversineMeters(nearbyPos, { lat: p.lat, lng: p.lng }) : Number.POSITIVE_INFINITY,
    }))
    rows.sort((a, b) => {
      const sa = a.p.status === 'visited' ? 1 : 0
      const sb = b.p.status === 'visited' ? 1 : 0
      if (sa !== sb) return sa - sb
      if (a.dist !== b.dist) return a.dist < b.dist ? -1 : 1
      return a.idx - b.idx
    })
    return rows.map((r) => r.p)
  }, [filtered, nearbyOn, nearbyPos, popularOn, voteStats])

  // 공유방을 나가 내 장소로 돌아가면 인기순은 자동으로 꺼진다
  useEffect(() => {
    if (!voteStats && popularOn) setPopularOn(false)
  }, [voteStats, popularOn])

  // 장소 id → 내 위치에서의 거리(m). 가까운 순이 꺼져 있으면 빈 맵(배지 미표시)
  const distanceById = useMemo(() => {
    const map = new Map<string, number>()
    if (!nearbyOn || !nearbyPos) return map
    for (const p of filtered) {
      if (hasCoords(p)) map.set(p.id, haversineMeters(nearbyPos, { lat: p.lat, lng: p.lng }))
    }
    return map
  }, [filtered, nearbyOn, nearbyPos])

  const isFullView =
    statusFilter === 'all' &&
    regionFilter === 'all' &&
    categoryFilter === 'all' &&
    tagFilters.length === 0 &&
    !search.trim()
  /** 순서 변경(드래그)은 필터/검색이 없는 전체 보기일 때만 — 정렬(가까운 순·인기순) 중에는 꺼둔다 */
  const canReorder = isFullView && !nearbyOn && !popularOn

  /** 👍 인기순 토글 — 가까운 순과 서로 배타 */
  const handlePopularToggle = () => {
    const next = !popularOn
    setPopularOn(next)
    if (next) {
      setNearbyOn(false)
      setNearbyPos(null)
    }
  }

  /** 📍 가까운 순 토글 — 켤 때 현재 위치를 한 번 받아온다 */
  const handleNearbyToggle = () => {
    if (nearbyBusy) return
    if (nearbyOn) {
      setNearbyOn(false)
      setNearbyPos(null)
      onNotify?.('가까운 순 정렬을 껐어요 — 내 순서로 돌아왔어요')
      return
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      onNotify?.('이 기기에서는 위치 기능을 쓸 수 없어요')
      return
    }
    setNearbyBusy(true)
    getCurrentPosition()
      .then((pos) => {
        setNearbyPos(pos)
        setPopularOn(false)
        setNearbyOn(true)
        onNotify?.('현재 위치 기준 가까운 순으로 정렬했어요')
      })
      .catch((err) => {
        setNearbyOn(false)
        setNearbyPos(null)
        onNotify?.(describeGeolocationError(err))
      })
      .finally(() => setNearbyBusy(false))
  }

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

  /** 새 FLIP 을 시작하기 전에 돌고 있던 FLIP 애니메이션을 모두 취소해 겹침·튀는 현상을 막는다 */
  const cancelFlipAnimations = useCallback(() => {
    flipAnimsRef.current.forEach((anim) => {
      try {
        anim.cancel()
      } catch {
        // 이미 끝난 애니메이션 등은 무시
      }
    })
    flipAnimsRef.current.clear()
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
      if (nearbyOnRef.current) {
        onNotify?.('가까운 순 정렬 중에는 순서 변경이 꺼져 있어요')
      }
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
    // offsetLeft/offsetTop 은 transform·애니메이션의 영향을 받지 않는 레이아웃 슬롯 위치
    const slot = getLayoutBox(el)
    drag.tx = clientX - drag.grabOffsetX - slot.left
    drag.ty = clientY - drag.grabOffsetY - slot.top
    if (drag.clampX) {
      // 모바일·1열 그리드: 손가락이 살짝 좌우로 흔들려도 카드가 크게 출렁이지 않게 가로 이동을 제한
      drag.tx = Math.max(-MOBILE_DRAG_X_LIMIT, Math.min(MOBILE_DRAG_X_LIMIT, drag.tx))
    }
    el.style.transform = `translate3d(${drag.tx}px, ${drag.ty}px, 0) scale(1.03)`
  }

  const captureCardSlots = () => {
    const slots = new Map<string, Box>()
    cardRefs.current.forEach((el, id) => {
      slots.set(id, getLayoutBox(el))
    })
    return slots
  }

  /**
   * 드래그 카드 중심(cx, cy)이 대상 카드의 안쪽(가장자리 20% 여유를 둔 20%~80% 중앙 영역)에
   * 실제로 들어온 카드 중 가장 가까운 카드를 찾는다. 경계선을 스치기만 하면 바뀌지 않는다.
   */
  const findTargetAt = (dragId: string, cx: number, cy: number): string | null => {
    let targetId: string | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    cardRefs.current.forEach((el, id) => {
      if (id === dragId) return
      const box = getLayoutBox(el)
      const marginX = box.width * SWAP_EDGE_MARGIN
      const marginY = box.height * SWAP_EDGE_MARGIN
      if (cx < box.left + marginX || cx > box.left + box.width - marginX) return
      if (cy < box.top + marginY || cy > box.top + box.height - marginY) return
      const dx = cx - (box.left + box.width / 2)
      const dy = cy - (box.top + box.height / 2)
      const distance = dx * dx + dy * dy
      if (distance < bestDistance) {
        bestDistance = distance
        targetId = id
      }
    })
    return targetId
  }

  const maybeReorderAt = (drag: DragState, clientX: number, clientY: number) => {
    const now = performance.now()
    // 교환 직후 FLIP 이동이 끝날 때까지(260ms)는 추가 교환을 잠근다
    if (now < drag.cooldownUntil) return
    const el = drag.el
    // 드래그 카드의 논리적 중심 — 모바일 가로 클램프와 별개로 손가락을 따라간다
    const centerX = clientX - drag.grabOffsetX + el.offsetWidth / 2
    const centerY = clientY - drag.grabOffsetY + el.offsetHeight / 2
    const current = placesRef.current
    if (!current.some((p) => p.id === drag.id)) return
    // 같은 상태 제한 없이 현재 화면 순서 그대로 자유롭게 교환한다
    // (방금 토글한 카드도 편집 모드에서 그대로 끌 수 있고, 새로고침·탭/필터 전환 시 다시 그룹 정리)
    const targetId = findTargetAt(drag.id, centerX, centerY)
    if (!targetId) return
    const from = current.findIndex((p) => p.id === drag.id)
    const to = current.findIndex((p) => p.id === targetId)
    if (from < 0 || to < 0 || from === to) return

    // 새 FLIP 을 시작하기 전에 기존에 돌고 있던 카드의 애니메이션을 정리
    cancelFlipAnimations()
    prevSlotsRef.current = captureCardSlots()
    const next = [...current]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    placesRef.current = next
    drag.cooldownUntil = now + SWAP_COOLDOWN_MS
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

    // 회전(흔들림)에 영향받지 않는 레이아웃 슬롯 기준으로 잡은 위치를 기록
    const slot = getLayoutBox(el)
    const grabOffsetX = e.clientX - slot.left
    const grabOffsetY = e.clientY - slot.top
    const pointerId = e.pointerId
    const grid = el.closest<HTMLElement>('.places-grid')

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
      cooldownUntil: 0,
      clampX: shouldClampDragX(grid),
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
    const prev = prevSlotsRef.current
    if (prev) {
      prevSlotsRef.current = null
      const dragId = dragRef.current?.id
      cardRefs.current.forEach((el, id) => {
        if (id === dragId) return
        const old = prev.get(id)
        if (!old) return
        const neu = getLayoutBox(el)
        const dx = old.left - neu.left
        const dy = old.top - neu.top
        if (Math.abs(dx) < 1.5 && Math.abs(dy) < 1.5) return
        if (typeof el.animate === 'function') {
          // 같은 카드에 남아 있는 이전 FLIP 이 있으면 취소하고 새로 시작
          flipAnimsRef.current.get(id)?.cancel()
          const anim = el.animate(
            [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
            { duration: FLIP_DURATION_MS, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
          )
          flipAnimsRef.current.set(id, anim)
          anim.onfinish = () => {
            if (flipAnimsRef.current.get(id) === anim) flipAnimsRef.current.delete(id)
          }
          anim.oncancel = () => {
            if (flipAnimsRef.current.get(id) === anim) flipAnimsRef.current.delete(id)
          }
        }
      })
    }
    const drag = dragRef.current
    if (drag) updateDragTransform(drag, drag.lastClientX, drag.lastClientY)
  }, [displayed])

  const resetFilters = () => {
    // 필터를 풀어 전체 보기로 돌아갈 때 가볼 곳 위 / 다녀온 곳 아래로 한 번 정리
    onNormalizeOrder?.()
    onStatusFilterChange('all')
    setRegionFilter('all')
    setCategoryFilter('all')
    setTagFilters([])
    setSearch('')
    // 필터 패널 안의 정렬(가까운 순 · 인기순)까지 함께 초기화
    if (nearbyOn) {
      setNearbyOn(false)
      setNearbyPos(null)
    }
    if (popularOn) setPopularOn(false)
  }

  /** 전체 / 가볼 곳 / 다녀온 곳 필터 탭 전환 — 이때 순서를 한 번 정리한다 */
  const handleStatusFilterChange = (value: StatusFilter) => {
    if (value === statusFilter) return
    onNormalizeOrder?.()
    onStatusFilterChange(value)
  }

  /** 보기 전환 — 편집·드래그 중이었다면 안전하게 끝내고 전환한다 */
  const handleViewModeChange = (mode: ViewMode) => {
    setViewMenuOpen(false)
    if (mode === viewMode) return
    exitEditMode()
    // 보기 방식(카드·리스트·앨범)을 바꿀 때도 가볼 곳 위 / 다녀온 곳 아래로 한 번 정리
    onNormalizeOrder?.()
    setViewMode(mode)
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

  // 필터 버튼 활성 배지 개수 — 상태·지역·카테고리·태그·정렬(가까운 순·인기순) 중 켜진 항목 수 (검색어는 입력칸에 보이므로 제외)
  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (regionFilter !== 'all' ? 1 : 0) +
    (categoryFilter !== 'all' ? 1 : 0) +
    (tagFilters.length > 0 ? 1 : 0) +
    (nearbyOn ? 1 : 0) +
    (popularOn ? 1 : 0)

  // 검색어·필터·정렬 중 하나라도 켜져 있을 때만 조그만 「초기화」 칩을 보여 준다
  const hasAnyActive = activeFilterCount > 0 || search.trim() !== ''

  // 히어로 서브 문구 — 저장한 장소 중 아직 가보지 않은 곳(가볼 곳) 수를 알려 준다
  const heroSub =
    places.length === 0
      ? '첫 번째 장소를 담아 보세요'
      : counts.wish === 0
        ? `저장한 ${places.length}곳을 모두 다녀왔어요`
        : `저장한 장소 ${places.length}곳 중 ${counts.wish}곳은 아직 가보기 전이에요`
  return (
    <section className={`board-page${editMode ? ' is-editing' : ''}`} aria-label="모아보기">
      {roomBar}

      <div className="board-hero">
        <div className="board-hero-row">
          <h2 className="board-hero-title">오늘은 어디 가볼까요?</h2>
          <div className="board-hero-tools" role="group" aria-label="검색 · 필터 · 보기 방식">
            <button
              type="button"
              className={`board-tool-btn search-toggle hero-search-toggle${searchOpen ? ' open' : ''}${
                search.trim() ? ' has-active' : ''
              }`}
              aria-label={searchOpen ? '검색 접기' : '장소 검색 열기'}
              aria-expanded={searchOpen}
              aria-controls="board-search-panel"
              data-testid="search-toggle"
              onClick={() => setSearchOpen((v) => !v)}
            >
              <SearchIcon size={18} />
            </button>

            <button
              type="button"
              className={`board-tool-btn tool-filter${filterOpen ? ' open' : ''}${activeFilterCount > 0 ? ' has-active' : ''}`}
              aria-label={
                filterOpen ? '필터 접기' : `필터 열기${activeFilterCount > 0 ? ` (활성 필터 ${activeFilterCount}개)` : ''}`
              }
              aria-expanded={filterOpen}
              aria-controls="board-filter-panel"
              data-testid="filter-toggle"
              onClick={() => setFilterOpen((v) => !v)}
            >
              <FilterIcon size={17} />
              {activeFilterCount > 0 && (
                <span
                  className="filter-badge board-tool-badge"
                  data-testid="filter-active-count"
                  aria-label={`활성 필터 ${activeFilterCount}개`}
                >
                  {activeFilterCount}
                </span>
              )}
            </button>

            <div className="view-menu-wrap" ref={viewMenuRef}>
              <button
                type="button"
                ref={viewMenuBtnRef}
                className={`board-tool-btn view-menu-btn${viewMenuOpen ? ' open' : ''}`}
                data-view={viewMode}
                data-testid="view-menu-toggle"
                aria-label={`보기 방식: ${viewModeLabel(viewMode)} 보기 — 보기 메뉴 열기`}
                aria-haspopup="menu"
                aria-expanded={viewMenuOpen}
                aria-controls="view-menu"
                title={`${viewModeLabel(viewMode)} 보기`}
                onClick={() => setViewMenuOpen((v) => !v)}
              >
                <span className="view-menu-current" aria-hidden="true">
                  <ViewModeIcon mode={viewMode} />
                </span>
                <ChevronDownIcon size={12} className="view-menu-caret" />
              </button>
              {viewMenuOpen && (
                <div
                  id="view-menu"
                  className="view-menu"
                  role="menu"
                  aria-label="보기 방식 선택"
                  data-testid="view-menu"
                >
                  {VIEW_OPTIONS.map(([value, label]) => {
                    const active = viewMode === value
                    return (
                      <button
                        key={value}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        data-view={value}
                        data-testid={`view-option-${value}`}
                        className={`view-menu-item${active ? ' active' : ''}`}
                        onClick={() => handleViewModeChange(value)}
                      >
                        <span className="view-menu-item-icon" aria-hidden="true">
                          <ViewModeIcon mode={value} />
                        </span>
                        <span className="view-menu-item-label">{label} 보기</span>
                        <span className="view-menu-item-check" aria-hidden="true">
                          {active && <CheckIcon size={15} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
        <p className="board-hero-sub" data-testid="board-hero-sub">
          {heroSub}
        </p>
        <div className="board-hero-extra">
          <button
            type="button"
            className="hero-recommend-btn"
            data-testid="recommend-open"
            aria-label="오늘 어디 갈까? 룰렛 열기"
            title="조건 맞춤 오늘 어디 갈까? 룰렛"
            onClick={() => onOpenRoulette?.()}
          >
            <DiceIcon size={15} /> 룰렛
          </button>
          {onOpenCourses && (
            <button
              type="button"
              className="hero-recommend-btn hero-course-btn"
              data-testid="courses-open"
              onClick={onOpenCourses}
            >
              <CourseIcon size={15} /> 나들이 코스
            </button>
          )}
          {onOpenRoomInfo && (
            <button
              type="button"
              className="hero-recommend-btn hero-invite-btn"
              data-testid="room-info-open"
              onClick={onOpenRoomInfo}
              aria-label="공유방 초대·멤버 보기"
              title="초대 링크·코드와 멤버 보기"
            >
              <PeopleIcon size={15} strokeWidth={1.9} /> 초대·멤버
            </button>
          )}
        </div>
      </div>

      {(hasAnyActive || nearbyOn || popularOn) && (
        <div className="board-active-line" data-testid="board-active-line">
          <span className="board-active-count">
            {displayed.length}곳<span className="board-active-suffix"> 표시</span>
          </span>
          {!isFullView && <span className="board-active-total">전체 {places.length}곳</span>}
          {nearbyOn && (
            <span className="nearby-active-note board-active-nearby" data-testid="nearby-active-note">
              <PinIcon size={12} /> 가까운 순
            </span>
          )}
          {popularOn && voteStats && (
            <span className="nearby-active-note board-active-nearby" data-testid="popular-active-note">
              👍 인기순
            </span>
          )}
          {onOpenFootprint && statusFilter === 'visited' && counts.visited > 0 && (
            <button
              type="button"
              className="nearby-active-note board-active-footprint"
              data-testid="footprint-open-active"
              onClick={onOpenFootprint}
            >
              <CameraIcon size={12} /> 발자국 포스터
            </button>
          )}
          <button
            type="button"
            className="filter-reset-chip board-active-reset"
            data-testid="active-reset"
            onClick={resetFilters}
          >
            <ResetIcon size={11} /> 초기화
          </button>
        </div>
      )}

      <div
        id="board-search-panel"
        className={`filter-collapse search-collapse${searchOpen ? ' open' : ''}`}
        aria-hidden={!searchOpen}
      >
        <div className="filter-collapse-inner">
          <div className="search-wrap board-search-wrap">
            <span className="search-icon" aria-hidden="true">
              <SearchIcon size={18} />
            </span>
            <input
              ref={searchInputRef}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  // type=search 의 기본 Esc 동작(검색어 지우기)은 막고, 패널만 접는다(검색어는 남아 활성 점으로 표시)
                  e.preventDefault()
                  e.stopPropagation()
                  setSearchOpen(false)
                }
              }}
              placeholder={PLACE_SEARCH_PLACEHOLDER}
              aria-label="장소 검색"
              data-testid="board-search-input"
              enterKeyHint="search"
            />
            {search !== '' && (
              <button
                type="button"
                className="search-clear-btn"
                aria-label="검색어 지우기"
                data-testid="search-clear"
                onClick={() => {
                  setSearch('')
                  searchInputRef.current?.focus()
                }}
              >
                <CloseIcon size={11} />
              </button>
            )}
          </div>
        </div>
      </div>

      <div
        id="board-filter-panel"
        className={`filter-collapse${filterOpen ? ' open' : ''}`}
        aria-hidden={!filterOpen}
      >
        <div className="filter-collapse-inner">
          <div className="filter-panel">
            <div className="status-tabs-row">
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
                    className={`status-tab status-tab--${value}${statusFilter === value ? ' active' : ''}`}
                    onClick={() => handleStatusFilterChange(value)}
                  >
                    {label}
                    <span className="status-tab-count">{n}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className={`nearby-chip status-nearby-chip${nearbyOn ? ' active' : ''}`}
                data-testid="nearby-toggle"
                aria-pressed={nearbyOn}
                onClick={handleNearbyToggle}
                disabled={nearbyBusy}
                title={nearbyOn ? '가까운 순 정렬 끄기 (내 순서로)' : '현재 위치에서 가까운 순으로 정렬'}
              >
                <PinIcon size={14} className="chip-pin" />
                <span>{nearbyBusy ? '위치 찾는 중…' : '가까운 순'}</span>
              </button>

              {voteStats && (
                <button
                  type="button"
                  className={`nearby-chip status-nearby-chip popular-sort-chip${popularOn ? ' active' : ''}`}
                  data-testid="popular-sort-toggle"
                  aria-pressed={popularOn}
                  onClick={handlePopularToggle}
                  title={popularOn ? '인기순 정렬 끄기 (내 순서로)' : '가고 싶어요 표가 많은 순으로 정렬'}
                >
                  <span className="popular-sort-emoji" aria-hidden="true">
                    👍
                  </span>
                  <span>인기순</span>
                </button>
              )}

              {onOpenFootprint && counts.visited > 0 && (
                <button
                  type="button"
                  className="nearby-chip status-nearby-chip footprint-open-chip"
                  data-testid="footprint-open"
                  onClick={onOpenFootprint}
                  title="다녀온 곳으로 방문 발자국 포스터 만들기"
                >
                  <CameraIcon size={14} />
                  <span>발자국 포스터</span>
                </button>
              )}
            </div>

            <div className="filter-row">
              <div className="filter-chips-track" role="group" aria-label="지역 · 카테고리 필터">
                <label
                  className={`region-select-chip${regionFilter !== 'all' ? ' is-active' : ''}`}
                  title="지역으로 거르기"
                >
                  <PinIcon size={14} className="chip-pin" />
                  <span className="region-select-value" aria-hidden="true">
                    {regionFilter === 'all' ? '전체 지역' : regionFilter}
                  </span>
                  <ChevronDownIcon size={13} className="chip-caret-icon" />
                  <select
                    value={regionFilter}
                    onChange={(e) => setRegionFilter(e.target.value)}
                    aria-label="지역 필터"
                    data-testid="region-filter"
                  >
                    <option value="all">전체 지역</option>
                    {regions.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </label>

                {categories.map((c) => {
                  const active = categoryFilter === c
                  return (
                    <button
                      key={c}
                      type="button"
                      className={`category-chip${active ? ' active' : ''}`}
                      data-testid={`category-chip-${c}`}
                      aria-pressed={active}
                      onClick={() => setCategoryFilter(active ? 'all' : c)}
                    >
                      {c}
                    </button>
                  )
                })}
              </div>

              {hasAnyActive && (
                <button
                  type="button"
                  className="filter-reset-chip"
                  data-testid="filter-reset"
                  onClick={resetFilters}
                >
                  <ResetIcon size={11} /> 초기화
                </button>
              )}
            </div>

            {availableTags.length > 0 && (
              <div className="filter-tag-row" role="group" aria-label="실용 태그 필터">
                <span className="filter-tag-label">
                  <TagIcon size={13} /> 태그
                </span>
                <div className="filter-chips-track filter-tag-track">
                  {availableTags.map((tag) => {
                    const active = tagFilters.includes(tag)
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`tag-filter-chip${active ? ' active' : ''}`}
                        data-testid={`tag-filter-${tag}`}
                        aria-pressed={active}
                        onClick={() =>
                          setTagFilters((prev) => (active ? prev.filter((t) => t !== tag) : [...prev, tag]))
                        }
                      >
                        {active && <CheckIcon size={11} strokeWidth={2.6} />}
                        {tag}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {editMode && (
        <div className="edit-bar" role="status" aria-live="polite">
          <div className="edit-bar-text">
            <span className="edit-bar-title">
              {canReorder
                ? '장소를 끌어 순서를 바꾸거나 × 버튼으로 삭제하세요'
                : nearbyOn
                  ? '가까운 순 정렬 중에는 순서 변경이 꺼져 있어요'
                  : popularOn
                    ? '인기순 정렬 중에는 순서 변경이 꺼져 있어요'
                    : '× 버튼을 눌러 삭제할 수 있어요'}
            </span>
            {nearbyOn ? (
              <span className="edit-bar-sub">
                × 삭제는 그대로 가능해요 · 순서를 바꾸려면
                <button type="button" className="edit-bar-link" onClick={handleNearbyToggle}>
                  가까운 순 끄기
                </button>
              </span>
            ) : (
              !canReorder && (
                <span className="edit-bar-sub">
                  순서 변경은 전체 보기에서 가능해요
                  <button type="button" className="edit-bar-link" onClick={resetFilters}>
                    전체 보기로
                  </button>
                </span>
              )
            )}
          </div>
          <button type="button" className="edit-done-btn" onClick={exitEditMode}>
            완료
          </button>
        </div>
      )}

      {displayed.length > 0 ? (
        <div
          className={`places-grid view-${viewMode}${editMode ? ' is-editing' : ''}${
            editMode && canReorder ? ' can-reorder' : ''
          }${draggingId ? ' is-dragging-active' : ''}`}
        >
          {displayed.map((place) => {
            const itemProps = {
              place,
              distanceM: distanceById.get(place.id) ?? null,
              onToggleVisited,
              onOpenDetail,
              editing: editMode,
              dragging: draggingId === place.id,
              confirmingDelete: pendingDelete?.id === place.id,
              onRequestDelete: requestDelete,
              onConfirmDelete: confirmDelete,
              onCancelDelete: cancelDelete,
              onCardPointerDown: handleCardPointerDown,
              registerCard,
              voteStats: voteStats ? voteStats.get(place.id) ?? EMPTY_VOTE_STATS : null,
              onVote: onVote ? (vote: VoteKind) => onVote(place.id, vote) : undefined,
            }
            if (viewMode === 'list') return <PlaceListItem key={place.id} {...itemProps} />
            if (viewMode === 'album') return <PlaceAlbumItem key={place.id} {...itemProps} />
            return <PlaceCard key={place.id} {...itemProps} />
          })}
        </div>
      ) : (
        <div className="empty-card">
          <div className="empty-emoji" aria-hidden="true">
            <InboxIcon size={30} />
          </div>
          <h3 className="empty-title">
            {places.length === 0
              ? roomContext
                ? '공유방에 아직 장소가 없어요'
                : '아직 수집한 장소가 없어요'
              : '조건에 맞는 장소가 없어요'}
          </h3>
          <p className="empty-desc">
            {places.length === 0
              ? roomContext
                ? '함께 가고 싶은 곳을 + 장소 담기로 올려 보세요. 방 멤버 모두에게 보여요.'
                : '캡처 이미지나 링크로 가고 싶은 곳, 다녀온 곳을 모아 보세요.'
              : '필터를 바꾸거나 검색어를 지워 보세요.'}
          </p>
          <div className="empty-actions">
            {places.length > 0 && (
              <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                필터 초기화
              </button>
            )}
            {places.length === 0 && roomContext && onImportFromMyPlaces && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onImportFromMyPlaces}
                data-testid="empty-import-btn"
              >
                <DownloadIcon size={15} /> 내 장소 가져오기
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
