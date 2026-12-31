import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { TopBar } from './components/TopBar'
import { BoardPage } from './components/BoardPage'
import type { StatusFilter } from './components/BoardPage'
import { BottomTabBar } from './components/BottomTabBar'
import { MyInfoSheet } from './components/MyInfoSheet'
import { MapPage } from './components/MapPage'
import { NearbyPage } from './components/NearbyPage'
import { RoomsPage } from './components/RoomsPage'
import { RoomBar } from './components/RoomBar'
import { RoomBackHeader } from './components/RoomBackHeader'
import { RoomModal } from './components/RoomModal'
import { RoomRemoveModal } from './components/RoomRemoveModal'
import { PlaceModal } from './components/PlaceModal'
import type { PlaceFormData } from './components/PlaceModal'
import { PlaceDetailModal } from './components/PlaceDetailModal'
import { RoomImportModal } from './components/RoomImportModal'
import { CoursesModal } from './components/CoursesModal'
import type { CourseSaveInput } from './components/CoursesModal'
import { RecommendModal } from './components/RecommendModal'
import { FootprintPosterModal } from './components/FootprintPosterModal'
import { ShareCardModal } from './components/ShareCardModal'
import { QuickReviewModal } from './components/QuickReviewModal'
import { ApiKeyModal } from './components/ApiKeyModal'
import { LoginModal } from './components/LoginModal'
import { LegalModal } from './components/LegalModal'
import type { LegalTab } from './components/LegalModal'
import { ChangePasswordModal } from './components/ChangePasswordModal'
import type { PasswordModalMode } from './components/ChangePasswordModal'
import { DeleteAccountModal } from './components/DeleteAccountModal'
import { usePathname } from './hooks/usePathname'
import {
  clearPendingJoinCode,
  loadApiKeys,
  loadPendingJoinCode,
  loadPlacesHydrated,
  newPlaceId,
  saveApiKeys,
  savePendingJoinCode,
  savePlaces,
} from './lib/storage'
import { useThemeMode } from './lib/theme'
import { downloadBackupFile, mergeBackupPlaces, parseBackupText } from './lib/backup'
import type { BackupImportResult } from './lib/backup'
import { hasAnyApiKey } from './lib/vision'
import { groupPlacesByStatus } from './lib/placeOrder'
import {
  appendVisitLog,
  makeVisitLog,
  removeVisitLog,
  removeVisitPhoto,
  syncVisitDate,
  todayVisitDate,
  visitCount,
  visitDateKey,
} from './lib/visits'
import {
  buildShareUrl,
  findDuplicatePlace,
  sharedToPlace,
  shareOrCopy,
  takeShareFromLocation,
} from './lib/share'
import type { SharedPlace } from './lib/share'
import { takeSharedImageRequestFromLocation } from './lib/shareTarget'
import { copyPlaceToTarget, findSamePlace } from './lib/placeTransfer'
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
import {
  deleteRemoteRoomPlaces,
  deleteRoom,
  describeRoomError,
  diffRoomPlaces,
  fetchMyRooms,
  fetchRoomPlaces,
  insertRemoteRoomPlaces,
  isRoomOwner,
  joinRoomByCode,
  leaveRoom,
  loadRoomOrder,
  normalizeRoomOrder,
  removeRoomFromOrder,
  saveRoomOrder,
  sortRoomsByOrder,
  subscribeRoomPlaces,
  updateRemoteRoomPlaces,
} from './lib/roomSync'
import type { ApiKeys, Course, Place, PlaceVote, Room, RoomTab, VoteKind } from './types'
import { buildVoteStats, deleteVote, EMPTY_VOTE_STATS, fetchRoomVotes, subscribeRoomVotes, upsertVote } from './lib/votes'
import { newCourseId, loadLocalCourses, saveLocalCourses } from './lib/courses'
import {
  deleteRemoteCourse,
  fetchRemoteCourses,
  insertRemoteCourse,
  updateRemoteCourse,
} from './lib/courseSync'
import { detachPushForUser, notifyRoomMembers } from './lib/push'
import { usePushNotifications } from './lib/usePush'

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

/** 글 안에서 첫 번째 http/https URL 을 꺼낸다(끝에 붙은 문장부호는 떼어 낸다) */
function firstUrlInText(value: string): string | null {
  const match = value.match(/https?:\/\/[^\s<>"'`]+/i)
  if (!match) return null
  return match[0].replace(/[),.;!?\]}]+$/g, '')
}

/**
 * 공유 딥링크를 읽어 옵니다.
 * - 아이폰 단축어: ?add_url=<인코딩된 URL> · ?add_text=<인코딩된 인스타·블로그 본문>
 * - 직접 링크·안드로이드 공유: ?url=<URL> · ?text=<"맛집 영상 https://..."> · ?title=<제목>
 * add_text 는 URL 이 섞여 있어도 본문 전체를 자유 텍스트 파서로 넘기기 위해 kind: 'text' 로 돌려줍니다.
 * 그 밖의 text·title 은 안드로이드 공유처럼 URL 이 섞여 오는 경우가 많아 https:// 링크를 먼저 꺼내고,
 * 링크가 없으면 text → title 순서로 검색어로 씁니다.
 * 읽은 뒤에는 add_url·add_text·url·text·title 파라미터를 주소창에서 지우고(새로고침 시 중복 실행 방지)
 * 나머지 쿼리·해시는 그대로 둡니다.
 */
function takeAddInputFromLocation(): { value: string; kind: 'url' | 'text' } | null {
  const params = new URLSearchParams(window.location.search)
  const rawAddUrl = (params.get('add_url') ?? '').trim()
  const rawAddText = (params.get('add_text') ?? '').trim()
  const rawUrl = (params.get('url') ?? '').trim()
  const rawText = (params.get('text') ?? '').trim()
  const rawTitle = (params.get('title') ?? '').trim()
  let value = ''
  let kind: 'url' | 'text' = 'url'
  if (rawAddUrl) value = rawAddUrl
  else if (rawAddText) {
    value = rawAddText
    kind = 'text'
  } else if (/^https?:\/\//i.test(rawUrl)) value = rawUrl
  else if (rawText) {
    const url = firstUrlInText(rawText)
    value = url ?? rawText
    kind = url ? 'url' : 'text'
  } else if (rawTitle) {
    const url = firstUrlInText(rawTitle)
    value = url ?? rawTitle
    kind = url ? 'url' : 'text'
  }
  if (!value) return null
  params.delete('add_url')
  params.delete('add_text')
  params.delete('url')
  params.delete('text')
  params.delete('title')
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  return { value, kind }
}

/**
 * 알림을 눌러 들어온 딥링크(?room=<roomId>)를 읽어 옵니다. 읽은 뒤 room 파라미터만 주소창에서 지우고
 * 나머지 쿼리·해시는 그대로 둡니다. (로그인 전이면 로그인 후 그 방을 바로 엽니다)
 */
function takeRoomFromLocation(): string | null {
  const params = new URLSearchParams(window.location.search)
  const raw = (params.get('room') ?? '').trim()
  if (!raw) return null
  params.delete('room')
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  return raw.slice(0, 64)
}

/**
 * 초대 링크(?join=CODE)를 읽어 옵니다. 읽은 뒤 join 파라미터만 주소창에서 지우고
 * 나머지 쿼리·해시는 그대로 둡니다.
 */
function takeJoinCodeFromLocation(): string | null {
  const params = new URLSearchParams(window.location.search)
  const raw = (params.get('join') ?? '').trim()
  if (!raw) return null
  params.delete('join')
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  const code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
  return code || null
}

export default function App() {
  const { pathname, navigate } = usePathname()
  // 화면 모드(기기 설정 · 라이트 · 다크) — localStorage 에 저장하고 <html data-theme> 로 적용
  const { mode: themeMode, resolved: resolvedTheme, setMode: setThemeMode } = useThemeMode()
  // 장소 목록 — 앱을 열면 localStorage + IndexedDB(사진)에서 비동기로 불러와 채운다(placesReady)
  const [places, setPlaces] = useState<Place[]>([])
  const [placesReady, setPlacesReady] = useState(false)

  // ---------------- 공유방(모임별 같이 보기) 상태 ----------------
  // 내가 참여 중인 공유방 목록 — 🏠 내 장소와 달리 localStorage 에 저장하지 않고 Supabase 에서 불러온다
  const [rooms, setRooms] = useState<Room[]>([])
  // 공유방 목록을 한 번이라도 불러왔는지 — 알림 딥링크(?room=…)를 방 목록이 준비된 뒤에 처리한다
  const [roomsLoaded, setRoomsLoaded] = useState(false)
  // 알림을 눌러 들어온 공유방 id — 방 목록에 있으면 그 방을 열고, 없으면 안내한다
  const [pendingPushRoomId, setPendingPushRoomId] = useState<string | null>(null)
  // null 이면 🏠 내 장소(개인), 값이 있으면 그 공유방의 장소만 보여 준다 — 둘은 절대 섞이지 않는다
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null)
  // `/rooms` 안에서 공유방 목록(RoomsPage, false)과 그 방의 모아보기(BoardPage, true) 중 어느 화면인지
  // 방을 골라도 모아보기(/)로 튀지 않고 공유방 탭에 머문다
  const [roomDetailOpen, setRoomDetailOpen] = useState(false)
  const [roomPlaces, setRoomPlaces] = useState<Place[]>([])
  // 공유방 모임원 투표 (`여기 갈래?`) — 지금 보고 있는 방의 표만 불러온다
  const [roomVotes, setRoomVotes] = useState<PlaceVote[]>([])
  const voteSyncPendingRef = useRef(0)
  // `나들이 코스` — localStorage(coco_place_courses_v1) + 로그인 시 public.courses 와 동기화
  const [courses, setCourses] = useState<Course[]>(() => loadLocalCourses())
  const coursesRef = useRef(courses)
  coursesRef.current = courses
  const [coursesOpen, setCoursesOpen] = useState(false)
  // 공유방 목록의 코스 카드에서 열었을 때 그 코스로 스크롤·강조할 id
  const [courseFocusId, setCourseFocusId] = useState<string | null>(null)
  // 포토맵에서 동선을 보여 줄 코스 id (null 이면 표시 안 함)
  const [mapCourseId, setMapCourseId] = useState<string | null>(null)
  /** 코스 원격 합치기를 이미 마친 사용자 id */
  const coursesSyncedUserRef = useRef<string | null>(null)
  const [roomModal, setRoomModal] = useState<{ open: boolean; tab: RoomTab }>({ open: false, tab: 'create' })
  // 스와이프 🗑️ · 모임방 바 × 버튼이 여는 삭제/나가기 확인 창
  const [roomRemove, setRoomRemove] = useState<{ room: Room; action: 'delete' | 'leave' } | null>(null)
  // 공유방 화면의 `내 장소 가져오기` 모달 — 내 장소를 골라 지금 공유방에 한꺼번에 담는다
  const [importOpen, setImportOpen] = useState(false)
  // 삭제/나가기 실행이 끝나면 모임방 바 편집 모드를 끝내라는 신호
  const [roomEditReset, setRoomEditReset] = useState(0)
  // 초대 링크(?join=CODE)로 들어온 코드 — 로그인 전이면 저장해 두었다가 로그인 직후 자동 참여한다
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(() => loadPendingJoinCode())
  const pendingJoinRef = useRef(false)
  const activeRoomIdRef = useRef<string | null>(null)
  activeRoomIdRef.current = activeRoomId
  const roomPlacesRef = useRef(roomPlaces)
  roomPlacesRef.current = roomPlaces
  const roomsRef = useRef(rooms)
  roomsRef.current = rooms
  /** 지금 공유방 장소 목록이 어느 방의 초기 로드까지 끝났는지 */
  const roomSyncedRoomRef = useRef<string | null>(null)
  /** 마지막으로 클라우드와 맞춘 공유방 장소 목록 */
  const lastRoomSyncedRef = useRef<Place[] | null>(null)
  /** 진행 중인 공유방 동기화 작업 수 — 재조회가 낙관적 변경을 덮지 않게 한다 */
  const roomSyncPendingRef = useRef(0)

  const activeRoom = activeRoomId ? rooms.find((room) => room.id === activeRoomId) ?? null : null
  const activeRoomRef = useRef<Room | null>(null)
  activeRoomRef.current = activeRoom
  // 지금 모아보기·포토맵에 보여 주는 목록 (공유방이면 방 장소만, 아니면 내 장소만)
  const activePlaces = activeRoomId ? roomPlaces : places

  // 최근 수정순으로 보여 줄 코스 목록
  const sortedCourses = useMemo(
    () => courses.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')),
    [courses],
  )
  // 공유방 목록 아래 「모임 나들이 코스」 바로가기 — 참여 중인 공유방에 속한 코스만
  const roomCourses = useMemo(() => {
    const ids = new Set(rooms.map((room) => room.id))
    return sortedCourses.filter((course) => course.room_id && ids.has(course.room_id))
  }, [sortedCourses, rooms])
  // 포토맵에서 동선을 보여 주는 코스 — 목록에서 지워지면 자동으로 사라진다
  const mapCourse = useMemo(
    () => (mapCourseId ? courses.find((c) => c.id === mapCourseId) ?? null : null),
    [mapCourseId, courses],
  )

  // 방문 상태 필터 — 모바일 하단 탭바의 「가볼 곳」과 모아보기 상단 탭이 같은 값을 본다
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  // 상단 사람 아이콘의 「내 정보」 시트 — 계정·화면 모드·단축어·백업·약관
  const [myInfoOpen, setMyInfoOpen] = useState(false)
  // 🎲 조건 맞춤 `오늘 어디 갈까?` 룰렛 모달 (모아보기·공유방·내 주변에서 연다)
  const [rouletteOpen, setRouletteOpen] = useState(false)
  // 📸 VISIT 도장 `발자국 포스터` 모달 (내 정보·모아보기 방문 영역에서 연다)
  const [footprintOpen, setFootprintOpen] = useState(false)
  const visitedCount = useMemo(() => places.filter((p) => p.status === 'visited').length, [places])
  const [keys, setKeys] = useState<ApiKeys>(() => loadApiKeys())
  const [modal, setModal] = useState<ModalState>({ open: false, place: null })
  // 아이폰 공유 단축어(?add_url=)로 넘어온 링크 — 장소 담기 모달이 열리면 입력칸에 넣고 자동 채우기를 실행한다
  const [pendingSmartQuery, setPendingSmartQuery] = useState<string | null>(null)
  // 안드로이드(갤럭시) 이미지 공유(share_target)로 넘어온 캡처·갤러리 사진 — 장소 담기 모달이 열리면 바로 글자 인식을 시작한다
  const [pendingCaptureFile, setPendingCaptureFile] = useState<File | null>(null)
  // 상세 보기 모달(읽기 전용)에 보여 줄 장소 id — 목록이 바뀌면(✓ 토글 등) 항상 최신 상태로 다시 그린다
  const [detailId, setDetailId] = useState<string | null>(null)
  // 내 주변의 「위치 찍기」 → 포토맵에서 이 장소를 위치 찍기 모드로 시작한다
  const [pendingPlacingId, setPendingPlacingId] = useState<string | null>(null)
  const detailPlace = detailId ? activePlaces.find((p) => p.id === detailId) ?? null : null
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
  // ✓ 체크 토스트의 `✏️ 한줄평` 버튼으로 여는 한줄평 입력 팝업 — 목록이 바뀌면 항상 최신 장소로 다시 그린다
  const [quickReviewId, setQuickReviewId] = useState<string | null>(null)
  const quickReviewPlace = quickReviewId ? activePlaces.find((p) => p.id === quickReviewId) ?? null : null
  // `?share=...` 공유 링크로 들어온 공유 장소 — 있으면 폴라로이드 공유 카드 모달이 열린다
  const [sharedPlace, setSharedPlace] = useState<SharedPlace | null>(null)
  const sharedDuplicate = sharedPlace ? findDuplicatePlace(places, sharedPlace) : null
  // 모아보기 꾹 누르기 편집 모드 · 포토맵 미리보기 카드 열림 여부 — 플로팅 + 버튼을 숨길지 결정
  const [boardEditing, setBoardEditing] = useState(false)
  const [mapPreviewOpen, setMapPreviewOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastTimer = useRef<number | null>(null)

  // 클라우드 동기화(Supabase + 이메일·비밀번호 로그인) 상태 — 환경변수가 없으면 아무것도 하지 않는다
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle')
  // 공유방 장소별 투표 집계 (내 장소일 때는 null → 투표 UI·인기순 숨김)
  const voteStatsByPlace = useMemo(
    () =>
      activeRoomId
        ? buildVoteStats(roomVotes, authUser?.id ?? null)
        : null,
    [activeRoomId, roomVotes, authUser],
  )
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

  // 🔔 공유방 웹 푸시 알림 상태 — 내 정보 시트의 `공유방 알림` 스위치와 공유방 화면의 작은 종이 함께 쓴다
  const push = usePushNotifications({
    userId: authUser?.id ?? null,
    onRequireLogin: () => setLoginOpen(true),
    onNotify: showToast,
  })

  // 저장 실패 알림을 연달아 띄우지 않기 위한 표시
  const saveFailureNotifiedRef = useRef(false)

  // 앱 시작: localStorage 에 저장된 장소를 읽고 IndexedDB 에 옮긴 사진(data URL)을 복원한다
  // (기존 localStorage 에 data:image 로 들어 있던 사진도 이때 IndexedDB 로 자동 이전된다)
  useEffect(() => {
    let cancelled = false
    void loadPlacesHydrated().then((loaded) => {
      if (cancelled) return
      setPlaces(groupPlacesByStatus(loaded.places))
      setPlacesReady(true)
      if (loaded.failure === 'quota') {
        showToast('저장 공간이 부족해서 저장하지 못했어요 — 사진 몇 장을 지우거나 백업한 뒤 다시 시도해 주세요', {
          duration: 6000,
        })
      } else if (loaded.failure) {
        showToast('저장된 사진을 불러오지 못했어요 — 잠시 후 다시 시도해 주세요', { duration: 6000 })
      }
    })
    return () => {
      cancelled = true
    }
  }, [showToast])

  // places 변경 시 저장 — 사진은 IndexedDB, localStorage 에는 가벼운 참조 키만 남긴다.
  // 저장에 실패하면 조용히 넘기지 않고 "저장 공간이 부족해서 저장하지 못했어요" 알림을 띄운다
  useEffect(() => {
    if (!placesReady) return
    let active = true
    void savePlaces(places).then((result) => {
      if (!active) return
      if (result.ok) {
        saveFailureNotifiedRef.current = false
        return
      }
      console.warn('[코코플레이스] 장소 저장 실패:', result.failure)
      if (saveFailureNotifiedRef.current) return
      saveFailureNotifiedRef.current = true
      showToast(
        result.failure === 'quota'
          ? '저장 공간이 부족해서 저장하지 못했어요 — 사진 몇 장을 지우거나 백업한 뒤 다시 시도해 주세요'
          : '장소를 저장하지 못했어요 — 잠시 후 다시 시도해 주세요',
        { duration: 6000 },
      )
    })
    return () => {
      active = false
    }
  }, [places, placesReady, showToast])

  // 💌 공유 링크(`?share=...`)로 들어오면 공유 정보를 읽고 주소창에서 share 파라미터를 지운 뒤 공유 카드 모달을 연다
  useEffect(() => {
    const incoming = takeShareFromLocation()
    if (incoming) setSharedPlace(incoming)
  }, [])

  // 📲 공유 단축어(?add_url= · ?add_text=) 딥링크 — 앱에 들어오면 한 번 읽고 주소창에서 파라미터를 지운 뒤 장소 담기 모달을 연다
  useEffect(() => {
    const incoming = takeAddInputFromLocation()
    if (!incoming) return
    setDetailId(null)
    setQuickReviewId(null)
    setPendingSmartQuery(incoming.value)
    setModal({ open: true, place: null })
    if (pathname !== '/') navigate('/')
    showToast(incoming.kind === 'text' ? '공유한 글에서 장소를 찾고 있어요' : '공유한 링크로 장소를 채우고 있어요')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 🤖 안드로이드(갤럭시) 이미지 공유 — 서비스 워커가 캐시에 넣어 둔 이미지를 꺼내 장소 담기 모달을 열고
  //    무료 OCR(또는 AI 키가 있으면 AI 추출) → 파싱 → 카카오 검색 자동 채우기를 바로 시작한다
  useEffect(() => {
    const request = takeSharedImageRequestFromLocation()
    if (!request) return
    void request.then((file) => {
      if (!file) {
        showToast('공유한 이미지를 읽지 못했어요 — 갤러리에서 다시 공유해 주세요', { duration: 5000 })
        return
      }
      setDetailId(null)
      setQuickReviewId(null)
      setPendingSmartQuery(null)
      setPendingCaptureFile(file)
      setModal({ open: true, place: null })
      if (pathname !== '/') navigate('/')
      showToast('공유한 이미지에서 장소를 찾고 있어요', { duration: 4000 })
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 원격 CRUD 작업을 큐에 넣어 순서대로 실행한다. 실패해도 앱은 그대로 동작(콘솔 경고 + 토스트) */
  const enqueueSync = useCallback(
    (task: () => Promise<void>, errorMessage = '클라우드 동기화에 실패했어요 — 이 기기에는 저장돼요') => {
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
          showToast(errorMessage)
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

  // ---------------- 공유방: 목록 · 장소 불러오기 · 실시간 · 동기화 ----------------

  /** 코스 목록을 상태와 localStorage 에 함께 저장 */
  const commitCourses = useCallback((next: Course[]) => {
    saveLocalCourses(next)
    setCourses(next)
  }, [])

  // 로그인하면 원격 코스(내 개인 코스 + 참여 중인 공유방 코스)를 불러와 이 기기의 코스와 합친다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser) {
      coursesSyncedUserRef.current = null
      return
    }
    if (coursesSyncedUserRef.current === authUser.id) return
    coursesSyncedUserRef.current = authUser.id
    const userId = authUser.id
    let cancelled = false
    void (async () => {
      try {
        const remote = await fetchRemoteCourses()
        if (cancelled) return
        const local = loadLocalCourses()
        const remoteIds = new Set(remote.map((c) => c.id))
        // 로그인 전 이 기기에만 저장했던 내 개인 코스(user_id 없음)는 클라우드에도 올려 준다
        const uploaded: Course[] = []
        for (const c of local) {
          if (remoteIds.has(c.id) || c.room_id || c.user_id) continue
          try {
            const promoted: Course = { ...c, user_id: userId }
            await insertRemoteCourse(promoted, userId)
            uploaded.push(promoted)
          } catch (err) {
            console.warn('[코코플레이스] 로컬 코스를 클라우드에 올리지 못했어요:', err)
          }
        }
        if (cancelled) return
        const byId = new Map<string, Course>()
        for (const c of remote) byId.set(c.id, c)
        for (const c of uploaded) byId.set(c.id, c)
        for (const c of local) {
          if (byId.has(c.id)) continue
          if (c.user_id && c.user_id !== userId) continue
          byId.set(c.id, c)
        }
        const merged = Array.from(byId.values()).sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || ''))
        commitCourses(merged)
      } catch (err) {
        console.warn('[코코플레이스] 코스 불러오기 실패:', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [authUser, commitCourses])

  /** 내가 참여 중인 공유방 목록을 다시 불러온다 */
  const refreshRooms = useCallback(async () => {
    if (!isSupabaseConfigured || !authUser) {
      setRooms([])
      setRoomsLoaded(false)
      return
    }
    try {
      const list = await fetchMyRooms(authUser.id)
      // localStorage 에 저장된 공유방 순서(coco_place_room_order_v1)로 정렬 — 방 목록과 모임방 바가 같은 순서를 본다
      const savedOrder = loadRoomOrder()
      const sorted = sortRoomsByOrder(list, savedOrder)
      const normalized = normalizeRoomOrder(sorted, savedOrder)
      if (normalized.join('\u0001') !== savedOrder.join('\u0001')) saveRoomOrder(normalized)
      setRooms(sorted)
      setRoomsLoaded(true)
      // 내가 나갔거나 삭제된 방을 보고 있었다면 🏠 내 장소로 돌아간다
      setActiveRoomId((prev) => (prev && !list.some((room) => room.id === prev) ? null : prev))
    } catch (err) {
      console.warn('[코코플레이스] 공유방 목록 불러오기 실패:', err)
      setRoomsLoaded(true)
    }
  }, [authUser])

  /** 공유방 전환 — 🏠 내 장소(null) 또는 공유방 id. 열려 있던 모달·필터는 정리한다 */
  const handleSelectRoom = useCallback((roomId: string | null) => {
    if (roomId === activeRoomIdRef.current) return
    setDetailId(null)
    setQuickReviewId(null)
    setModal({ open: false, place: null })
    setPendingSmartQuery(null)
    setPendingCaptureFile(null)
    setStatusFilter('all')
    setRoomPlaces([])
    roomSyncedRoomRef.current = null
    lastRoomSyncedRef.current = null
    setActiveRoomId(roomId)
  }, [])

  /** 공유방을 열어 `/rooms` 안의 그 방 모아보기(BoardPage)로 들어간다 — 모아보기(/)로 이동하지 않는다 */
  const openRoomDetail = useCallback(
    (roomId: string) => {
      handleSelectRoom(roomId)
      setRoomDetailOpen(true)
      navigate('/rooms')
    },
    [handleSelectRoom, navigate],
  )

  const openRoomModal = useCallback(
    (tab: RoomTab) => {
      if (!authUser) {
        setLoginOpen(true)
        return
      }
      setRoomModal({ open: true, tab })
    },
    [authUser],
  )

  const handleRoomCreated = useCallback(
    (created: Room) => {
      void refreshRooms()
      openRoomDetail(created.id)
      showToast(`「${created.emoji ? `${created.emoji} ` : ''}${created.name}」 방을 만들었어요 — 초대 링크로 친구를 불러 보세요`, {
        duration: 4000,
      })
    },
    [refreshRooms, openRoomDetail, showToast],
  )

  const handleRoomJoined = useCallback(
    (joined: Room) => {
      void refreshRooms()
      openRoomDetail(joined.id)
      showToast(`「${joined.emoji ? `${joined.emoji} ` : ''}${joined.name}」 공유방에 참여했어요`)
    },
    [refreshRooms, openRoomDetail, showToast],
  )

  const handleRoomLeft = useCallback(
    (roomId: string) => {
      if (activeRoomIdRef.current === roomId) handleSelectRoom(null)
      void refreshRooms()
      showToast('공유방에서 나왔어요')
    },
    [handleSelectRoom, refreshRooms, showToast],
  )

  const handleRoomDeleted = useCallback(
    (roomId: string) => {
      if (activeRoomIdRef.current === roomId) handleSelectRoom(null)
      void refreshRooms()
      showToast('공유방을 삭제했어요')
    },
    [handleSelectRoom, refreshRooms, showToast],
  )

  /** 공유방 순서 변경(방 목록 꾹 눌러 끌기 · 모임방 바 편집 모드) — 저장하고 두 화면에 즉시 반영 */
  const handleReorderRooms = useCallback((orderedIds: string[]) => {
    saveRoomOrder(orderedIds)
    setRooms((prev) => sortRoomsByOrder(prev, orderedIds))
  }, [])

  /** 스와이프 🗑️ · 칩 × 버튼 → 삭제/나가기 확인 창 열기 */
  const requestRoomRemove = useCallback(
    (room: Room) => {
      setRoomRemove({ room, action: isRoomOwner(room, authUser?.id) ? 'delete' : 'leave' })
    },
    [authUser],
  )

  /** 확인 창에서 확정 — 기존 RoomModal 과 같은 deleteRoom/leaveRoom 로직을 재사용한다 */
  const handleConfirmRoomRemove = useCallback(async (): Promise<{ error: string | null }> => {
    const target = roomRemove
    if (!target) return { error: null }
    if (!authUser) return { error: '로그인이 필요해요. 다시 로그인한 뒤 시도해 주세요.' }
    try {
      if (target.action === 'delete') await deleteRoom(target.room.id)
      else await leaveRoom(target.room.id, authUser.id)
      removeRoomFromOrder(target.room.id)
      setRoomRemove(null)
      setRoomEditReset((n) => n + 1)
      if (target.action === 'delete') handleRoomDeleted(target.room.id)
      else handleRoomLeft(target.room.id)
      return { error: null }
    } catch (err) {
      return { error: describeRoomError(err instanceof Error ? err.message : String(err)) }
    }
  }, [authUser, roomRemove, handleRoomDeleted, handleRoomLeft])

  // 로그인하면 내 공유방 목록을 불러오고, 로그아웃하면 공유방 상태를 비운다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser) {
      setRooms([])
      setRoomsLoaded(false)
      setActiveRoomId(null)
      setRoomPlaces([])
      roomSyncedRoomRef.current = null
      lastRoomSyncedRef.current = null
      return
    }
    void refreshRooms()
  }, [authUser, refreshRooms])

  // 초대 링크(?join=CODE)로 들어오면 코드를 기억해 두고 주소창을 정리한다
  useEffect(() => {
    const code = takeJoinCodeFromLocation()
    if (!code) return
    savePendingJoinCode(code)
    setPendingJoinCode(code)
  }, [])

  // 대기 중인 초대 코드가 있으면 로그인 완료되자마자 바로 참여한다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser || !pendingJoinCode) return
    if (pendingJoinRef.current) return
    pendingJoinRef.current = true
    const code = pendingJoinCode
    void (async () => {
      try {
        const joined = await joinRoomByCode(code)
        clearPendingJoinCode()
        setPendingJoinCode(null)
        await refreshRooms()
        openRoomDetail(joined.id)
        showToast(`「${joined.emoji ? `${joined.emoji} ` : ''}${joined.name}」 공유방에 참여했어요`)
      } catch (err) {
        clearPendingJoinCode()
        setPendingJoinCode(null)
        showToast(describeRoomError(err instanceof Error ? err.message : String(err)))
      } finally {
        pendingJoinRef.current = false
      }
    })()
  }, [pendingJoinCode, authUser, refreshRooms, openRoomDetail, showToast])

  // 초대 코드를 갖고 아직 로그인 전이면 로그인 모달을 열어 안내한다
  useEffect(() => {
    if (!isSupabaseConfigured || authUser || !pendingJoinCode) return
    setLoginOpen(true)
  }, [authUser, pendingJoinCode])

  // 🔔 알림을 눌러 들어온 딥링크(?room=<방 id>)를 읽어 두고 주소창을 정리한다
  useEffect(() => {
    const roomId = takeRoomFromLocation()
    if (roomId) setPendingPushRoomId(roomId)
  }, [])

  // 알림으로 들어온 방 id — 로그인해 방 목록이 준비되면 그 공유방을 바로 연다
  useEffect(() => {
    if (!pendingPushRoomId || !roomsLoaded) return
    const id = pendingPushRoomId
    const exists = roomsRef.current.some((room) => room.id === id)
    if (!exists) {
      if (authUser) {
        setPendingPushRoomId(null)
        showToast('알림의 공유방을 찾을 수 없어요 — 이미 나가거나 삭제된 방이에요')
      }
      return
    }
    setPendingPushRoomId(null)
    handleSelectRoom(id)
    setRoomDetailOpen(true)
    navigate('/rooms')
  }, [pendingPushRoomId, roomsLoaded, authUser, handleSelectRoom, navigate, showToast])

  // 앱이 열려 있을 때 알림을 누르면 서비스 워커가 보내는 메시지로 그 공유방을 바로 연다
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const onServiceWorkerMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; roomId?: string } | null
      if (!data || data.type !== 'coco-push-open') return
      const port = event.ports && event.ports[0]
      const roomId = typeof data.roomId === 'string' ? data.roomId : ''
      if (roomId) {
        if (authUser && roomsRef.current.some((room) => room.id === roomId)) {
          handleSelectRoom(roomId)
          setRoomDetailOpen(true)
          navigate('/rooms')
        } else {
          if (!authUser) setLoginOpen(true)
          setPendingPushRoomId(roomId)
        }
      }
      try {
        port?.postMessage({ ok: true })
      } catch {
        // 응답 포트가 이미 닫혔으면 무시
      }
    }
    navigator.serviceWorker.addEventListener('message', onServiceWorkerMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onServiceWorkerMessage)
  }, [authUser, handleSelectRoom, navigate])

  // 공유방을 보고 있으면: 그 방 장소·투표를 불러오고, Realtime + 탭 포커스 시 다시 불러와 최신으로 맞춘다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser || !activeRoomId) {
      setRoomPlaces([])
      setRoomVotes([])
      roomSyncedRoomRef.current = null
      lastRoomSyncedRef.current = null
      return
    }
    let cancelled = false
    const roomId = activeRoomId
    roomSyncedRoomRef.current = null
    lastRoomSyncedRef.current = null
    setRoomVotes([])

    const load = async (isInitial: boolean) => {
      try {
        const list = await fetchRoomPlaces(roomId)
        if (cancelled) return
        if (!isInitial && roomSyncPendingRef.current > 0) {
          // 내 변경을 올리는 중이면 잠시 후 다시 불러와 낙관적 화면을 덮지 않는다
          window.setTimeout(() => {
            if (!cancelled) void load(false)
          }, 400)
          return
        }
        setRoomPlaces(list)
        lastRoomSyncedRef.current = list
        if (isInitial) roomSyncedRoomRef.current = roomId
      } catch (err) {
        console.warn('[코코플레이스] 공유방 장소 불러오기 실패:', err)
        if (isInitial) showToast('공유방 장소를 불러오지 못했어요 — 잠시 후 다시 시도해 주세요')
      }
    }

    // 투표 불러오기 — 내가 방금 누른 표를 올리는 중이면 잠시 후 다시 불러온다
    const loadVotes = async (isInitial: boolean) => {
      try {
        const list = await fetchRoomVotes(roomId)
        if (cancelled) return
        if (!isInitial && voteSyncPendingRef.current > 0) {
          window.setTimeout(() => {
            if (!cancelled) void loadVotes(false)
          }, 400)
          return
        }
        setRoomVotes(list)
      } catch (err) {
        console.warn('[코코플레이스] 공유방 투표 불러오기 실패:', err)
        if (isInitial) showToast('공유방 투표를 불러오지 못했어요 — 잠시 후 다시 시도해 주세요')
      }
    }

    void load(true)
    void loadVotes(true)
    const unsubscribe = subscribeRoomPlaces(roomId, () => {
      window.setTimeout(() => {
        if (!cancelled) void load(false)
      }, 220)
    })
    const unsubscribeVotes = subscribeRoomVotes(roomId, () => {
      window.setTimeout(() => {
        if (!cancelled) void loadVotes(false)
      }, 220)
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        void load(false)
        void loadVotes(false)
      }
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      unsubscribe()
      unsubscribeVotes()
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [authUser, activeRoomId, showToast])

  // 공유방 장소가 바뀌면(추가·수정·삭제·체크·한줄평·순서) 바뀐 것만 Supabase 에 반영한다
  useEffect(() => {
    if (!isSupabaseConfigured || !authUser || !activeRoomId) return
    if (roomSyncedRoomRef.current !== activeRoomId) return
    const prev = lastRoomSyncedRef.current
    if (prev === null) {
      lastRoomSyncedRef.current = roomPlaces
      return
    }
    const diff = diffRoomPlaces(prev, roomPlaces)
    if (diff.inserts.length === 0 && diff.updates.length === 0 && diff.deletes.length === 0) return
    const roomId = activeRoomId
    const userId = authUser.id
    const authorName =
      activeRoomRef.current?.my_display_name?.trim() || authUser.email?.split('@')[0] || '나'
    const snapshot = roomPlaces
    // 큐에 넣기 전에 기준 목록을 먼저 옮겨 둔다 — 같은 변경이 다른 이유로(방 목록 갱신 등)
    // 효과가 다시 돌아도 중복 insert/update 되지 않게. 실패하면 되돌려 다음 변경에 다시 올린다.
    lastRoomSyncedRef.current = snapshot
    roomSyncPendingRef.current += 1
    enqueueSync(
      async () => {
        try {
          await deleteRemoteRoomPlaces(roomId, diff.deletes)
          await updateRemoteRoomPlaces(roomId, diff.updates)
          await insertRemoteRoomPlaces(roomId, userId, authorName, diff.inserts)
        } catch (err) {
          if (lastRoomSyncedRef.current === snapshot) lastRoomSyncedRef.current = prev
          throw err
        } finally {
          roomSyncPendingRef.current -= 1
        }
      },
      '공유방 동기화에 실패했어요 — 잠시 후 다시 시도해 주세요',
    )
  }, [roomPlaces, activeRoomId, authUser, enqueueSync])

  // ---------------- 모임원 투표 · 나들이 코스 핸들러 ----------------

  /** 공유방 장소 투표 토글 — 같은 버튼을 다시 누르면 취소, 반대 버튼을 누르면 바꾼다 */
  const handleVote = useCallback(
    (placeId: string, vote: VoteKind) => {
      const roomId = activeRoomIdRef.current
      const user = authUser
      if (!roomId || !user) {
        showToast('투표하려면 로그인이 필요해요')
        return
      }
      if (!isSupabaseConfigured) return
      const existing = roomVotes.find((v) => v.place_id === placeId && v.user_id === user.id) ?? null
      const place = roomPlacesRef.current.find((p) => p.id === placeId) ?? null
      const userName = activeRoomRef.current?.my_display_name?.trim() || user.email?.split('@')[0] || '모임원'
      const now = new Date().toISOString()
      const label = vote === 'want' ? '가고 싶어요 👍' : '패스 🤔'

      if (existing && existing.vote === vote) {
        // 같은 버튼 다시 누름 → 표 취소
        setRoomVotes((prev) => prev.filter((v) => !(v.place_id === placeId && v.user_id === user.id)))
        voteSyncPendingRef.current += 1
        enqueueSync(
          async () => {
            try {
              await deleteVote(placeId, user.id)
            } catch (err) {
              try {
                setRoomVotes(await fetchRoomVotes(roomId))
              } catch {
                // 다시 불러오지도 못하면 다음 포커스 때 맞춰진다
              }
              throw err
            } finally {
              voteSyncPendingRef.current -= 1
            }
          },
          '투표를 저장하지 못했어요 — 잠시 후 다시 시도해 주세요',
        )
        showToast(place ? `「${place.title}」 ${label} 표를 취소했어요` : '표를 취소했어요')
        return
      }

      const row: PlaceVote = {
        place_id: placeId,
        room_id: roomId,
        user_id: user.id,
        user_name: userName,
        vote,
        updated_at: now,
      }
      setRoomVotes((prev) => [...prev.filter((v) => !(v.place_id === placeId && v.user_id === user.id)), row])
      voteSyncPendingRef.current += 1
      enqueueSync(
        async () => {
          try {
            await upsertVote(row)
            // 같은 방 다른 멤버들에게 `여기 갈래?` 새 투표 알림 (fire-and-forget — 실패해도 투표 저장은 그대로)
            void notifyRoomMembers({
              roomId,
              kind: 'vote',
              itemTitle: place?.title ?? '장소',
              vote,
            })
          } catch (err) {
            try {
              setRoomVotes(await fetchRoomVotes(roomId))
            } catch {
              // 다시 불러오지도 못하면 다음 포커스 때 맞춰진다
            }
            throw err
          } finally {
            voteSyncPendingRef.current -= 1
          }
        },
        '투표를 저장하지 못했어요 — 잠시 후 다시 시도해 주세요',
      )
      showToast(place ? `「${place.title}」 ${label}에 투표했어요` : `${label}에 투표했어요`)
    },
    [authUser, roomVotes, enqueueSync, showToast],
  )

  /** 나들이 코스 저장 — 로그인 상태면 public.courses 에도 저장, 아니면 localStorage 에만 */
  const handleSaveCourse = useCallback(
    async (input: CourseSaveInput): Promise<{ ok: boolean; error?: string }> => {
      const now = new Date().toISOString()
      const user = authUser
      const roomId = activeRoomIdRef.current
      const prev = coursesRef.current
      const existing = input.id ? prev.find((c) => c.id === input.id) ?? null : null
      if (input.id && !existing) {
        return { ok: false, error: '코스를 찾을 수 없어요. 목록을 다시 열어 주세요.' }
      }
      const next: Course = existing
        ? { ...existing, title: input.title, course_date: input.course_date, stops: input.stops, updated_at: now }
        : {
            id: newCourseId(),
            user_id: user?.id ?? null,
            room_id: roomId,
            title: input.title,
            course_date: input.course_date,
            stops: input.stops,
            created_at: now,
            updated_at: now,
          }
      commitCourses([next, ...prev.filter((c) => c.id !== next.id)])
      if (user && isSupabaseConfigured) {
        try {
          if (existing) await updateRemoteCourse(next)
          else {
            await insertRemoteCourse(next, user.id)
            // 공유방에 새 나들이 코스가 올라오면 같은 방 다른 멤버들에게 알린다 (수정은 알리지 않음)
            if (next.room_id) {
              void notifyRoomMembers({
                roomId: next.room_id,
                kind: 'course',
                itemTitle: next.title,
                stopCount: next.stops.length,
              })
            }
          }
        } catch (err) {
          console.warn('[코코플레이스] 코스 클라우드 저장 실패:', err)
          showToast('코스를 클라우드에 저장하지 못했어요 — 이 기기에는 저장돼요')
        }
      }
      showToast(existing ? `「${next.title}」 코스를 수정했어요` : `「${next.title}」 나들이 코스를 저장했어요`)
      return { ok: true }
    },
    [authUser, commitCourses, showToast],
  )

  /** 나들이 코스 삭제 — 클라우드에 있으면 함께 지우고, 실패하면 되살린다 */
  const handleDeleteCourse = useCallback(
    async (course: Course): Promise<{ ok: boolean; error?: string }> => {
      commitCourses(coursesRef.current.filter((c) => c.id !== course.id))
      if (mapCourseId === course.id) setMapCourseId(null)
      if (authUser && isSupabaseConfigured && course.user_id) {
        try {
          await deleteRemoteCourse(course.id)
        } catch (err) {
          console.warn('[코코플레이스] 코스 클라우드 삭제 실패:', err)
          commitCourses([course, ...coursesRef.current.filter((c) => c.id !== course.id)])
          return { ok: false, error: '코스를 삭제하지 못했어요 — 잠시 후 다시 시도해 주세요.' }
        }
      }
      showToast(`「${course.title}」 코스를 삭제했어요`)
      return { ok: true }
    },
    [authUser, commitCourses, mapCourseId, showToast],
  )

  /** 코스 카드의 `포토맵에서 동선 보기` — 모달을 닫고 포토맵에서 숫자 핀·점선을 보여 준다 */
  const handleViewCourseOnMap = useCallback(
    (course: Course) => {
      setCoursesOpen(false)
      setCourseFocusId(null)
      setDetailId(null)
      setQuickReviewId(null)
      setMapCourseId(course.id)
      navigate('/map')
    },
    [navigate],
  )

  const handleCloseCourseRoute = useCallback(() => {
    setMapCourseId(null)
  }, [])

  const handleLogout = useCallback(async () => {
    // 로그아웃하면 이 기기의 푸시 구독을 이 계정에서 떼어 낸다 — 로그아웃한 계정으로 알림이 계속 가지 않게
    if (authUser) {
      try {
        await detachPushForUser(authUser.id)
      } catch {
        // 실패해도 로그아웃은 그대로 진행
      }
    }
    const { error } = await signOut()
    if (error) {
      showToast('로그아웃에 실패했어요')
      return
    }
    syncedUserIdRef.current = null
    lastSyncedRef.current = null
    coursesSyncedUserRef.current = null
    setAuthUser(null)
    setSyncStatus('idle')
    showToast('로그아웃했어요 — 이 기기의 장소는 그대로 남아 있어요')
  }, [authUser, showToast])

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
    if (quickReviewId && !activePlaces.some((p) => p.id === quickReviewId)) setQuickReviewId(null)
  }, [quickReviewId, activePlaces])

  // 알 수 없는 경로는 모아보기로 정리
  useEffect(() => {
    if (pathname !== '/' && pathname !== '/map' && pathname !== '/nearby' && pathname !== '/rooms') {
      navigate('/')
    }
  }, [pathname, navigate])

  /** 지금 보고 있는 목록(🏠 내 장소 또는 공유방 장소)만 갱신한다 — 두 목록은 섞이지 않는다 */
  const patchActivePlaces = useCallback((updater: (prev: Place[]) => Place[]) => {
    if (activeRoomIdRef.current) setRoomPlaces(updater)
    else setPlaces(updater)
  }, [])

  /**
   * 가볼 곳 위 / 다녀온 곳 아래로 순서를 한 번 정리한다.
   * 원탭 ✓ 토글 때는 부르지 않고, 초기 로드·탭/필터/보기 전환·모달 저장처럼 자연스러운 시점에만 부른다.
   */
  const normalizeOrder = useCallback(() => {
    patchActivePlaces((prev) => {
      const next = groupPlacesByStatus(prev)
      return next.every((p, i) => p.id === prev[i].id) ? prev : next
    })
  }, [patchActivePlaces])

  // `✏️ 한줄평` 버튼: 토스트·다른 모달을 닫고 한줄평 입력 팝업을 연다
  const handleOpenQuickReview = useCallback(
    (id: string) => {
      dismissToast()
      setDetailId(null)
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
      setPendingCaptureFile(null)
      setQuickReviewId(id)
    },
    [dismissToast],
  )

  const handleCloseQuickReview = useCallback(() => {
    setQuickReviewId(null)
  }, [])

  // 한줄평 저장 → 해당 장소 memo · updated_at 갱신 (내 장소면 localStorage, 공유방이면 Supabase 로 자동 동기화)
  const handleSaveQuickReview = useCallback(
    (id: string, memo: string) => {
      const now = new Date().toISOString()
      patchActivePlaces((prev) => prev.map((p) => (p.id === id ? { ...p, memo, updated_at: now } : p)))
      setQuickReviewId(null)
      showToast('한줄평을 남겼어요')
    },
    [showToast, patchActivePlaces],
  )

  const handleToggleVisited = useCallback(
    (id: string) => {
      const nowDate = new Date()
      const now = nowDate.toISOString()
      const target = activePlaces.find((p) => p.id === id)
      if (!target) return
      const wasVisited = target.status === 'visited'
      // 해제 직후 `되돌리기` 할 때 복원할 이전 방문 상태
      const previousVisit = { status: target.status, visited_at: target.visited_at, visit_logs: target.visit_logs }
      // 원탭 체크/해제: 배열 순서는 그 자리 그대로 두고 status·visited_at 만 바꾼다.
      // (즉시 그룹으로 점프하지 않아 실수로 눌러도 한 번 더 눌러 바로 해제할 수 있다)
      patchActivePlaces((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p
          if (p.status === 'visited') {
            // 체크 해제: 방문 상태·방문일·방문 기록을 함께 정리해 잘못 찍은 도장의 잔여 기록이 남지 않게 한다
            return { ...p, status: 'wish', visited_at: null, visit_logs: [], updated_at: now }
          }
          // wish → visited: 예전 기록과 상관없이 오늘 날짜로 새 방문 기록을 찍는다(예전 날짜 재사용 버그 제거)
          const fresh: Place = { ...p, status: 'wish', visited_at: null, visit_logs: [] }
          return appendVisitLog(fresh, makeVisitLog({ date: todayVisitDate(nowDate) }), nowDate)
        }),
      )
      if (wasVisited) {
        // 체크 해제(visited → wish): 실수로 해제했을 때를 위해 `되돌리기`를 4.5초 동안 함께 띄운다
        showToast(`「${target.title}」 다녀온 곳 해제`, {
          duration: 4500,
          actionLabel: '되돌리기',
          onAction: () => {
            const restoreTime = new Date().toISOString()
            patchActivePlaces((prev) =>
              prev.map((p) =>
                p.id === id
                  ? {
                      ...p,
                      status: previousVisit.status,
                      visited_at: previousVisit.visited_at,
                      visit_logs: previousVisit.visit_logs,
                      updated_at: restoreTime,
                    }
                  : p,
              ),
            )
            showToast('다녀온 곳을 되돌렸어요')
          },
        })
      } else {
        // 다녀온 곳 체크(wish → visited)에만 `✏️ 한줄평` 버튼을 함께 4.5초 동안 띄운다
        showToast('다녀온 곳으로 체크했어요 — 1회 방문', {
          duration: 4500,
          actionLabel: '한줄평',
          onAction: () => handleOpenQuickReview(id),
        })
      }
    },
    [activePlaces, showToast, handleOpenQuickReview, patchActivePlaces],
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
    setPendingCaptureFile(null)
    setModal({ open: true, place })
  }, [])

  const handleAdd = useCallback(() => {
    setDetailId(null)
    setQuickReviewId(null)
    setPendingSmartQuery(null)
    setPendingCaptureFile(null)
    setModal({ open: true, place: null })
  }, [])

  // 좌표·핀 기울기 등 제자리 수정 — 순서는 건드리지 않는다
  const handleUpdatePlace = useCallback((id: string, patch: Partial<Place>) => {
    patchActivePlaces((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch, updated_at: new Date().toISOString() } : p)),
    )
  }, [patchActivePlaces])

  /** `또 갈래` 토글 — 다시 가고 싶은 곳 표시 */
  const handleToggleRevisit = useCallback(
    (id: string) => {
      const target = activePlaces.find((p) => p.id === id)
      if (!target) return
      const next = target.revisit !== true
      handleUpdatePlace(id, { revisit: next })
      showToast(next ? `「${target.title}」 또 갈래에 담았어요` : `「${target.title}」 또 갈래 해제`)
    },
    [activePlaces, handleUpdatePlace, showToast],
  )

  /** `+ 또 다녀왔어요` — 날짜·메모·사진으로 방문 횟수 1회 추가 */
  const handleAddVisit = useCallback(
    (id: string, input: { date: string; memo: string; photos: string[] }) => {
      const nowDate = new Date()
      const target = activePlaces.find((p) => p.id === id)
      if (!target) return
      const nextCount = (target.status === 'visited' ? visitCount(target) : 0) + 1
      const log = makeVisitLog({ date: input.date, memo: input.memo, photos: input.photos })
      patchActivePlaces((prev) => prev.map((p) => (p.id === id ? appendVisitLog(p, log, nowDate) : p)))
      showToast(`「${target.title}」 ${nextCount}회차 방문을 기록했어요`)
    },
    [activePlaces, patchActivePlaces, showToast],
  )

  /** 방문 사진 한 장 삭제 (상세의 사진 크게 보기에서) */
  const handleRemoveVisitPhoto = useCallback(
    (id: string, logId: string, photoIndex: number) => {
      patchActivePlaces((prev) => prev.map((p) => (p.id === id ? removeVisitPhoto(p, logId, photoIndex) : p)))
    },
    [patchActivePlaces],
  )

  /** 방문 기록 한 건 삭제 — 마지막 기록을 지우면 미방문으로, 남은 기록이 있으면 최신 날짜로 맞춘다 */
  const handleRemoveVisitLog = useCallback(
    (id: string, logId: string) => {
      const target = activePlaces.find((p) => p.id === id)
      let becameWish = false
      patchActivePlaces((prev) =>
        prev.map((p) => {
          if (p.id !== id) return p
          const next = removeVisitLog(p, logId)
          if (next.status === 'wish') becameWish = true
          return next
        }),
      )
      if (becameWish) {
        showToast(target ? `「${target.title}」 방문 기록을 모두 지워 가볼 곳으로 되돌렸어요` : '방문 기록을 모두 지웠어요')
      } else {
        showToast('방문 기록을 삭제했어요')
      }
    },
    [activePlaces, patchActivePlaces, showToast],
  )

  /** 상세 창의 `공유` — 공개 정보만 담은 `?share=...` 링크를 공유 시트 또는 클립보드로 */
  const handleSharePlace = useCallback(
    async (place: Place) => {
      const url = buildShareUrl(place)
      const result = await shareOrCopy(url, place.title)
      if (result === 'shared') {
        showToast('공유 링크를 보냈어요')
      } else if (result === 'copied') {
        showToast('공유 링크를 복사했어요 — 원하는 곳에 붙여넣어 보세요', { duration: 4000 })
      } else if (result === 'failed') {
        showToast('공유 링크를 만들지 못했어요 — 다시 시도해 주세요')
      }
    },
    [showToast],
  )

  /** 공유 카드의 `내 코코플레이스에 담기` — 내 가볼 곳 목록에 새 장소로 저장 */
  const handleImportShared = useCallback(
    (shared: SharedPlace) => {
      const duplicate = findDuplicatePlace(placesRef.current, shared)
      if (duplicate) {
        showToast('이미 내 코코플레이스에 담겨 있어요')
        setSharedPlace(null)
        return
      }
      const place = sharedToPlace(shared)
      setPlaces((prev) => groupPlacesByStatus([place, ...prev]))
      setSharedPlace(null)
      showToast(`「${place.title}」을 내 코코플레이스에 담았어요`)
    },
    [showToast],
  )

  /** 공유 카드에서 중복일 때 — 내 목록의 그 장소 상세 보기 열기 */
  const handleOpenSharedExisting = useCallback(
    (place: Place) => {
      setSharedPlace(null)
      if (activeRoomIdRef.current) handleSelectRoom(null)
      if (pathname !== '/') navigate('/')
      setDetailId(place.id)
    },
    [handleSelectRoom, navigate, pathname],
  )

  /** 공유방에 장소를 담을 때 표시할 내 이름 — 그 방의 표시 이름 → 계정 이메일 앞부분 → '나' */
  const authorNameForRoom = useCallback(
    (roomId: string): string =>
      roomsRef.current.find((room) => room.id === roomId)?.my_display_name?.trim() ||
      authUser?.email?.split('@')[0] ||
      '나',
    [authUser],
  )

  /**
   * 장소 복사본을 대상(내 장소 null 또는 공유방 roomId)에 담는다.
   * - 내 장소: places 상태에 넣으면 저장 + 로그인 시 upsertRemotePlaces 동기화(기존 효과)가 따라온다
   * - 지금 보고 있는 공유방: roomPlaces 상태에 넣으면 diff 효과가 insertRemoteRoomPlaces 로 동기화한다
   * - 다른 공유방: 그 방 장소 수를 확인해 맨 뒤 sort_order 로 insertRemoteRoomPlaces 를 바로 올린다
   */
  const sendCopiesToTarget = useCallback(
    (sources: Place[], targetRoomId: string | null): number => {
      if (sources.length === 0) return 0
      if (targetRoomId === null) {
        const copies = sources.map((source) => copyPlaceToTarget(source, { roomId: null }))
        setPlaces((prev) => groupPlacesByStatus([...copies, ...prev]))
        return copies.length
      }
      const user = authUser
      const roomId = targetRoomId
      const authorName = authorNameForRoom(roomId)
      const copies = sources.map((source) =>
        copyPlaceToTarget(source, { roomId, userId: user?.id ?? null, authorName }),
      )
      // 알림 문구용 — 여러 곳을 한꺼번에 담으면 한 번만 알린다
      const summaryTitle = copies.length > 1 ? `${copies[0].title} 외 ${copies.length - 1}곳` : copies[0].title
      if (activeRoomIdRef.current === roomId) {
        setRoomPlaces((prev) => groupPlacesByStatus([...copies, ...prev]))
        // 방을 막 열어 초기 목록을 불러오기 전이면 상태가 덮일 수 있어 한 번 더 직접 올려 둔다
        if (user && isSupabaseConfigured && roomSyncedRoomRef.current !== roomId) {
          enqueueSync(async () => {
            await insertRemoteRoomPlaces(
              roomId,
              user.id,
              authorName,
              copies.map((place, i) => ({ place, sortOrder: i })),
            )
          }, '공유방 동기화에 실패했어요 — 잠시 후 다시 시도해 주세요')
        }
        if (user && isSupabaseConfigured) {
          // 같은 방 다른 멤버들에게 새 장소 알림 (fire-and-forget — 실패해도 담기는 그대로)
          void notifyRoomMembers({ roomId, kind: 'place', itemTitle: summaryTitle })
        }
        return copies.length
      }
      if (!user || !isSupabaseConfigured) {
        showToast('공유방에 담으려면 로그인이 필요해요')
        return 0
      }
      enqueueSync(async () => {
        let startOrder = 0
        try {
          startOrder = (await fetchRoomPlaces(roomId)).length
        } catch (err) {
          console.warn('[코코플레이스] 대상 공유방 장소 수 확인 실패:', err)
        }
        await insertRemoteRoomPlaces(
          roomId,
          user.id,
          authorName,
          copies.map((place, i) => ({ place, sortOrder: startOrder + i })),
        )
        // 다른 공유방에 담겼을 때도 그 방 멤버들에게 새 장소 알림
        void notifyRoomMembers({ roomId, kind: 'place', itemTitle: summaryTitle })
      }, '공유방 동기화에 실패했어요 — 잠시 후 다시 시도해 주세요')
      return copies.length
    },
    [authUser, authorNameForRoom, enqueueSync, showToast],
  )

  /** 상세 창의 `공유방에 담기` — 고른 공유방들에 이 장소의 복사본을 담는다 */
  const handleSendPlaceToRooms = useCallback(
    (place: Place, roomIds: string[]) => {
      if (!authUser) {
        showToast('공유방에 담으려면 로그인이 필요해요')
        return
      }
      const targets = roomIds.filter((id) => roomsRef.current.some((room) => room.id === id))
      if (targets.length === 0) return
      targets.forEach((roomId) => sendCopiesToTarget([place], roomId))
      if (targets.length === 1) {
        const room = roomsRef.current.find((r) => r.id === targets[0])
        const label = room ? `${room.emoji ? `${room.emoji} ` : ''}${room.name}` : '공유방'
        showToast(`「${place.title}」을 ${label}에 담았어요`)
      } else {
        showToast(`「${place.title}」을 공유방 ${targets.length}곳에 담았어요`)
      }
    },
    [authUser, sendCopiesToTarget, showToast],
  )

  /** 상세 창의 `내 장소에 담기` — 공유방 장소를 내 장소로 복사한다 */
  const handleCopyPlaceToMyPlaces = useCallback(
    (place: Place) => {
      if (findSamePlace(placesRef.current, place)) {
        showToast('이미 내 장소에 담겨 있어요')
        return
      }
      sendCopiesToTarget([place], null)
      showToast(`「${place.title}」을 내 장소에 담았어요`)
    },
    [sendCopiesToTarget, showToast],
  )

  /** `공유방에 담기` 시트가 방별 중복을 확인할 때 쓰는 조회 — 지금 보고 있는 방은 메모리 목록을 그대로 준다 */
  const loadRoomPlacesForSend = useCallback(async (roomId: string): Promise<Place[]> => {
    if (activeRoomIdRef.current === roomId) return roomPlacesRef.current
    return fetchRoomPlaces(roomId)
  }, [])

  /** `내 장소에서 가져오기` 모달의 `N곳 담기` — 고른 내 장소들을 지금 공유방에 복사한다 */
  const handleImportFromMyPlaces = useCallback(
    (roomId: string, placeIds: string[]) => {
      const sources = placeIds
        .map((id) => placesRef.current.find((place) => place.id === id))
        .filter((place): place is Place => Boolean(place))
      if (sources.length === 0) {
        setImportOpen(false)
        return
      }
      const room = roomsRef.current.find((r) => r.id === roomId)
      const label = room ? `${room.emoji ? `${room.emoji} ` : ''}${room.name}` : '공유방'
      sendCopiesToTarget(sources, roomId)
      if (sources.length === 1) showToast(`「${sources[0].title}」을 ${label}에 담았어요`)
      else showToast(`내 장소 ${sources.length}곳을 ${label}에 담았어요`)
      setImportOpen(false)
    },
    [sendCopiesToTarget, showToast],
  )

  const handleSavePlace = useCallback(
    (data: PlaceFormData, existingId: string | null, chosenTargetRoomId?: string | null) => {
      const now = new Date().toISOString()
      const activeRoomIdNow = activeRoomIdRef.current
      if (existingId) {
        patchActivePlaces((prev) =>
          groupPlacesByStatus(
            prev.map((p) => {
              if (p.id !== existingId) return p
              let next: Place = { ...p, ...data, updated_at: now }
              if (data.status === 'visited') {
                const dateKey = visitDateKey(data.visited_at) || todayVisitDate()
                if (p.status !== 'visited') {
                  // 가볼 곳 → 다녀온 곳: 남아 있던 기록은 정리하고 새 방문일로 1회 기록을 남긴다
                  next = { ...next, visit_logs: [makeVisitLog({ date: dateKey })] }
                } else {
                  // 이미 다녀온 곳: 방문일(visited_at)을 바꿨다면 가장 최근 방문 기록의 날짜도 함께 옮긴다
                  const synced = syncVisitDate(next, dateKey, new Date(now))
                  next = { ...synced, updated_at: now }
                }
              } else if (p.status === 'visited' || (p.visit_logs ?? []).length > 0) {
                // 가볼 곳으로 되돌리면 방문 기록·방문일도 함께 정리한다
                next = { ...next, visit_logs: [], visited_at: null }
              }
              return next
            }),
          ),
        )
        showToast('장소를 저장했어요')
      } else {
        // 새 장소의 저장 위치 — 선택하지 않았으면 지금 보고 있는 곳(내 장소 또는 그 공유방)
        const targetRoomId = chosenTargetRoomId === undefined ? activeRoomIdNow : chosenTargetRoomId
        const placeBase: Place = {
          id: newPlaceId(),
          ...data,
          revisit: false,
          visit_logs:
            data.status === 'visited'
              ? [makeVisitLog({ date: visitDateKey(data.visited_at) || todayVisitDate() })]
              : [],
          created_at: now,
          updated_at: now,
        }
        if (targetRoomId === null) {
          setPlaces((prev) => groupPlacesByStatus([placeBase, ...prev]))
          showToast(activeRoomIdNow ? '내 장소에 장소를 담았어요' : '새 장소를 담았어요')
        } else if (targetRoomId === activeRoomIdNow) {
          const place: Place = {
            ...placeBase,
            room_id: targetRoomId,
            author_name: authorNameForRoom(targetRoomId),
            user_id: authUser?.id ?? null,
          }
          setRoomPlaces((prev) => groupPlacesByStatus([place, ...prev]))
          if (authUser && isSupabaseConfigured) {
            // 같은 방 다른 멤버들에게 새 장소 알림 (fire-and-forget — 실패해도 저장은 그대로)
            void notifyRoomMembers({ roomId: targetRoomId, kind: 'place', itemTitle: place.title })
          }
          showToast('공유방에 장소를 담았어요')
        } else if (authUser && isSupabaseConfigured) {
          // 지금 보지 않는 다른 공유방에 고른 경우 — 그 방 목록 맨 뒤에 바로 insert 한다
          const user = authUser
          const roomId = targetRoomId
          const authorName = authorNameForRoom(roomId)
          const place: Place = { ...placeBase, room_id: roomId, author_name: authorName, user_id: user.id }
          const room = roomsRef.current.find((r) => r.id === roomId)
          enqueueSync(async () => {
            let startOrder = 0
            try {
              startOrder = (await fetchRoomPlaces(roomId)).length
            } catch (err) {
              console.warn('[코코플레이스] 대상 공유방 장소 수 확인 실패:', err)
            }
            await insertRemoteRoomPlaces(roomId, user.id, authorName, [{ place, sortOrder: startOrder }])
            // 그 방 멤버들에게도 새 장소 알림
            void notifyRoomMembers({ roomId, kind: 'place', itemTitle: place.title })
          }, '공유방 동기화에 실패했어요 — 잠시 후 다시 시도해 주세요')
          showToast(`「${room?.emoji ? `${room.emoji} ` : ''}${room?.name ?? '공유방'}」에 장소를 담았어요`)
        } else {
          showToast('공유방에 담으려면 로그인이 필요해요')
        }
      }
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
      setPendingCaptureFile(null)
    },
    [showToast, patchActivePlaces, authorNameForRoom, authUser, enqueueSync],
  )

  const handleDeletePlace = useCallback(
    (id: string) => {
      const roomId = activeRoomIdRef.current
      const list = roomId ? roomPlacesRef.current : placesRef.current
      const target = list.find((p) => p.id === id)
      if (roomId && target) {
        // 공유방에서는 본인 장소 또는 방장만 삭제할 수 있다 (서버 RLS 와 같은 규칙을 먼저 안내)
        const room = roomsRef.current.find((r) => r.id === roomId)
        const isOwner = room?.owner_id === authUser?.id
        const isMine = !target.user_id || target.user_id === authUser?.id
        if (!isOwner && !isMine) {
          setModal({ open: false, place: null })
          setPendingSmartQuery(null)
          setPendingCaptureFile(null)
          showToast('방장만 다른 사람이 담은 장소를 삭제할 수 있어요')
          return
        }
      }
      patchActivePlaces((prev) => prev.filter((p) => p.id !== id))
      setModal({ open: false, place: null })
      setPendingSmartQuery(null)
      setPendingCaptureFile(null)
      showToast(target ? `「${target.title}」 삭제했어요` : '장소를 삭제했어요')
    },
    [authUser, showToast, patchActivePlaces],
  )

  // 꾹 누르기 편집 모드에서 드래그로 바뀐 순서를 현재 목록에 반영 (내 장소는 localStorage, 공유방은 Supabase 로 자동 저장)
  const handleReorderPlaces = useCallback((orderedIds: string[]) => {
    patchActivePlaces((prev) => {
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
  }, [patchActivePlaces])

  // 모아보기 ↔ 포토맵 탭을 오갈 때도 가볼 곳 위 / 다녀온 곳 아래로 한 번 정리
  const handleNavigate = useCallback(
    (to: string) => {
      const target = to.replace(/\/+$/, '') || '/'
      normalizeOrder()
      if (target === '/rooms') {
        // 「공유방」 탭을 누르면 방 안에 있었더라도 공유방 목록(RoomsPage)부터 보여 준다
        setRoomDetailOpen(false)
      } else if (target === '/') {
        // 「모아보기」 탭은 내 장소 전용 화면 — 보던 공유방이 있으면 activeRoomId 를 null 로 되돌린다
        setRoomDetailOpen(false)
        if (activeRoomIdRef.current) handleSelectRoom(null)
      }
      navigate(to)
    },
    [navigate, normalizeOrder, handleSelectRoom],
  )

  /** 모바일 하단 탭바 「모아보기」 — 공유방을 보고 있었더라도 내 장소로 돌아가고 상태 필터를 전체로 되돌린다 */
  const handleBoardHome = useCallback(() => {
    normalizeOrder()
    setRoomDetailOpen(false)
    if (activeRoomIdRef.current) handleSelectRoom(null)
    if (pathname !== '/') navigate('/')
    setStatusFilter('all')
  }, [pathname, navigate, normalizeOrder, handleSelectRoom])

  /** 내 주변 「위치 찍기」 — 포토맵으로 가서 그 장소를 위치 찍기 모드로 연다 */
  const handlePickOnMap = useCallback(
    (place: Place) => {
      setDetailId(null)
      setQuickReviewId(null)
      setPendingPlacingId(place.id)
      handleNavigate('/map')
    },
    [handleNavigate],
  )

  /** 공유방 목록에서 방을 고르면 `/rooms` 안에 머문 채 그 방의 모아보기(BoardPage)로 들어간다 */
  const handleOpenRoomFromList = useCallback(
    (roomId: string) => {
      normalizeOrder()
      openRoomDetail(roomId)
    },
    [normalizeOrder, openRoomDetail],
  )

  /** 공유방 목록의 「모임 나들이 코스」 카드 — 그 공유방 맥락으로 나들이 코스 모달을 바로 연다 */
  const handleOpenRoomCourse = useCallback(
    (course: Course) => {
      if (course.room_id) handleSelectRoom(course.room_id)
      setCourseFocusId(course.id)
      setCoursesOpen(true)
    },
    [handleSelectRoom],
  )

  /** 공유방 안 왼쪽 위 ← 공유방 버튼 — 보던 방은 activeRoomId 에 그대로 둔 채 공유방 목록으로 돌아간다 */
  const handleBackToRoomList = useCallback(() => {
    setRoomDetailOpen(false)
  }, [])

  // 보고 있던 공유방이 사라지면(나가기·삭제·로그아웃) 방 화면을 닫고 공유방 목록으로 돌려보낸다
  useEffect(() => {
    if (!activeRoomId && roomDetailOpen) setRoomDetailOpen(false)
  }, [activeRoomId, roomDetailOpen])

  // 공유방이 바뀌거나 내 장소로 돌아가면 `내 장소 가져오기` 모달을 닫는다
  useEffect(() => {
    if (!activeRoomId && importOpen) setImportOpen(false)
  }, [activeRoomId, importOpen])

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

  /** 내 정보 → 데이터 백업·복원: 내 장소(로컬 저장)를 JSON 파일로 내려받는다 */
  const handleExportPlaces = useCallback(() => {
    const { count } = downloadBackupFile(placesRef.current)
    showToast(count > 0 ? `장소 ${count}곳을 JSON 파일로 내보냈어요` : '내보낼 장소가 없어 빈 백업 파일을 만들었어요')
  }, [showToast])

  /** 내 정보 → 데이터 백업·복원: JSON 파일을 읽어 기존 장소와 합친다(중복 id 는 건너뜀, 로그인 상태면 자동 동기화) */
  const handleImportPlaces = useCallback(async (file: File): Promise<BackupImportResult> => {
    try {
      const text = await file.text()
      const parsed = parseBackupText(text)
      if (!parsed.ok) return { ok: false, message: parsed.error }
      const merged = mergeBackupPlaces(placesRef.current, parsed.entries)
      if (merged.added > 0) {
        setPlaces(groupPlacesByStatus(merged.places))
      }
      const parts = [
        merged.added > 0 ? `장소 ${merged.added}곳을 가져왔어요` : '새로 추가할 장소가 없어요',
      ]
      if (merged.skipped > 0) parts.push(`이미 있는 ${merged.skipped}곳은 건너뜀`)
      if (parsed.invalid > 0) parts.push(`읽지 못한 항목 ${parsed.invalid}개`)
      const message = parts.join(' · ')
      showToast(message)
      return { ok: true, message, added: merged.added, skipped: merged.skipped, invalid: parsed.invalid }
    } catch (err) {
      console.warn('[코코플레이스] 백업 파일 가져오기 실패:', err)
      return { ok: false, message: '파일을 읽지 못했어요. 다시 시도해 주세요.' }
    }
  }, [showToast])

  // 플로팅 + 버튼은 편집 모드이거나 모달(장소 등록·수정, 상세 보기, 한줄평 팝업, AI 설정, 로그인, 약관, 비밀번호, 탈퇴 확인, 공유방, 나들이 코스) · 포토맵 미리보기 카드가 열려 있으면 숨긴다
  const showFab =
    !boardEditing &&
    !modal.open &&
    !detailPlace &&
    !quickReviewPlace &&
    !sharedPlace &&
    !apiKeyOpen &&
    !loginOpen &&
    !legalTab &&
    !passwordModal.open &&
    !deleteAccountOpen &&
    !roomModal.open &&
    !roomRemove &&
    !myInfoOpen &&
    !rouletteOpen &&
    !footprintOpen &&
    !mapPreviewOpen &&
    !coursesOpen &&
    !importOpen

  /** 모아보기·포토맵 상단 공유방 전환 바 */
  const renderRoomBar = (variant: 'board' | 'map') => (
    <RoomBar
      rooms={rooms}
      activeRoomId={activeRoomId}
      activeRoom={activeRoom}
      isLoggedIn={Boolean(authUser)}
      currentUserId={authUser?.id ?? null}
      onSelectRoom={handleSelectRoom}
      onOpenRoomModal={openRoomModal}
      onRequireLogin={() => setLoginOpen(true)}
      onReorderRooms={handleReorderRooms}
      onRequestRemoveRoom={requestRoomRemove}
      editResetSignal={roomEditReset}
      suspended={roomRemove !== null}
      variant={variant}
    />
  )

  /** 모아보기(BoardPage) — `inRoomTab` 이면 `/rooms` 안의 공유방 화면(뒤로가기 헤더 + 초대·멤버 버튼)으로 그린다 */
  const renderBoardPage = (inRoomTab: boolean) => (
    <BoardPage
      places={activePlaces}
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
      roomBar={
        inRoomTab && activeRoom ? (
          <RoomBackHeader room={activeRoom} onBack={handleBackToRoomList} onImport={() => setImportOpen(true)} />
        ) : activeRoomId ? (
          renderRoomBar('board')
        ) : null
      }
      roomContext={activeRoom ? { name: activeRoom.name, emoji: activeRoom.emoji } : null}
      voteStats={voteStatsByPlace}
      onVote={activeRoomId ? handleVote : undefined}
      onOpenCourses={() => {
        setCourseFocusId(null)
        setCoursesOpen(true)
      }}
      onOpenRoulette={() => setRouletteOpen(true)}
      onOpenFootprint={() => setFootprintOpen(true)}
      onOpenRoomInfo={activeRoom ? () => openRoomModal('info') : undefined}
      onImportFromMyPlaces={activeRoom ? () => setImportOpen(true) : undefined}
    />
  )

  // localStorage + IndexedDB(사진) 복원이 끝나기 전에는 빈 목록을 저장하지 않도록 잠깐 로딩 화면을 보여 준다
  if (!placesReady) {
    return (
      <div className="app-shell">
        <div className="app-loading" role="status" aria-live="polite">
          <span className="app-loading-dot" aria-hidden="true" />
          장소를 불러오는 중…
        </div>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <TopBar
        pathname={pathname}
        navigate={handleNavigate}
        isSupabaseConfigured={isSupabaseConfigured}
        user={authUser}
        syncStatus={syncStatus}
        resolvedTheme={resolvedTheme}
        onToggleTheme={handleToggleTheme}
        onAdd={handleAdd}
        onOpenMyInfo={() => setMyInfoOpen(true)}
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
        placeCount={places.length}
        onOpenFootprint={() => setFootprintOpen(true)}
        visitedCount={visitedCount}
        onExportData={handleExportPlaces}
        onImportData={handleImportPlaces}
        suspended={legalTab !== null || passwordModal.open || deleteAccountOpen}
        push={push}
        onTogglePush={push.toggle}
      />

      <LoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onEmailLogin={signInWithEmailPassword}
        onEmailSignUp={signUpWithEmailPassword}
        onPasswordReset={requestPasswordReset}
        onOpenLegal={setLegalTab}
        suspended={legalTab !== null}
        inviteNotice={
          pendingJoinCode ? `초대 코드 ${pendingJoinCode} — 로그인하면 바로 공유방에 참여돼요` : null
        }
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

      <RoomModal
        open={roomModal.open}
        initialTab={roomModal.tab}
        room={activeRoom}
        currentUserId={authUser?.id ?? null}
        onClose={() => setRoomModal((prev) => ({ ...prev, open: false }))}
        onCreated={handleRoomCreated}
        onJoined={handleRoomJoined}
        onLeft={handleRoomLeft}
        onDeleted={handleRoomDeleted}
        suspended={legalTab !== null}
      />

      <RoomRemoveModal
        open={roomRemove !== null}
        room={roomRemove?.room ?? null}
        action={roomRemove?.action ?? 'leave'}
        onClose={() => setRoomRemove(null)}
        onConfirm={handleConfirmRoomRemove}
      />

      <main>
        {pathname === '/map' ? (
          <MapPage
            places={activePlaces}
            onUpdatePlace={handleUpdatePlace}
            onEdit={handleEdit}
            onPreviewOpenChange={setMapPreviewOpen}
            initialPlacingId={pendingPlacingId}
            onInitialPlacingConsumed={() => setPendingPlacingId(null)}
            roomBar={activeRoomId ? renderRoomBar('map') : null}
            courseRoute={mapCourse}
            onCloseCourseRoute={handleCloseCourseRoute}
          />
        ) : pathname === '/nearby' ? (
          <NearbyPage
            places={activePlaces}
            onOpenDetail={handleOpenDetail}
            onPickOnMap={handlePickOnMap}
            onAdd={handleAdd}
            roomBar={activeRoomId ? renderRoomBar('board') : null}
            roomContext={activeRoom ? { name: activeRoom.name, emoji: activeRoom.emoji } : null}
            onOpenRoulette={() => setRouletteOpen(true)}
          />
        ) : pathname === '/rooms' ? (
          roomDetailOpen && activeRoom ? (
            renderBoardPage(true)
          ) : (
            <RoomsPage
              rooms={rooms}
              isLoggedIn={Boolean(authUser)}
              isSupabaseConfigured={isSupabaseConfigured}
              currentUserId={authUser?.id ?? null}
              onSelectRoom={handleOpenRoomFromList}
              onCreateRoom={() => openRoomModal('create')}
              onJoinRoom={() => openRoomModal('join')}
              onLogin={() => setLoginOpen(true)}
              onReorderRooms={handleReorderRooms}
              onRequestRemoveRoom={requestRoomRemove}
              roomCourses={roomCourses}
              onOpenCourse={handleOpenRoomCourse}
              push={push}
              onTogglePush={push.toggle}
            />
          )
        ) : (
          renderBoardPage(false)
        )}
      </main>

      <PlaceDetailModal
        place={detailPlace}
        onClose={handleCloseDetail}
        onEdit={handleEdit}
        onToggleVisited={handleToggleVisited}
        onToggleRevisit={handleToggleRevisit}
        onAddVisit={handleAddVisit}
        onRemoveVisitPhoto={handleRemoveVisitPhoto}
        onRemoveVisitLog={handleRemoveVisitLog}
        onShare={(place) => void handleSharePlace(place)}
        onNotify={showToast}
        voteStats={detailPlace && activeRoomId && voteStatsByPlace ? voteStatsByPlace.get(detailPlace.id) ?? EMPTY_VOTE_STATS : null}
        onVote={activeRoomId ? (vote) => { if (detailPlace) handleVote(detailPlace.id, vote) } : undefined}
        rooms={rooms}
        activeRoomId={activeRoomId}
        loadRoomPlaces={loadRoomPlacesForSend}
        onSendToRooms={handleSendPlaceToRooms}
        onCopyToMyPlaces={handleCopyPlaceToMyPlaces}
      />

      <RoomImportModal
        open={importOpen && activeRoom !== null}
        room={activeRoom}
        myPlaces={places}
        roomPlaces={roomPlaces}
        onClose={() => setImportOpen(false)}
        onImport={handleImportFromMyPlaces}
      />

      <CoursesModal
        open={coursesOpen}
        onClose={() => {
          setCoursesOpen(false)
          setCourseFocusId(null)
        }}
        courses={sortedCourses}
        places={activePlaces}
        activeRoomId={activeRoomId}
        activeRoom={activeRoom}
        rooms={rooms}
        userId={authUser?.id ?? null}
        focusCourseId={courseFocusId}
        onSaveCourse={handleSaveCourse}
        onDeleteCourse={handleDeleteCourse}
        onViewOnMap={handleViewCourseOnMap}
        onNotify={showToast}
      />

      <ShareCardModal
        shared={sharedPlace}
        duplicate={sharedDuplicate}
        onClose={() => setSharedPlace(null)}
        onImport={handleImportShared}
        onOpenExisting={handleOpenSharedExisting}
      />

      <RecommendModal
        open={rouletteOpen}
        places={activePlaces}
        onClose={() => setRouletteOpen(false)}
        onOpenDetail={(place) => {
          setRouletteOpen(false)
          handleOpenDetail(place)
        }}
        onNotify={showToast}
      />

      <FootprintPosterModal
        open={footprintOpen}
        places={places}
        onClose={() => setFootprintOpen(false)}
        onNotify={showToast}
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
        initialCaptureFile={pendingCaptureFile}
        rooms={rooms}
        activeRoomId={activeRoomId}
        onClose={() => {
          setModal({ open: false, place: null })
          setPendingSmartQuery(null)
          setPendingCaptureFile(null)
        }}
        onSave={handleSavePlace}
        onDelete={handleDeletePlace}
        onOpenApiKeys={() => setApiKeyOpen(true)}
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
        editing={boardEditing}
        onBoardHome={handleBoardHome}
        onNavigate={handleNavigate}
        onAdd={handleAdd}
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
