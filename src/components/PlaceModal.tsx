import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { ApiKeys, ExtractedInfo, Place, PlaceStatus, Room } from '../types'
import { CATEGORY_SUGGESTIONS, REGION_SUGGESTIONS } from '../types'
import { MissingOgEndpointError, fetchLinkMeta } from '../lib/og'
import {
  KakaoPlaceSearchError,
  buildKakaoQuery,
  searchKakaoPlace,
  searchNearbyKakaoPlace,
  suggestCategoryFromKakao,
} from '../lib/kakao'
import type { KakaoImage, KakaoPlace, NearbyPlace } from '../lib/kakao'
import { describeGeolocationError, formatDistance, getCurrentPosition } from '../lib/geo'
import { suggestCategoryFromText } from '../lib/category'
import { parsePlaceText } from '../lib/textPlaceParser'
import type { ParsedPlaceText } from '../lib/textPlaceParser'
import { recognizeTextLocally } from '../lib/ocr'
import { isMapUrl } from '../lib/mapLinks'
import { useBodyScrollLock } from '../lib/scrollLock'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useVisualViewportFit } from '../lib/useVisualViewportFit'
import { compressImageFile, formatBytes } from '../lib/imageCompress'
import { PRESET_TAGS, orderTags } from '../lib/tags'
import {
  NoApiKeyError,
  cropImageByBox,
  extractFromCapture,
  getEffectiveKeys,
  hasAnyApiKey,
  parseExtractedJson,
} from '../lib/vision'
import { CoverFallback } from './CoverFallback'
import {
  CameraIcon,
  CheckIcon,
  ChevronDownIcon,
  ClipboardIcon,
  CloseIcon,
  FolderIcon,
  HomeIcon,
  KeyIcon,
  LinkIcon,
  MapTabIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TagIcon,
  TrashIcon,
} from './Icons'

export interface PlaceFormData {
  title: string
  summary: string
  region: string
  category: string
  status: PlaceStatus
  visited_at: string | null
  memo: string
  url: string
  map_url: string
  phone: string
  image_url: string
  lat: number | null
  lng: number | null
  pin_rotation: number
  /** 실용 태그 (아이 동반 · 주차 편함 · 실내/비 오는 날 …) */
  tags: string[]
}

interface PlaceModalProps {
  open: boolean
  place: Place | null
  keys: ApiKeys
  /** API 키 모달이 위에 떠 있을 때 true (Esc/배경클릭으로 함께 닫히지 않게) */
  suspended?: boolean
  onClose: () => void
  /** 저장 — 새 장소일 때 targetRoomId( null = 내 장소, 값 = 그 공유방 )가 함께 온다 */
  onSave: (data: PlaceFormData, existingId: string | null, targetRoomId?: string | null) => void
  onDelete: (id: string) => void
  /** 키 없이 사진 자동 채우기를 하려 할 때 배너의 [AI 설정] 버튼으로 ApiKeyModal 열기 */
  onOpenApiKeys: () => void
  /** 공유 단축어(?add_url=) 등으로 넘어온 링크/검색어 — 모달이 열리면 입력칸에 넣고 자동 채우기를 한 번 실행한다 */
  initialSmartQuery?: string | null
  /** 안드로이드(갤럭시) 이미지 공유로 넘어온 캡처·갤러리 사진 — 모달이 열리면 바로 무료 OCR(또는 AI 추출)을 시작한다 */
  initialCaptureFile?: File | null
  /** 모달 위에 잠깐 뜨는 토스트 안내(클립보드 권한 거부 등) */
  onNotify?: (message: string) => void
  /** 참여 중인 공유방 목록 — 새 장소 등록 시 `저장 위치` 칩(내 장소 + 참여한 공유방)을 보여 준다 */
  rooms?: Room[]
  /** 지금 보고 있는 공유방 id (null 이면 내 장소) — 저장 위치 기본값 */
  activeRoomId?: string | null
}

interface Draft {
  url: string
  map_url: string
  phone: string
  title: string
  summary: string
  image_url: string
  region: string
  category: string
  status: PlaceStatus
  visited_date: string
  memo: string
  lat: string
  lng: string
  pin_rotation: number
  tags: string[]
}

interface Banner {
  kind: 'ok' | 'warn' | 'error' | 'info'
  text: string
}

function todayLocalDate(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function dateFromIso(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function draftFromPlace(place: Place | null): Draft {
  if (!place) {
    return {
      url: '',
      map_url: '',
      phone: '',
      title: '',
      summary: '',
      image_url: '',
      region: '',
      category: '',
      status: 'wish',
      visited_date: '',
      memo: '',
      lat: '',
      lng: '',
      pin_rotation: randomPinRotation(),
      tags: [],
    }
  }
  // 구버전 데이터: url 칸에 지도 도메인 주소만 있으면 지도 링크(map_url)로 옮겨 보여 줍니다.
  const storedMapUrl = (place.map_url ?? '').trim()
  const legacyMapUrl = !storedMapUrl && isMapUrl(place.url) ? place.url.trim() : ''
  return {
    url: legacyMapUrl ? '' : place.url,
    map_url: storedMapUrl || legacyMapUrl,
    phone: (place.phone ?? '').trim(),
    title: place.title,
    summary: place.summary,
    image_url: place.image_url,
    region: place.region,
    category: place.category,
    status: place.status,
    visited_date: place.status === 'visited' ? dateFromIso(place.visited_at) || todayLocalDate() : dateFromIso(place.visited_at),
    memo: place.memo,
    lat: place.lat !== null ? String(place.lat) : '',
    lng: place.lng !== null ? String(place.lng) : '',
    pin_rotation: place.pin_rotation,
    tags: [...(place.tags ?? [])],
  }
}

function clampRotation(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.max(-5, Math.min(5, n))
}

/** 새 장소의 기본 핀 기울기 — -5~5° 사이 무작위 값(0.1° 단위) */
function randomPinRotation(): number {
  return Math.round((Math.random() * 10 - 5) * 10) / 10
}

/** 글 안에서 첫 번째 http/https URL 을 꺼낸다(끝에 붙은 문장부호는 떼어 낸다) */
const URL_IN_TEXT_RE = /https?:\/\/[^\s<>"'`]+/i
function extractFirstUrl(text: string): string | null {
  const match = text.match(URL_IN_TEXT_RE)
  if (!match) return null
  const url = match[0].replace(/[),.;!?\]}]+$/g, '')
  return /^https?:\/\//i.test(url) ? url : null
}

/** URL 을 붙여넣거나 📋 버튼을 누른 뒤 자동 채우기까지 기다리는 짧은 간격(ms) */
const SMART_AUTOFILL_DELAY_MS = 180

/** 토씨·공백·기호를 뗀 비교용 문자열 (주소·장소명 매칭에 사용) */
function normalizeForMatch(value: string): string {
  return value.toLowerCase().replace(/[\s\-·,.'"()[\]{}]/g, '')
}

/** 두 주소가 같은 곳을 가리키는지 느슨하게 비교한다 */
function isSimilarAddress(a: string, b: string): boolean {
  const na = normalizeForMatch(a)
  const nb = normalizeForMatch(b)
  if (!na || !nb) return false
  if (na === nb || na.includes(nb) || nb.includes(na)) return true
  const lastNumberA = (a.match(/\d+(?:-\d+)?/g) ?? []).pop() ?? ''
  const lastNumberB = (b.match(/\d+(?:-\d+)?/g) ?? []).pop() ?? ''
  return Boolean(lastNumberA && lastNumberA === lastNumberB && /(?:로|길)/.test(na))
}

/**
 * 자유 텍스트에서 파싱한 장소명·주소와 가장 잘 맞는 카카오 후보를 고릅니다.
 * 주소가 같으면 가장 높은 점수, 이름이 같으면 다음 점수. 확실한 후보가 없으면 null.
 */
function pickBestParsedCandidate(places: KakaoPlace[], parsed: ParsedPlaceText): KakaoPlace | null {
  if (places.length === 0) return null
  const addressNorm = parsed.address ? normalizeForMatch(parsed.address) : ''
  const addressNumbers = parsed.address ? (parsed.address.match(/\d+(?:-\d+)?/g) ?? []).join('') : ''
  const regionNorm = parsed.region ? normalizeForMatch(parsed.region) : ''
  const titleNorm = parsed.title ? normalizeForMatch(parsed.title) : ''
  const titleWithoutRegion = regionNorm && titleNorm.includes(regionNorm) ? titleNorm.replace(regionNorm, '') : titleNorm

  let best: KakaoPlace | null = null
  let bestScore = 0
  for (const place of places) {
    let score = 0
    const roadNorm = normalizeForMatch(place.roadAddress)
    const landNorm = normalizeForMatch(place.address)
    if (addressNorm) {
      if (isSimilarAddress(parsed.address ?? '', place.roadAddress || place.address)) score += 10
      else if (addressNumbers.length >= 3 && (roadNorm.includes(addressNumbers) || landNorm.includes(addressNumbers))) score += 4
    }
    const nameNorm = normalizeForMatch(place.name)
    if (titleNorm) {
      if (nameNorm === titleNorm || (titleWithoutRegion.length >= 2 && nameNorm === titleWithoutRegion)) score += 6
      else if (titleWithoutRegion.length >= 2 && nameNorm.includes(titleWithoutRegion)) score += 4
      else if (titleNorm.includes(nameNorm) && nameNorm.length >= 2) score += 4
    }
    // 주차장·충전소 같은 부대 시설 후보는 같은 이름이어도 뒤로 미룬다
    if (/(주차장|충전소|화장실|정류소|정류장|입구|매표소)/.test(place.name)) score -= 4
    if (best === null || score > bestScore) {
      best = place
      bestScore = score
    }
  }
  return bestScore >= 5 ? best : null
}

type ConnKey = 'map' | 'url' | 'phone'

/** URL 에서 사람이 읽기 쉬운 짧은 이름을 만듭니다. 예) instagram.com → 인스타, blog.naver.com → 네이버 블로그 */
function describeLinkHost(raw: string): string {
  const url = raw.trim()
  if (!url) return ''
  if (url.startsWith('data:')) return '등록됨'
  let host = ''
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return '등록됨'
  }
  if (!host) return '등록됨'
  if (host === 'instagram.com' || host.endsWith('.instagram.com') || host === 'instagr.am') return '인스타'
  if (host === 'blog.naver.com' || host.endsWith('.blog.naver.com')) return '네이버 블로그'
  if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') return '유튜브'
  if (host === 'smartstore.naver.com' || host === 'store.naver.com') return '스마트스토어'
  if (host === 'map.kakao.com' || host.endsWith('.map.kakao.com') || host === 'kakao.com' || host.endsWith('.kakao.com')) return '카카오맵'
  if (host === 'map.naver.com' || host.endsWith('.map.naver.com') || host === 'naver.me') return '네이버지도'
  if (host === 'maps.app.goo.gl' || host.endsWith('.maps.app.goo.gl')) return '구글지도'
  return host
}

export function PlaceModal({
  open,
  place,
  keys,
  suspended = false,
  initialSmartQuery = null,
  initialCaptureFile = null,
  onClose,
  onSave,
  onDelete,
  onOpenApiKeys,
  onNotify,
  rooms = [],
  activeRoomId = null,
}: PlaceModalProps) {
  const [draft, setDraft] = useState<Draft>(() => draftFromPlace(place))
  const draftRef = useRef<Draft>(draft)
  draftRef.current = draft
  // 새 장소의 저장 위치 — null 이면 내 장소, 값이 있으면 그 공유방 (기본값은 지금 보고 있는 곳)
  const [targetRoomId, setTargetRoomId] = useState<string | null>(activeRoomId ?? null)

  const [formError, setFormError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  // 하단 연결 상태 칩(지도 링크·SNS/홈페이지·전화번호) 중 펼쳐 둔 칸
  const [expandedConn, setExpandedConn] = useState<ConnKey | null>(null)
  // 「더 적기」 - 한 줄 요약·내 메모·대표 이미지 접기/펼치기 (수정 또는 값이 있으면 펼쳐 둔다)
  const [detailsOpen, setDetailsOpen] = useState(false)

  // 링크 확인
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkMsg, setLinkMsg] = useState<Banner | null>(null)

  // 캡처 자동 채우기
  const [captureDataUrl, setCaptureDataUrl] = useState('')
  // 무료 OCR 용 고해상도 사본 (긴 변 1600px) — 720px 압축본은 작은 글씨 인식률이 떨어진다
  const [captureOcrUrl, setCaptureOcrUrl] = useState('')
  const [captureMime, setCaptureMime] = useState('image/png')
  const [captureName, setCaptureName] = useState('')
  const [captureBytes, setCaptureBytes] = useState(0)
  const [captureSqueezed, setCaptureSqueezed] = useState(false)
  const [captureBusy, setCaptureBusy] = useState(false)
  const [captureProgress, setCaptureProgress] = useState('')
  const [captureMsg, setCaptureMsg] = useState<Banner | null>(null)
  const [captureDetails, setCaptureDetails] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const captureInputRef = useRef<HTMLInputElement | null>(null)
  /** 이미지 공유(initialCaptureFile)로 이미 글자 인식을 시작한 파일 — 같은 파일로 두 번 실행하지 않는다 */
  const initialCaptureHandledRef = useRef<File | null>(null)

  // 대표 이미지 업로드
  const [imageBusy, setImageBusy] = useState(false)
  const [imagePreviewError, setImagePreviewError] = useState(false)
  const [imageCompressNote, setImageCompressNote] = useState('')
  const imageInputRef = useRef<HTMLInputElement | null>(null)

  // 통합 검색·등록 바 (장소·주소·링크·JSON·본문 입력, 🔍 자동 판별 실행)
  const [smartText, setSmartText] = useState('')
  const [barMsg, setBarMsg] = useState<Banner | null>(null)
  const pasteTimerRef = useRef<number | null>(null)
  const smartInputRef = useRef<HTMLTextAreaElement | null>(null)
  /** 공유 단축어(?add_url= · ?add_text=) 자동 실행을 한 번만 하기 위한 기억 */
  const autoQueryRanRef = useRef<string | null>(null)
  /** 카테고리 칸이 링크 자동 분류로 채워진 값인지 — 사용자가 직접 고치면 false, 카카오 후보가 더 정확하면 덮어쓴다 */
  const categoryAutoRef = useRef(false)
  /** 장소명·주소 칸이 자유 텍스트 파서로 채워진 값인지 — 사용자가 직접 고치면 false, 카카오 후보가 더 정확하면 덮어쓴다 */
  const autoTitleRef = useRef(false)
  const autoRegionRef = useRef(false)

  // 장소·주소·사진 통합 검색
  const [kakaoBusy, setKakaoBusy] = useState(false)
  const [kakaoPlaces, setKakaoPlaces] = useState<KakaoPlace[]>([])
  const [kakaoImages, setKakaoImages] = useState<KakaoImage[]>([])
  const [kakaoSelectedId, setKakaoSelectedId] = useState('')
  const [kakaoQueryUsed, setKakaoQueryUsed] = useState('')
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({})
  const kakaoAbortRef = useRef<AbortController | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  /** 자동으로 대표 이미지에 넣어 둔 URL — 사용자가 직접 고른 사진이 아니면 다른 장소를 골랐을 때 바꿔 준다 */
  const autoImageUrlRef = useRef('')

  // 📍 내 위치 주변 찾기 (새 장소 추가 모드) — 현재 위치 주변 장소를 거리순으로 가져와 한 번에 담기
  const [nearbyBusy, setNearbyBusy] = useState(false)
  const [nearbyPhase, setNearbyPhase] = useState<'locating' | 'searching'>('locating')
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlace[]>([])
  const [nearbyRadius, setNearbyRadius] = useState<number | null>(null)
  const [nearbyNotice, setNearbyNotice] = useState<Banner | null>(null)
  const [nearbySelectedId, setNearbySelectedId] = useState('')
  /** 주변 목록에서 1곳을 고르면 목록을 접어 1줄 요약 바로 줄인다 — 다시 탭하면 펼침 */
  const [nearbyCollapsed, setNearbyCollapsed] = useState(false)
  const nearbyAbortRef = useRef<AbortController | null>(null)

  // 모달 열림/대상 변경 시 초기화
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort()
      kakaoAbortRef.current?.abort()
      nearbyAbortRef.current?.abort()
      return
    }
    const next = draftFromPlace(place)
    setDraft(next)
    draftRef.current = next
    categoryAutoRef.current = false
    autoTitleRef.current = false
    autoRegionRef.current = false
    setFormError('')
    setConfirmDelete(false)
    setExpandedConn(null)
    setDetailsOpen(
      Boolean(place) ||
        Boolean(next.summary.trim() || next.memo.trim() || next.image_url.trim() || next.tags.length > 0),
    )
    setLinkMsg(null)
    setLinkBusy(false)
    setCaptureDataUrl('')
    setCaptureOcrUrl('')
    setCaptureMime('image/png')
    setCaptureName('')
    setCaptureBytes(0)
    setCaptureSqueezed(false)
    setCaptureBusy(false)
    setCaptureProgress('')
    setCaptureMsg(null)
    setCaptureDetails('')
    setImageBusy(false)
    setImagePreviewError(false)
    setImageCompressNote('')
    setSmartText('')
    setBarMsg(null)
    if (pasteTimerRef.current !== null) {
      window.clearTimeout(pasteTimerRef.current)
      pasteTimerRef.current = null
    }
    setKakaoBusy(false)
    setKakaoPlaces([])
    setKakaoImages([])
    setKakaoSelectedId('')
    setKakaoQueryUsed('')
    setBrokenImages({})
    autoImageUrlRef.current = ''
    setNearbyBusy(false)
    setNearbyPhase('locating')
    setNearbyPlaces([])
    setNearbyRadius(null)
    setNearbyNotice(null)
    setNearbySelectedId('')
    setNearbyCollapsed(false)
    setTargetRoomId(activeRoomId ?? null)
    abortRef.current?.abort()
    abortRef.current = null
    kakaoAbortRef.current?.abort()
    kakaoAbortRef.current = null
    nearbyAbortRef.current?.abort()
    nearbyAbortRef.current = null
  }, [open, place, activeRoomId])

  // 안드로이드(갤럭시) 이미지 공유로 넘어온 캡처·갤러리 사진 — 모달이 열리면 바로 압축하고
  // 무료 OCR(또는 AI 키가 있으면 AI 추출) → 파싱 → 카카오 검색 자동 채우기를 시작한다
  useEffect(() => {
    if (!open) return
    const file = initialCaptureFile ?? null
    if (!file) return
    if (initialCaptureHandledRef.current === file) return
    initialCaptureHandledRef.current = file
    void acceptCaptureFile(file, { autoExtract: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialCaptureFile])

  // 이미지 URL 바뀌면 프리뷰 오류 초기화
  useEffect(() => {
    setImagePreviewError(false)
  }, [draft.image_url])

  // 통합 입력칸(여러 줄 textarea)이 붙여넣은 본문 줄 수에 맞춰 최대 3줄 높이까지 늘어난다
  useEffect(() => {
    if (!open) return
    const el = smartInputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 116)}px`
  }, [open, smartText])

  // 자동 추출·링크 채우기·사진 선택 등으로 요약·메모·대표 이미지 중 하나라도 값이 생기면 「더 적기」를 펼친다
  useEffect(() => {
    if (!open) return
    if (draft.summary.trim() || draft.memo.trim() || draft.image_url.trim() || draft.tags.length > 0) setDetailsOpen(true)
  }, [open, draft.summary, draft.memo, draft.image_url, draft.tags.length])

  // iOS Safari 뒷페이지 스크롤 완전 잠금 (참조 카운트 — 모달 전환 시 스크롤 위치 유지)
  useBodyScrollLock(open)
  // 헤더·그랩 핸들에서만 아래로 쓸어내리면 닫기 — 본문 스와이프로는 시트가 내려가지 않게 고정
  useSwipeToDismiss(sheetRef, open, onClose, { headerOnly: true })
  // iOS 키보드가 올라와도 입력칸이 가려지지 않게 보이는 영역에 맞춘다 (+ 포커스 시 입력칸을 가운데로)
  useVisualViewportFit(open, sheetRef)

  // 장소 담기 창 — 본문을 위/아래로 스와이프해도 시트가 흔들리거나 내려가지 않게 고정한다(iOS 고무줄 바운스 차단).
  // · 내용이 짧아 스크롤할 곳이 없으면 본문 터치 이동을 막고
  // · 스크롤되는 영역도 맨 위에서 더 당기거나 맨 아래에서 더 밀어 올리는 바운스만 막는다(입력칸·일반 스크롤은 그대로).
  useEffect(() => {
    if (!open) return
    const sheet = sheetRef.current
    if (!sheet) return

    let tracking = false
    let startX = 0
    let startY = 0

    const findScroller = (target: Element): HTMLElement | null => {
      let el: Element | null = target
      while (el && el !== sheet) {
        if (el instanceof HTMLElement) {
          const oy = window.getComputedStyle(el).overflowY
          if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return el
        }
        el = el.parentElement
      }
      return null
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        tracking = false
        return
      }
      const t = e.touches[0]
      startX = t.clientX
      startY = t.clientY
      tracking = e.target instanceof Element && e.target.closest('.modal-body') !== null
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1) return
      const target = e.target
      if (!(target instanceof Element)) return
      // 여러 줄 입력칸처럼 안에서 세로로 스크롤할 내용이 있는 입력 요소는 그 스크롤을 허용한다
      const inputEl = target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')
      if (inputEl instanceof HTMLElement) {
        const oy = window.getComputedStyle(inputEl).overflowY
        if ((oy === 'auto' || oy === 'scroll') && inputEl.scrollHeight > inputEl.clientHeight + 1) return
      }
      const t = e.touches[0]
      const dx = t.clientX - startX
      const dy = t.clientY - startY
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
      if (Math.abs(dy) <= Math.abs(dx)) return
      const scroller = findScroller(target)
      if (scroller) {
        const atTop = scroller.scrollTop <= 0
        const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
        if ((dy > 0 && !atTop) || (dy < 0 && !atBottom)) return
      }
      if (e.cancelable) e.preventDefault()
    }

    const onTouchEnd = () => {
      tracking = false
    }

    sheet.addEventListener('touchstart', onTouchStart, { passive: true })
    sheet.addEventListener('touchmove', onTouchMove, { passive: false })
    sheet.addEventListener('touchend', onTouchEnd, { passive: true })
    sheet.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      sheet.removeEventListener('touchstart', onTouchStart)
      sheet.removeEventListener('touchmove', onTouchMove)
      sheet.removeEventListener('touchend', onTouchEnd)
      sheet.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [open])

  // Esc 닫기
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !suspended) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
    }
  }, [open, suspended, onClose])

  // 모달이 열려 있을 때 클립보드 이미지 붙여넣기(Ctrl+V) 지원
  useEffect(() => {
    if (!open) return
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            void acceptCaptureFile(file)
          }
          break
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // 언마운트/닫힘 시 진행 중 요청·예약된 자동 채우기 타이머 취소
  useEffect(() => {
    return () => {
      abortRef.current?.abort()
      kakaoAbortRef.current?.abort()
      nearbyAbortRef.current?.abort()
      if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current)
    }
  }, [])

  const update = useCallback(<K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: value }
      draftRef.current = next
      return next
    })
  }, [])

  const acceptCaptureFile = async (file: File, options: { autoExtract?: boolean } = {}) => {
    if (!file.type.startsWith('image/')) {
      setCaptureMsg({ kind: 'error', text: '이미지 파일만 올릴 수 있어요. (PNG, JPG, WebP 등)' })
      return
    }
    const maxBytes = 20 * 1024 * 1024
    if (file.size > maxBytes) {
      setCaptureMsg({ kind: 'error', text: '캡처 이미지가 너무 커요. 20MB 이하 이미지를 올려 주세요.' })
      return
    }
    try {
      // 긴 변 720px·WebP(미지원 시 JPEG) 품질 0.72 로 초경량 압축 (저장 용량·전송량 절약)
      const compressed = await compressImageFile(file, { maxEdge: 720, quality: 0.72 })
      setCaptureDataUrl(compressed.dataUrl)
      setCaptureMime(compressed.mime)
      setCaptureBytes(compressed.bytes)
      setCaptureSqueezed(compressed.squeezed)
      setCaptureName(file.name || '붙여넣은 이미지')
      setCaptureMsg(null)
      setCaptureDetails('')
      setCaptureProgress('')
      // 무료 글자 인식(OCR)용 고해상도 사본 — 작은 글씨까지 읽으려면 720px 압축본으로는 부족하다
      let ocrUrl = compressed.dataUrl
      try {
        const hi = await compressImageFile(file, { maxEdge: 1600, quality: 0.9, maxBytes: 0 })
        ocrUrl = hi.dataUrl
      } catch {
        // 고해상도 사본을 못 만들면 압축본으로 대신 읽는다
      }
      setCaptureOcrUrl(ocrUrl)
      // AI 키가 없으면 캡처를 고른 순간 무료 OCR 로 바로 읽어 채운다
      if (!hasAnyApiKey(keys)) {
        void runFreeOcr(ocrUrl)
      } else if (options.autoExtract) {
        // 이미지 공유로 들어온 캡처는 AI 키가 있으면 AI 추출까지 바로 시작한다
        void handleExtract({ dataUrl: compressed.dataUrl, mimeType: compressed.mime })
      }
    } catch (err) {
      setCaptureMsg({ kind: 'error', text: err instanceof Error ? err.message : '이미지를 읽지 못했어요.' })
    }
  }

  const handleCaptureInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void acceptCaptureFile(file)
    e.target.value = ''
  }

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setFormError('대표 이미지는 이미지 파일만 올릴 수 있어요.')
      return
    }
    if (file.size > 20 * 1024 * 1024) {
      setFormError('대표 이미지 파일이 너무 커요(20MB 이하). 20MB 를 넘는 파일은 URL 을 직접 입력해 주세요.')
      return
    }
    setImageBusy(true)
    try {
      // 긴 변 720px·WebP(미지원 시 JPEG) 품질 0.72 로 자동 초경량 압축 — Supabase 500MB 무료 용량 절약
      const compressed = await compressImageFile(file, { maxEdge: 720, quality: 0.72 })
      autoImageUrlRef.current = ''
      update('image_url', compressed.dataUrl)
      setImageCompressNote(
        `${compressed.width}×${compressed.height}px · ${compressed.mime === 'image/webp' ? 'WebP' : 'JPEG'} · ${formatBytes(compressed.bytes)}로 자동 압축했어요 (원본 ${formatBytes(compressed.originalBytes)}${compressed.squeezed ? ' · 품질 조정' : ''})`,
      )
      setFormError('')
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '이미지를 읽지 못했어요.')
    } finally {
      setImageBusy(false)
    }
  }

  /** 대표 이미지가 비어 있으면 카카오 이미지 후보의 첫 번째를 자동으로 넣습니다. */
  const autoPickFirstImageIfEmpty = (images: KakaoImage[]): string => {
    const first = images[0]
    if (!first || draftRef.current.image_url.trim()) return ''
    const next = { ...draftRef.current, image_url: first.imageUrl }
    draftRef.current = next
    setDraft(next)
    setImagePreviewError(false)
    autoImageUrlRef.current = first.imageUrl
    return '대표 이미지가 비어 있어 첫 번째 사진을 자동으로 넣었어요(다른 사진을 누르면 바뀌어요).'
  }

  /**
   * 장소 후보를 골랐을 때 지도 링크·좌표·지역·전화번호·메모(주소)를 채웁니다.
   * SNS·홈페이지 링크(url)는 이미 값이 있으면 그대로 두고, 비어 있을 때만 후보의 homepageUrl 로 채웁니다.
   * preferParsed: 자유 텍스트 파서가 채운 장소명·주소를 카카오 공식 이름·도로명 주소로 다듬는다.
   * overwrite: 📍 내 위치 주변 찾기에서 고른 장소로 장소명·카테고리·주소·전화번호를 그대로 덮어쓴다(다른 주변 장소를 연달아 고를 때도 값이 바뀌도록).
   */
  const applyKakaoPlace = (candidate: KakaoPlace, options?: { preferParsed?: boolean; overwrite?: boolean }) => {
    const preferParsed = Boolean(options?.preferParsed)
    const overwrite = Boolean(options?.overwrite)
    const prev = draftRef.current
    const next: Draft = { ...prev }
    const filled: string[] = []
    const kept: string[] = []

    if (candidate.placeUrl) {
      next.map_url = candidate.placeUrl
      filled.push('지도 링크(카카오맵)')
    }
    const candidateHomepage = (candidate.homepageUrl ?? '').trim()
    if (candidateHomepage && !prev.url.trim()) {
      next.url = candidateHomepage
      filled.push('SNS · 홈페이지')
    } else if (prev.url.trim()) {
      kept.push('SNS · 홈페이지 링크')
    }
    const candidatePhone = candidate.phone.trim()
    if (candidatePhone && (overwrite || !prev.phone.trim())) {
      if (next.phone.trim() !== candidatePhone) {
        next.phone = candidatePhone
        filled.push('전화번호')
      }
    } else if (candidatePhone && prev.phone.trim() !== candidatePhone) {
      kept.push('전화번호')
    }
    if (candidate.name) {
      if (overwrite) {
        if (next.title.trim() !== candidate.name) {
          next.title = candidate.name
          filled.push('장소명')
        }
      } else if (preferParsed && autoTitleRef.current) {
        if (next.title.trim() !== candidate.name) {
          next.title = candidate.name
          filled.push('장소명(카카오 공식 이름)')
        }
      } else if (!next.title.trim()) {
        next.title = candidate.name
        filled.push('장소명')
      }
    }
    const prevCategory = next.category.trim()
    if (overwrite) {
      const suggested = suggestCategoryFromKakao(candidate.category)
      if (suggested && suggested !== prevCategory) {
        next.category = suggested
        categoryAutoRef.current = true
        filled.push('카테고리')
      }
    } else if (!prevCategory || categoryAutoRef.current) {
      const suggested = suggestCategoryFromKakao(candidate.category)
      if (suggested && suggested !== prevCategory) {
        next.category = suggested
        categoryAutoRef.current = true
        filled.push('카테고리')
      }
    }
    // 주소 / 지역 칸에는 상세 주소를 그대로 저장한다(예: '경북 성주군 월항면 주산로 454').
    // 상세 주소가 없을 때만 API가 추론한 짧은 지역명('성주' 등)을 쓴다.
    const detailedAddress = (candidate.roadAddress || candidate.address).trim()
    const preferCandidateAddress =
      preferParsed && autoRegionRef.current && detailedAddress && isSimilarAddress(prev.region, detailedAddress)
    if (overwrite) {
      const regionValue = (detailedAddress || candidate.region).trim()
      if (regionValue && next.region.trim() !== regionValue) {
        next.region = regionValue
        filled.push(detailedAddress ? '주소 / 지역(주소)' : '지역')
      }
    } else if (preferCandidateAddress) {
      if (next.region.trim() !== detailedAddress) {
        next.region = detailedAddress
        filled.push('주소 / 지역(도로명)')
      }
    } else if (!next.region.trim()) {
      const region = (detailedAddress || candidate.region).trim()
      if (region) {
        next.region = region
        filled.push(detailedAddress ? '주소 / 지역(주소)' : '지역')
      }
    } else {
      kept.push('주소 / 지역')
    }

    if (Number.isFinite(candidate.lat) && Number.isFinite(candidate.lng)) {
      next.lat = String(Number(candidate.lat.toFixed(6)))
      next.lng = String(Number(candidate.lng.toFixed(6)))
      filled.push('좌표(lat·lng)')
    }

    // 내 메모에는 주소를 자동으로 넣지 않는다.
    if (next.memo.trim()) kept.push('메모')

    draftRef.current = next
    setDraft(next)
    setKakaoSelectedId(candidate.id)

    // 채운 내용은 입력칸에 바로 보이므로 긴 초록색 완료 배너는 띄우지 않는다(오류·경고 배너만 남긴다).
    // 이전 검색의 오류·안내가 남아 있으면 지운다.
    setBarMsg(null)
  }

  const handleKakaoPlaceClick = (candidate: KakaoPlace) => {
    autoPickFirstImageIfEmpty(kakaoImages)
    // 자유 텍스트 파서가 채운 값이면 다른 후보를 골라도 이름·주소를 함께 바꿔 준다
    applyKakaoPlace(candidate, { preferParsed: autoTitleRef.current || autoRegionRef.current })
  }

  const applyKakaoImage = (image: KakaoImage) => {
    autoImageUrlRef.current = ''
    const next = { ...draftRef.current, image_url: image.imageUrl }
    draftRef.current = next
    setDraft(next)
    setImagePreviewError(false)
    // 미리보기로 바로 보이므로 완료 배너는 띄우지 않는다
    setBarMsg(null)
  }

  const handleKakaoSearch = async (
    queryOverride?: string,
    options?: { autoPickParsed?: ParsedPlaceText },
  ) => {
    const query = (queryOverride ?? '').trim() || buildKakaoQuery(draftRef.current.title, draftRef.current.region)
    if (!query) {
      setBarMsg({ kind: 'error', text: '먼저 장소명이나 도로명·지번 주소(또는 지역)를 입력해 주세요.' })
      return
    }
    kakaoAbortRef.current?.abort()
    const controller = new AbortController()
    kakaoAbortRef.current = controller
    setKakaoBusy(true)
    setBarMsg(null)
    setKakaoPlaces([])
    setKakaoImages([])
    setKakaoSelectedId('')
    setKakaoQueryUsed(query)
    setBrokenImages({})
    try {
      const result = await searchKakaoPlace(query, controller.signal)
      setKakaoPlaces(result.places)
      setKakaoImages(result.images)

      if (result.places.length === 0 && result.images.length === 0) {
        const detail = result.imageError ? ` (사진 검색: ${result.imageError.message})` : ''
        setBarMsg({
          kind: 'warn',
          text: `'${query}' 에 해당하는 장소·주소를 찾지 못했어요. 장소명이나 도로명·지번 주소(예: 성주순환로1길 8-3)를 조금 더 정확히 적어 다시 시도해 주세요.${detail}`,
        })
        return
      }

      const autoNote = autoPickFirstImageIfEmpty(result.images)
      const imageNote = autoNote || (result.images.length > 0 ? '마음에 드는 사진을 누르면 대표 이미지가 바뀌어요.' : '')
      const imageErrNote = result.imageError ? ` 사진 검색 일부가 실패했어요: ${result.imageError.message}` : ''
      const showImageError = () => {
        if (result.imageError) {
          setBarMsg({ kind: 'warn', text: `사진 검색 일부가 실패했어요: ${result.imageError.message}` })
        }
      }

      // 자유 텍스트(인스타·블로그 본문·OCR)에서 찾은 장소명·주소와 일치하는 후보가 있으면 바로 채운다
      if (options?.autoPickParsed && result.places.length > 0) {
        const best = pickBestParsedCandidate(result.places, options.autoPickParsed)
        if (best) {
          applyKakaoPlace(best, { preferParsed: true })
          showImageError()
          return
        }
      }

      if (result.places.length === 1) {
        applyKakaoPlace(result.places[0])
        showImageError()
        return
      }

      const head =
        result.places.length > 0
          ? `장소 후보 ${result.places.length}곳을 찾았어요. 맞는 곳을 누르면 지도 링크·좌표·주소 / 지역·전화번호·홈페이지가 채워져요(SNS · 홈페이지 링크는 이미 있으면 유지).`
          : '장소 후보는 없고 사진 후보만 찾았어요.'
      setBarMsg({
        kind: result.places.length > 0 ? 'info' : 'warn',
        text: [head, imageNote, imageErrNote].filter(Boolean).join(' '),
      })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      const msg = err instanceof Error ? err.message : String(err)
      setBarMsg({ kind: 'error', text: `검색 실패: ${msg}` })
    } finally {
      if (kakaoAbortRef.current === controller) {
        kakaoAbortRef.current = null
        setKakaoBusy(false)
      }
    }
  }

  /** 📍 내 위치 주변 찾기 — 현재 위치를 받아 주변 음식점·카페·관광명소·문화시설을 거리순으로 가져온다 */
  const handleNearbySearch = async () => {
    if (nearbyBusy) return
    nearbyAbortRef.current?.abort()
    const controller = new AbortController()
    nearbyAbortRef.current = controller
    setNearbyBusy(true)
    setNearbyPhase('locating')
    setNearbyNotice(null)
    setNearbySelectedId('')
    setNearbyCollapsed(false)
    try {
      const pos = await getCurrentPosition()
      if (controller.signal.aborted) return
      setNearbyPhase('searching')
      const result = await searchNearbyKakaoPlace(pos.lat, pos.lng, controller.signal)
      if (controller.signal.aborted) return
      setNearbyRadius(result.radiusUsed)
      setNearbyPlaces(result.places)
      if (result.places.length === 0) {
        setNearbyNotice({
          kind: 'warn',
          text: `현재 위치 주변 ${result.radiusUsed}m 안에 음식점·카페·관광명소·문화시설이 없어요.`,
        })
      }
    } catch (err) {
      if ((err instanceof DOMException && err.name === 'AbortError') || controller.signal.aborted) return
      setNearbyPlaces([])
      setNearbyRadius(null)
      setNearbyNotice({
        kind: 'error',
        text: err instanceof KakaoPlaceSearchError ? err.message : describeGeolocationError(err),
      })
    } finally {
      if (nearbyAbortRef.current === controller) {
        nearbyAbortRef.current = null
        setNearbyBusy(false)
      }
    }
  }

  /** 주변 목록에서 고른 장소의 대표 이미지 후보를 기존 장소 검색처럼 찾는다(실패해도 장소 채우기는 그대로 둔다) */
  const searchNearbyImages = async (candidate: KakaoPlace) => {
    const query = buildKakaoQuery(candidate.name, candidate.region)
    if (!query) return
    kakaoAbortRef.current?.abort()
    const controller = new AbortController()
    kakaoAbortRef.current = controller
    setKakaoBusy(true)
    setKakaoPlaces([])
    setKakaoImages([])
    setKakaoQueryUsed(query)
    setBrokenImages({})
    try {
      const result = await searchKakaoPlace(query, controller.signal)
      if (kakaoAbortRef.current !== controller) return
      setKakaoImages(result.images)
      const autoNote = autoPickFirstImageIfEmpty(result.images)
      if (autoNote) {
        setBarMsg((prevMsg) =>
          prevMsg ? { ...prevMsg, text: `${prevMsg.text} 대표 사진을 자동으로 넣었어요.` } : prevMsg,
        )
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      // 대표 사진 검색이 실패해도 장소 채우기는 그대로 둔다
    } finally {
      if (kakaoAbortRef.current === controller) {
        kakaoAbortRef.current = null
        setKakaoBusy(false)
      }
    }
  }

  /**
   * 📍 내 위치 주변 찾기 목록에서 장소 1곳을 탭했을 때 —
   * 기존 장소 검색 선택처럼 title·region(address)·category·lat·lng·map_url 을 채우고 대표 이미지 검색을 실행하며,
   * 추가로 방문 상태를 '다녀온 곳'(visited) + 오늘 날짜로 자동 설정한다(원하면 '가볼 곳'으로 다시 바꿀 수 있다).
   */
  const handleNearbyPick = (item: NearbyPlace) => {
    const today = todayLocalDate()
    // 이전 선택 때 자동으로 넣어 둔 사진이면 새 장소의 사진 후보로 바꿀 수 있게 비워 둔다(사용자가 고른 사진은 유지)
    if (autoImageUrlRef.current && draftRef.current.image_url.trim() === autoImageUrlRef.current) {
      const cleared: Draft = { ...draftRef.current, image_url: '' }
      draftRef.current = cleared
      setDraft(cleared)
    }
    const candidate: KakaoPlace = {
      id: item.id,
      name: item.title,
      address: item.address,
      roadAddress: item.address,
      phone: item.phone,
      placeUrl: item.mapUrl,
      lat: item.lat,
      lng: item.lng,
      category: item.category,
      region: item.region,
    }
    applyKakaoPlace(candidate, { overwrite: true })

    // 다녀온 곳 + 오늘 날짜 자동 설정
    const visited: Draft = { ...draftRef.current, status: 'visited', visited_date: today }
    draftRef.current = visited
    setDraft(visited)
    setNearbySelectedId(item.id)
    // 장소를 고르면 주변 목록을 접어 아래 입력칸·담기 버튼이 한 화면에 가깝게 들어오게 한다
    setNearbyCollapsed(true)
    autoTitleRef.current = false
    autoRegionRef.current = false

    void searchNearbyImages(candidate)
  }

  /** 자동 채우기로 찾은 정보를 '빈 칸'에만 채웁니다. phone 은 전화번호 칸에, address 는 주소 / 지역 칸에 넣습니다(메모에는 넣지 않음). */
  const applyExtracted = (
    info: ExtractedInfo,
  ): { filled: string[]; kept: string[]; phone: string; address: string } => {
    const prev = draftRef.current
    const next: Draft = { ...prev }
    const filled: string[] = []
    const kept: string[] = []

    const put = (key: 'title' | 'summary' | 'region' | 'category', value: string | null | undefined, label: string) => {
      const v = (value ?? '').trim()
      if (!v) return
      if (!next[key].trim()) {
        next[key] = v
        filled.push(label)
      } else if (next[key].trim() !== v) {
        kept.push(label)
      }
    }

    put('title', info.title, '장소명')
    put('summary', info.summary, '요약')
    put('category', info.category, '카테고리')

    const phone = (info.phone ?? '').trim()
    const address = (info.address ?? '').trim()
    if (phone) {
      if (!next.phone.trim()) {
        next.phone = phone
        filled.push('전화번호')
      } else if (next.phone.trim() !== phone) {
        kept.push('전화번호')
      }
    }
    // 상세 주소가 있으면 그대로, 없으면 짧은 지역명을 주소 / 지역 칸에 채운다. 내 메모에는 주소를 넣지 않는다.
    const regionValue = address || (info.region ?? '').trim()
    if (regionValue) {
      if (!next.region.trim()) {
        next.region = regionValue
        filled.push(address ? '주소 / 지역(주소)' : '지역')
      } else if (next.region.trim() !== regionValue) {
        kept.push('주소 / 지역')
      }
    }
    if (next.memo.trim()) kept.push('메모')

    draftRef.current = next
    setDraft(next)
    return { filled, kept, phone, address }
  }

  /**
   * 자유 텍스트 파서(parsePlaceText) 결과를 빈 칸에 채운다.
   * 장소명·주소는 '파서가 채운 값'으로 표시해, 이어지는 카카오 검색이 더 정확한 공식 이름·도로명 주소로 다듬는다.
   */
  const applyParsedTextInfo = (parsed: ParsedPlaceText): { filled: string[]; kept: string[] } => {
    const prev = draftRef.current
    const next: Draft = { ...prev }
    const filled: string[] = []
    const kept: string[] = []

    if (parsed.title) {
      if (!next.title.trim()) {
        next.title = parsed.title
        autoTitleRef.current = true
        filled.push('장소명')
      } else if (next.title.trim() !== parsed.title) {
        kept.push('장소명')
      }
    }
    if (parsed.address) {
      if (!next.region.trim()) {
        next.region = parsed.address
        autoRegionRef.current = true
        filled.push('주소 / 지역(주소)')
      } else if (next.region.trim() !== parsed.address) {
        kept.push('주소 / 지역')
      }
    }
    if (parsed.memo) {
      if (!next.memo.trim()) {
        next.memo = parsed.memo
        filled.push('메모(운영시간·휴무·주차)')
      } else if (!next.memo.includes(parsed.memo)) {
        kept.push('메모')
      }
    }
    if (parsed.phone) {
      if (!next.phone.trim()) {
        next.phone = parsed.phone
        filled.push('전화번호')
      } else if (next.phone.trim() !== parsed.phone) {
        kept.push('전화번호')
      }
    }
    if (parsed.category && (!next.category.trim() || categoryAutoRef.current)) {
      if (parsed.category !== next.category.trim()) {
        next.category = parsed.category
        categoryAutoRef.current = true
        filled.push('카테고리')
      }
    }

    draftRef.current = next
    setDraft(next)
    return { filled, kept }
  }

  /** 파서 결과로 찾아볼 카카오 검색어 — 장소명이 있으면 장소명(지역 포함), 없으면 주소 */
  const queryForParsed = (parsed: ParsedPlaceText): string => {
    if (parsed.title) return buildKakaoQuery(parsed.title, parsed.address || parsed.region || '')
    return (parsed.address || '').trim()
  }

  /** 자유 텍스트(본문·OCR)에서 장소 정보를 채우고, 카카오 장소 검색으로 좌표·도로명 주소·카테고리까지 채운다 */
  const runParsedTextSearch = async (parsed: ParsedPlaceText, prefixNote = ''): Promise<boolean> => {
    if (!parsed.hasInfo) return false
    const { filled, kept } = applyParsedTextInfo(parsed)
    // 채워진 내용은 입력칸에 바로 보이므로 완료 배너는 띄우지 않는다. 아무 칸도 못 채웠을 때만 안내한다.
    const query = queryForParsed(parsed)
    if (query) {
      await handleKakaoSearch(query, { autoPickParsed: parsed })
    } else if (filled.length === 0 && kept.length === 0) {
      setBarMsg({
        kind: 'warn',
        text: `${prefixNote ? `${prefixNote} ` : ''}글에서 채울 장소 정보를 찾지 못했어요. 장소명을 직접 입력해 찾아 주세요.`,
      })
    }
    return true
  }

  /**
   * 캡처 이미지 무료 글자 인식(OCR) — AI 키가 없을 때 동작한다.
   * 고해상도 사본으로 글자를 읽어 자유 텍스트 파서 → 카카오 장소 검색까지 이어 준다.
   */
  const runFreeOcr = async (imageUrl: string) => {
    if (!imageUrl) {
      setCaptureMsg({ kind: 'error', text: '먼저 사진 버튼으로 캡처 이미지를 선택하거나, 이 창에서 Ctrl+V 로 붙여넣어 주세요.' })
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setCaptureBusy(true)
    setCaptureProgress('글자 인식 준비 중')
    setCaptureMsg({ kind: 'info', text: '무료 글자 인식(OCR)으로 캡처에서 글자를 읽고 있어요…' })
    setCaptureDetails('')
    try {
      const result = await recognizeTextLocally(imageUrl, {
        signal: controller.signal,
        onProgress: (p) => {
          if (abortRef.current !== controller) return
          setCaptureProgress(`${p.stage}${p.percent > 0 ? ` ${p.percent}%` : ''}`)
        },
      })
      if (abortRef.current !== controller) return
      const text = result.text.trim()
      setCaptureDetails(
        `무료 글자 인식(OCR)으로 읽은 글자 · 신뢰도 ${Math.round(result.confidence)}%\n${text || '(읽은 글자가 없어요)'}`,
      )
      if (!text) {
        setCaptureMsg({ kind: 'warn', text: '캡처에서 글자를 찾지 못했어요. 글자가 또렷한 다른 캡처로 다시 시도해 주세요.' })
        return
      }
      const parsed = parsePlaceText(text)
      if (!parsed.hasInfo) {
        setCaptureMsg({
          kind: 'warn',
          text: '글자는 읽었지만 장소명·주소를 찾지 못했어요. 아래에서 읽은 글자를 확인하거나, 위 입력칸에 장소명을 직접 넣어 찾아 주세요.',
        })
        setSmartText(text)
        return
      }
      // 위 입력칸에는 파서가 찾은 장소명(없으면 주소)을 넣어 둔다 — 긴 OCR 원문은 아래 읽은 글자 상자에 남는다
      setSmartText(parsed.title || parsed.address || text)
      await runParsedTextSearch(parsed, '무료 글자 인식으로 읽은 글에서 찾았어요.')
      if (abortRef.current !== controller) return
      // 채운 내용은 입력칸에 보이므로 완료 배너는 띄우지 않고, 진행 중 안내만 지운다
      setCaptureMsg((prev) => (prev?.kind === 'info' ? null : prev))
    } catch (err) {
      if ((err instanceof DOMException && err.name === 'AbortError') || controller.signal.aborted) return
      const msg = err instanceof Error ? err.message : String(err)
      setCaptureMsg({ kind: 'error', text: `무료 글자 인식 실패: ${msg}` })
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setCaptureBusy(false)
        setCaptureProgress('')
      }
    }
  }

  const handleExtract = async (source?: { dataUrl: string; mimeType: string }) => {
    const sourceDataUrl = source?.dataUrl ?? captureDataUrl
    const sourceMime = source?.mimeType ?? captureMime
    if (!sourceDataUrl) {
      setCaptureMsg({ kind: 'error', text: '먼저 사진 버튼으로 캡처 이미지를 선택하거나, 이 창에서 Ctrl+V 로 붙여넣어 주세요.' })
      return
    }
    if (!hasAnyApiKey(keys)) {
      // AI 키가 없으면 무료 OCR 로 읽는다
      await runFreeOcr(captureOcrUrl || sourceDataUrl)
      return
    }
    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    setCaptureBusy(true)
    setCaptureMsg(null)
    setCaptureDetails('')
    try {
      const result = await extractFromCapture({
        dataUrl: sourceDataUrl,
        mimeType: sourceMime,
        keys,
        signal: controller.signal,
      })
      const { filled, kept, phone, address } = applyExtracted(result.info)
      if (result.info.photo_box && !draftRef.current.image_url.trim()) { try { const cr = await cropImageByBox(sourceDataUrl, result.info.photo_box); const nx = { ...draftRef.current, image_url: cr }; draftRef.current = nx; setDraft(nx); setImagePreviewError(false); filled.push('대표 이미지(캡처 크롭)'); } catch {} }
      const providerLabel = result.provider === 'gemini' ? 'Gemini 3.5 Flash-Lite' : 'GPT-4o mini'
      const envNote = result.usedEnvKey ? ' (환경변수 키 사용)' : ''
      const info = result.info

      const detailLines: string[] = []
      if (phone) detailLines.push(`전화: ${phone}`)
      if (address) detailLines.push(`주소: ${address}`)
      if (info.title) detailLines.push(`사진에서 찾은 장소명: ${info.title}`)
      if (info.category) detailLines.push(`사진에서 찾은 카테고리: ${info.category}`)
      if (info.region) detailLines.push(`사진에서 찾은 지역: ${info.region}`)
      setCaptureDetails(detailLines.join('\n'))

      if (filled.length === 0 && kept.length === 0) {
        setCaptureMsg({
          kind: 'warn',
          text: `${providerLabel}${envNote} 가 이미지에서 장소 정보를 찾지 못했어요. 다른 캡처로 다시 시도하거나, 위 입력창에 장소 정보 JSON 을 붙여넣고 찾기를 눌러 주세요.`,
        })
      }
      // 채운 내용은 입력칸에 바로 보이므로 긴 완료 배너는 띄우지 않는다
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return
      if (err instanceof NoApiKeyError) {
        setCaptureMsg({ kind: 'error', text: 'API 키가 설정되지 않았어요. 아래 [AI 설정] 버튼에서 키를 입력해 주세요.' })
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        setCaptureMsg({ kind: 'error', text: `자동 채우기 실패: ${msg}` })
      }
    } finally {
      setCaptureBusy(false)
    }
  }

  const handleCheckLink = async (via: 'field' | 'bar' = 'field', urlOverride?: string) => {
    const setMsg = via === 'bar' ? setBarMsg : setLinkMsg
    const url = (urlOverride ?? draftRef.current.url).trim()
    if (!url) {
      setMsg({ kind: 'error', text: '먼저 링크(URL)를 입력해 주세요.' })
      return
    }
    // 통합 바에 지도 링크(map.kakao.com, map.naver.com 등)를 붙여넣으면 지도 링크 칸에 넣습니다.
    if (via === 'bar' && isMapUrl(url)) {
      const next: Draft = { ...draftRef.current, map_url: url }
      draftRef.current = next
      setDraft(next)
      setMsg(null)
      return
    }
    setLinkBusy(true)
    setMsg(null)
    // 통합 바에서 입력한 SNS·홈페이지 링크는 SNS · 홈페이지 링크 칸에도 먼저 반영합니다.
    let linkFilled = false
    if (via === 'bar' && draftRef.current.url.trim() !== url) {
      const withUrl: Draft = { ...draftRef.current, url }
      draftRef.current = withUrl
      setDraft(withUrl)
      linkFilled = true
    }
    try {
      const meta = await fetchLinkMeta(url)
      const prev = draftRef.current
      const next: Draft = { ...prev }

      const hadTitle = Boolean(prev.title.trim())

      // YouTube 설명란에서 찾은 가게 이름 힌트가 있으면 영상 제목보다 장소명으로 먼저 쓴다.
      if (meta.placeHint && !hadTitle) {
        next.title = meta.placeHint
      } else if (meta.title && !next.title.trim()) {
        next.title = meta.title
      }

      if (meta.description && !next.summary.trim()) {
        next.summary = meta.description
      } else if (!next.summary.trim() && meta.placeHint && meta.title && meta.title !== meta.placeHint) {
        // 설명글 요약이 없으면 영상 제목을 요약 칸에 남겨 참고가 되게 한다
        next.summary = meta.title
      }

      if (meta.image && !next.image_url.trim()) {
        next.image_url = meta.image
      }

      // 유튜브 설명란의 지도 링크·주소도 빈 칸에 채운다.
      if (meta.mapUrl && !next.map_url.trim()) {
        next.map_url = meta.mapUrl
      }

      if (meta.address) {
        const addr = meta.address.trim()
        // 상세 주소는 주소 / 지역 칸에 그대로 채우고, 내 메모에는 주소를 넣지 않는다.
        if (addr && !next.region.trim()) {
          next.region = addr
        }
      }

      // 카테고리 칸이 비어 있으면 링크 제목·설명·가게명 힌트에서 가장 알맞은 카테고리를 자동 분류해 채운다.
      if (!next.category.trim()) {
        const suggestedCategory = suggestCategoryFromText(
          [meta.placeHint, meta.title],
          [meta.description],
        )
        if (suggestedCategory) {
          next.category = suggestedCategory
          categoryAutoRef.current = true
        }
      }

      draftRef.current = next
      setDraft(next)
      // 채운 내용은 입력칸에 바로 보이므로 긴 완료 배너는 띄우지 않는다
      setMsg(null)

      // 주소나 가게명 힌트가 있는데 좌표가 비어 있으면 내장 장소 검색으로 한 번 더 찾아
      // 후보를 띄우거나 좌표·지도 링크를 바로 채운다.
      const hasCoords = Boolean(next.lat.trim() && next.lng.trim())
      const searchQuery = hasCoords
        ? ''
        : meta.address?.trim() || (meta.placeHint?.trim() ? buildKakaoQuery(meta.placeHint, next.region) : '')
      if (searchQuery) {
        await handleKakaoSearch(searchQuery)
      }
    } catch (err) {
      if (err instanceof MissingOgEndpointError) {
        setMsg({
          kind: 'warn',
          text: `${linkFilled ? '입력한 링크를 SNS · 홈페이지 링크 칸에 넣었어요. ' : ''}OG 정보를 가져오는 서버(VITE_OG_FUNCTION_URL)가 설정되지 않아 링크에서 정보를 가져올 수 없어요. 장소명·요약·대표 이미지를 직접 입력하거나, 위 입력창의 사진 버튼(또는 붙여넣기)으로 스크린샷을 올려 자동 채우기를 눌러 주세요.`,
        })
      } else {
        const msg = err instanceof Error ? err.message : String(err)
        setMsg({
          kind: 'warn',
          text: `${linkFilled ? '입력한 링크를 SNS · 홈페이지 링크 칸에 넣었어요. ' : ''}링크 정보를 가져오지 못했어요 (${msg}). 직접 입력하거나, 위 입력창의 사진 버튼으로 캡처 이미지를 올려 자동 채우기를 이용해 주세요.`,
        })
      }
    } finally {
      setLinkBusy(false)
    }
  }

  const handleJsonFill = (textInput?: string) => {
    const text = (textInput ?? '').trim()
    if (!text) {
      setBarMsg({ kind: 'error', text: '위 입력창에 장소 정보 JSON 을 붙여넣어 주세요.' })
      return
    }
    try {
      const info = parseExtractedJson(text)
      applyExtracted(info)
      // 채운 내용은 입력칸에 바로 보이므로 완료 배너는 띄우지 않는다
      setBarMsg(null)
    } catch (err) {
      setBarMsg({ kind: 'error', text: `JSON 을 해석하지 못했어요: ${err instanceof Error ? err.message : String(err)}` })
    }
  }

  /** 통합 바 입력 내용을 판별해 실행합니다: JSON → 빈 칸 채우기, 본문 글 → 자유 추출, URL → 링크 정보, 그 외 → 장소·주소·사진 검색 */
  const runSmartQuery = async (rawInput: string) => {
    if (kakaoBusy || linkBusy) return
    const raw = rawInput.trim()
    if (!raw) {
      const fallbackQuery = buildKakaoQuery(draftRef.current.title, draftRef.current.region)
      if (fallbackQuery) {
        await handleKakaoSearch(fallbackQuery)
        return
      }
      setBarMsg({ kind: 'error', text: '장소명·주소·링크·JSON 을 입력하거나, 아래 장소명·지역을 채워 주세요.' })
      return
    }
    const unfenced = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
    if ((raw.startsWith('{') && raw.endsWith('}')) || (unfenced.startsWith('{') && unfenced.endsWith('}'))) {
      handleJsonFill(unfenced)
      return
    }
    // 인스타·블로그 본문 글이나 캡처 글자면 AI 키 없이 규칙 파서로 장소명·주소·메모를 먼저 찾는다
    const parsed = parsePlaceText(raw)
    if (parsed.isPlaceText) {
      if (parsed.hasInfo) await runParsedTextSearch(parsed)
      else {
        setBarMsg({
          kind: 'warn',
          text: '글에서 장소명·주소를 찾지 못했어요. 장소명을 직접 입력해 찾아 주세요. (예: 상주 거꾸로옛이야기나라숲)',
        })
      }
      return
    }
    if (/^https?:\/\//i.test(raw)) {
      await handleCheckLink('bar', raw)
      return
    }
    await handleKakaoSearch(raw)
  }

  /** 🔍 버튼·Enter — 입력칸(smartText) 내용으로 판별 실행 */
  const runSmartAction = async () => {
    await runSmartQuery(smartText)
  }

  /**
   * 입력칸에 붙여넣기(onPaste)하면 한 박자 뒤 자동 실행한다.
   * - 인스타·블로그 본문처럼 여러 줄·주소·마커가 있는 글이면 원문 그대로 받아(줄바꿈 보존) 자유 텍스트 파서로 채운다
   * - 링크면 링크 정보를 채운다
   */
  const handleSmartPaste = (e: ReactClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text') ?? ''
    if (!pasted) return
    const parsed = parsePlaceText(pasted)
    if (parsed.isPlaceText) {
      e.preventDefault()
      setSmartText(pasted)
      if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current)
      pasteTimerRef.current = window.setTimeout(() => {
        pasteTimerRef.current = null
        void runSmartQuery(pasted)
      }, SMART_AUTOFILL_DELAY_MS)
      return
    }
    const url = extractFirstUrl(pasted)
    if (!url) return
    e.preventDefault()
    setSmartText(url)
    if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current)
    pasteTimerRef.current = window.setTimeout(() => {
      pasteTimerRef.current = null
      void runSmartQuery(url)
    }, SMART_AUTOFILL_DELAY_MS)
  }

  /** 📋 붙여넣기 & 채우기 — 클립보드에서 읽어 입력칸에 넣고 본문·링크·JSON 이면 자동 채우기까지 실행 */
  const handleClipboardPaste = async () => {
    if (kakaoBusy || linkBusy) return
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined
    if (!clip || typeof clip.readText !== 'function') {
      onNotify?.('이 브라우저에서는 클립보드 읽기를 지원하지 않아요. 직접 길게 눌러 붙여넣기 해 주세요.')
      return
    }
    let text = ''
    try {
      text = (await clip.readText()).trim()
    } catch {
      onNotify?.('클립보드 권한이 없어요. 직접 길게 눌러 붙여넣기 해 주세요.')
      return
    }
    if (!text) {
      onNotify?.('클립보드가 비어 있어요.')
      return
    }
    if (text.startsWith('{') || text.startsWith('```')) {
      setSmartText(text)
      window.setTimeout(() => {
        void runSmartQuery(text)
      }, 0)
      return
    }
    const scheduleRun = (value: string) => {
      if (pasteTimerRef.current !== null) window.clearTimeout(pasteTimerRef.current)
      pasteTimerRef.current = window.setTimeout(() => {
        pasteTimerRef.current = null
        void runSmartQuery(value)
      }, SMART_AUTOFILL_DELAY_MS)
    }
    const parsed = parsePlaceText(text)
    if (parsed.isPlaceText) {
      setSmartText(text)
      onNotify?.('붙여넣은 글에서 장소 정보를 찾아 채우고 있어요')
      scheduleRun(text)
      return
    }
    const url = extractFirstUrl(text)
    const value = url ?? text
    setSmartText(value)
    if (url) {
      onNotify?.('붙여넣은 링크로 자동 채우기를 시작해요')
      scheduleRun(url)
      return
    }
    onNotify?.('입력칸에 붙여넣었어요 — 찾기를 누르면 장소를 찾아요')
  }

  // 공유 단축어(?add_url= · ?add_text=)로 모달이 열리면 입력칸에 넣고 자동 채우기를 한 번 실행한다
  useEffect(() => {
    if (!open) return
    const q = (initialSmartQuery ?? '').trim()
    if (!q) return
    if (autoQueryRanRef.current === q) return
    autoQueryRanRef.current = q
    setSmartText(q)
    const timer = window.setTimeout(() => {
      void runSmartQuery(q)
    }, 240)
    return () => {
      window.clearTimeout(timer)
      if (autoQueryRanRef.current === q) autoQueryRanRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSmartQuery])

  const handleSmartKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // Enter 로 찾기 실행, Shift+Enter 는 새 줄
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey) {
      e.preventDefault()
      void runSmartAction()
    }
  }

  // 저장 위치 — 참여 중인 공유방 목록에 없는 값이면 내 장소(null)로 본다
  const validTargetRoomId = targetRoomId && rooms.some((room) => room.id === targetRoomId) ? targetRoomId : null
  const showTargetPicker = !place && rooms.length > 0

  const handleSave = () => {
    const d = draftRef.current
    const title = d.title.trim()
    if (!title) {
      setFormError('장소명을 입력해 주세요.')
      return
    }
    const latRaw = d.lat.trim()
    const lngRaw = d.lng.trim()
    let lat: number | null = null
    let lng: number | null = null
    if (latRaw || lngRaw) {
      if (!latRaw || !lngRaw) {
        setFormError('위도(lat)와 경도(lng)는 함께 입력하거나, 둘 다 비워 위치 미지정 장소로 둬 주세요.')
        return
      }
      const latNum = Number(latRaw)
      const lngNum = Number(lngRaw)
      if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
        setFormError('위도·경도는 숫자로 입력해 주세요.')
        return
      }
      if (latNum < -90 || latNum > 90) {
        setFormError('위도(lat)는 -90 ~ 90 사이여야 해요.')
        return
      }
      if (lngNum < -180 || lngNum > 180) {
        setFormError('경도(lng)는 -180 ~ 180 사이여야 해요.')
        return
      }
      lat = Number(latNum.toFixed(6))
      lng = Number(lngNum.toFixed(6))
    }

    let visitedAt: string | null = null
    if (d.status === 'visited') {
      const dateStr = d.visited_date || todayLocalDate()
      const parsed = new Date(`${dateStr}T12:00:00`)
      visitedAt = Number.isNaN(parsed.getTime())
        ? place?.visited_at ?? new Date().toISOString()
        : parsed.toISOString()
    }

    const data: PlaceFormData = {
      title,
      summary: d.summary.trim(),
      region: d.region.trim(),
      category: d.category.trim(),
      status: d.status,
      visited_at: visitedAt,
      memo: d.memo.trim(),
      url: d.url.trim(),
      map_url: d.map_url.trim(),
      phone: d.phone.trim(),
      image_url: d.image_url.trim(),
      lat,
      lng,
      pin_rotation: clampRotation(d.pin_rotation),
      tags: orderTags(d.tags),
    }
    onSave(data, place?.id ?? null, place ? undefined : validTargetRoomId)
  }

  if (!open) return null

  const activeProvider = getEffectiveKeys(keys).provider
  const noKey = !hasAnyApiKey(keys)
  const smartBusy = kakaoBusy || linkBusy
  // 카카오·네이버 사진 후보를 합쳐 최대 12장까지 보여 줍니다.
  const visibleKakaoImages = kakaoImages.filter((img) => !brokenImages[img.thumbnailUrl]).slice(0, 12)
  const detailsCount = [
    draft.summary.trim(),
    draft.memo.trim(),
    draft.image_url.trim(),
    draft.tags.length > 0 ? 'tags' : '',
  ].filter(Boolean).length
  // 📍 주변 장소 목록에서 고른 항목(접었을 때 1줄 요약 바에 표시할 이름)
  const selectedNearby = nearbyPlaces.find((p) => p.id === nearbySelectedId) ?? null

  return (
    <div
      className="modal-backdrop open"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !suspended) onClose()
      }}
    >
      <div
        className="modal-sheet place-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="place-modal-title"
        ref={sheetRef}
      >
        <div className="sheet-handle" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title modal-title--icon" id="place-modal-title">
            {place ? <PencilIcon size={18} /> : <PlusIcon size={18} strokeWidth={2.2} />}
            {place ? '장소 수정 · 메모' : '장소 담기'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="modal-body">
          {showTargetPicker && (
            <div className="place-target-row" data-testid="place-target-row">
              <span className="place-target-label" id="place-target-label">
                저장 위치
              </span>
              <div className="place-target-chips" role="radiogroup" aria-labelledby="place-target-label">
                <button
                  type="button"
                  role="radio"
                  aria-checked={validTargetRoomId === null}
                  className="place-target-chip"
                  data-testid="place-target-personal"
                  onClick={() => setTargetRoomId(null)}
                >
                  <HomeIcon size={13} /> 내 장소
                </button>
                {rooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    role="radio"
                    aria-checked={validTargetRoomId === room.id}
                    className="place-target-chip"
                    data-testid={`place-target-room-${room.id}`}
                    onClick={() => setTargetRoomId(room.id)}
                  >
                    <span aria-hidden="true">{room.emoji || '👥'}</span> {room.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* ============ 통합 검색·등록 바 (장소·주소·링크·JSON·캡처) ============ */}
          <section className="smart-box" aria-label="통합 검색·등록 바">
            <div className="smart-bar-row">
              <div className="smart-input-wrap">
                <button
                  type="button"
                  className="smart-inline-btn smart-inline-camera"
                  onClick={() => captureInputRef.current?.click()}
                  aria-label="사진·캡처 선택"
                  title="사진·캡처 선택"
                >
                  <span aria-hidden="true">
                    <CameraIcon size={18} />
                  </span>
                </button>
                <textarea
                  id="place-smart-input"
                  ref={smartInputRef}
                  className="smart-input smart-input--multiline"
                  rows={1}
                  value={smartText}
                  onChange={(e) => setSmartText(e.target.value)}
                  onKeyDown={handleSmartKeyDown}
                  onPaste={handleSmartPaste}
                  placeholder="링크·장소명·본문 붙여넣기"
                  aria-label="장소 검색·등록 입력"
                  enterKeyHint="search"
                  autoComplete="off"
                  spellCheck={false}
                />
                {smartText && (
                  <button
                    type="button"
                    className="smart-clear-btn"
                    onClick={() => setSmartText('')}
                    aria-label="입력 지우기"
                  >
                    <CloseIcon size={13} />
                  </button>
                )}
                <button
                  type="button"
                  className="smart-inline-btn smart-inline-paste"
                  data-testid="clipboard-paste-btn"
                  onClick={() => void handleClipboardPaste()}
                  disabled={smartBusy}
                  aria-label="붙여넣기 & 채우기"
                  title="붙여넣기 & 채우기"
                >
                  <span aria-hidden="true">
                    <ClipboardIcon size={18} />
                  </span>
                </button>
                <button
                  type="button"
                  className="smart-inline-btn smart-inline-search"
                  onClick={() => void runSmartAction()}
                  disabled={smartBusy}
                  aria-label={smartBusy ? '찾는 중' : '찾기'}
                  title="찾기 (Enter)"
                >
                  <span aria-hidden="true">{smartBusy ? '…' : <SearchIcon size={18} />}</span>
                </button>
              </div>
              <input ref={captureInputRef} type="file" accept="image/*" onChange={handleCaptureInput} hidden />
            </div>

            {/* ============ 📍 내 위치 주변 찾기 (새 장소 추가 모드 전용 — 현재 위치 주변을 거리순으로 빠른 등록) ============ */}
            {!place && (
              <div className="nearby-quick" data-testid="nearby-quick">
                <div className="nearby-quick-head">
                  <button
                    type="button"
                    className="nearby-quick-btn"
                    data-testid="nearby-quick-btn"
                    onClick={() => void handleNearbySearch()}
                    disabled={nearbyBusy}
                    aria-label="내 위치 주변 찾기"
                    aria-busy={nearbyBusy}
                  >
                    <span aria-hidden="true">📍</span>{' '}
                    {nearbyBusy
                      ? nearbyPhase === 'locating'
                        ? '위치 찾는 중…'
                        : '주변 찾는 중…'
                      : '내 위치 주변 찾기'}
                  </button>
                  {nearbyRadius !== null && !nearbyBusy && nearbyPlaces.length > 0 && (
                    <span className="nearby-quick-summary" data-testid="nearby-quick-status">
                      반경 {nearbyRadius}m · {nearbyPlaces.length}곳
                      {nearbyRadius > 100 ? ' · 100m 안 결과가 적어 넓혀 찾았어요' : ''}
                    </span>
                  )}
                </div>

                {nearbyNotice && (
                  <div
                    className={`info-banner ${nearbyNotice.kind}`}
                    role={nearbyNotice.kind === 'error' ? 'alert' : 'status'}
                    data-testid="nearby-quick-notice"
                  >
                    {nearbyNotice.text}
                  </div>
                )}

                {nearbyPlaces.length > 0 && selectedNearby && (
                  <button
                    type="button"
                    className={`nearby-quick-toggle${nearbyCollapsed ? '' : ' is-open'}`}
                    data-testid="nearby-quick-toggle"
                    aria-expanded={!nearbyCollapsed}
                    aria-controls="nearby-quick-list"
                    onClick={() => setNearbyCollapsed((v) => !v)}
                  >
                    <span className="nearby-quick-toggle-text">
                      <span aria-hidden="true">📍</span> {selectedNearby.title} 선택됨 ·{' '}
                      {nearbyCollapsed ? '다른 주변 장소 보기' : '주변 목록 접기'}
                    </span>
                    <ChevronDownIcon size={14} />
                  </button>
                )}

                {nearbyPlaces.length > 0 && !nearbyCollapsed && (
                  <ul
                    className="nearby-quick-list"
                    id="nearby-quick-list"
                    aria-label="내 위치 주변 장소"
                    data-testid="nearby-quick-list"
                  >
                    {nearbyPlaces.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className={`nearby-quick-item${nearbySelectedId === p.id ? ' active' : ''}`}
                          data-testid="nearby-quick-item"
                          data-place-id={p.id}
                          data-place-title={p.title}
                          data-distance={p.distance}
                          aria-pressed={nearbySelectedId === p.id}
                          onClick={() => handleNearbyPick(p)}
                        >
                          <span className="nearby-quick-top">
                            <span className="nearby-quick-name">{p.title}</span>
                            <span className="nearby-quick-dist" data-testid="nearby-quick-distance">
                              📍 {formatDistance(p.distance)}
                            </span>
                          </span>
                          <span className="nearby-quick-meta">
                            {p.categoryGroup && <span className="nearby-quick-cat">{p.categoryGroup}</span>}
                            <span className="nearby-quick-addr">{p.address || p.region || '주소 정보 없음'}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {captureDataUrl && (
              <div className="smart-capture-row">
                <img className="smart-capture-thumb" src={captureDataUrl} alt="업로드한 캡처 미리보기" />
                <div className="smart-capture-meta">
                  <span className="smart-capture-name">{captureName}</span>
                  <span className="smart-capture-provider" data-testid="capture-compress-meta">
                    {noKey
                      ? '무료 글자 인식(OCR)'
                      : activeProvider === 'gemini'
                        ? 'Gemini 3.5 Flash-Lite'
                        : 'GPT-4o mini'}
                    {captureBytes > 0
                      ? ` · ${formatBytes(captureBytes)} 자동 압축${captureSqueezed ? ' (품질 조정)' : ''}`
                      : ''}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-key btn-sm smart-extract-btn"
                  onClick={() => void handleExtract()}
                  disabled={captureBusy}
                >
                  {captureBusy ? (
                    '읽는 중…'
                  ) : (
                    <>
                      <SparklesIcon size={15} /> {noKey ? '글자 읽어 채우기' : '자동 채우기'}
                    </>
                  )}
                </button>
              </div>
            )}

            {captureBusy && captureProgress && (
              <div className="info-banner info" role="status" data-testid="ocr-progress">
                {captureProgress}
              </div>
            )}

            {noKey && captureDataUrl && !captureBusy && (
              <div className="info-banner info">
                <span>AI 키 없이도 무료 글자 인식(OCR)으로 캡처를 읽어 장소를 채워요. AI 키를 넣으면 사진 속 장소까지 더 똑똑하게 알아봐요.</span>
                <button type="button" className="btn btn-ghost btn-xs" onClick={onOpenApiKeys}>
                  <KeyIcon size={13} /> AI 설정
                </button>
              </div>
            )}

            {captureMsg && (
              <div className={`info-banner ${captureMsg.kind}`} role="status">
                {captureMsg.text}
              </div>
            )}
            {captureDetails && <pre className="capture-details">{captureDetails}</pre>}

            {barMsg && (
              <div className={`info-banner ${barMsg.kind}`} role="status">
                {barMsg.text}
              </div>
            )}

            {kakaoQueryUsed && <span className="kakao-query-meta">검색어: {kakaoQueryUsed}</span>}

            {kakaoPlaces.length > 0 && (
              <ul className="kakao-place-list" aria-label="장소 후보">
                {kakaoPlaces.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      className={`kakao-place-item${kakaoSelectedId === p.id ? ' active' : ''}`}
                      onClick={() => handleKakaoPlaceClick(p)}
                    >
                      <span className="kakao-place-name">{p.name}</span>
                      <span className="kakao-place-addr">{p.roadAddress || p.address || '주소 정보 없음'}</span>
                      <span className="kakao-place-meta">
                        {p.category || '카테고리 정보 없음'}
                        {p.phone ? ` · ${p.phone}` : ''}
                        {p.homepageUrl ? ' · 홈페이지' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ============ 1) 장소명* (1fr) · 2) 카테고리 (116px) — 첫 줄 2열 병렬 ============ */}
          <div className="field-row field-pair">
            <div className="field">
              <label className="field-label" htmlFor="place-title">
                장소명 <span className="required">*</span>
              </label>
              <input
                id="place-title"
                type="text"
                value={draft.title}
                onChange={(e) => {
                  autoTitleRef.current = false
                  update('title', e.target.value)
                }}
                placeholder="예: 성밖숲 한옥 로스터리"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="place-category">
                카테고리
              </label>
              <input
                id="place-category"
                type="text"
                list="category-suggestions"
                value={draft.category}
                onChange={(e) => {
                  categoryAutoRef.current = false
                  update('category', e.target.value)
                }}
                placeholder="예: 카페"
                autoComplete="off"
              />
              <datalist id="category-suggestions">
                {CATEGORY_SUGGESTIONS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          </div>

          {/* ============ 3) 주소 / 지역* — 상세 주소를 그대로 넣을 수 있게 전체 폭 1열 ============ */}
          <div className="field">
            <label className="field-label" htmlFor="place-region">
              주소 / 지역 <span className="required">*</span>
            </label>
            <input
              id="place-region"
              type="text"
              list="region-suggestions"
              value={draft.region}
              onChange={(e) => {
                autoRegionRef.current = false
                update('region', e.target.value)
              }}
              placeholder="예: 성주 또는 도로명·지번 주소"
              autoComplete="off"
            />
            <datalist id="region-suggestions">
              {REGION_SUGGESTIONS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>

          {/* ============ 4) 더 적기 — 한 줄 요약 · 내 메모 · 대표 이미지 (접기/펼치기) ============ */}
          <div className={`place-more${detailsOpen ? ' open' : ''}`}>
            <button
              type="button"
              className="place-more-toggle"
              aria-expanded={detailsOpen}
              aria-controls="place-more-panel"
              data-testid="place-more-toggle"
              onClick={() => setDetailsOpen((v) => !v)}
            >
              <span className="place-more-label">더 적기</span>
              <span className="place-more-hint">
                {detailsCount > 0 ? `요약·메모·사진·태그 ${detailsCount}개 적음` : '한 줄 요약 · 내 메모 · 태그 · 대표 이미지'}
              </span>
              <ChevronDownIcon size={14} className="place-more-caret" />
            </button>

            {detailsOpen && (
              <div className="place-more-panel" id="place-more-panel">
                {/* 실용 태그 — 탭으로 여러 개 고르기 */}
                <div className="field">
                  <span className="field-label" id="place-tags-label">
                    <TagIcon size={13} /> 실용 태그
                  </span>
                  <div className="practical-tag-picker" role="group" aria-labelledby="place-tags-label">
                    {PRESET_TAGS.map((tag) => {
                      const active = draft.tags.includes(tag)
                      return (
                        <button
                          key={tag}
                          type="button"
                          className={`practical-tag-chip${active ? ' active' : ''}`}
                          aria-pressed={active}
                          data-testid={`place-tag-${tag}`}
                          onClick={() =>
                            update(
                              'tags',
                              active ? draft.tags.filter((t) => t !== tag) : orderTags([...draft.tags, tag]),
                            )
                          }
                        >
                          {active && <CheckIcon size={11} strokeWidth={2.6} />}
                          {tag}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="place-summary">
                    한 줄 요약
                  </label>
                  <textarea
                    id="place-summary"
                    className="place-textarea-slim"
                    rows={2}
                    value={draft.summary}
                    onChange={(e) => update('summary', e.target.value)}
                    placeholder="한두 문장으로 어떤 곳인지 적어 주세요"
                  />
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="place-memo">
                    내 메모
                  </label>
                  <textarea
                    id="place-memo"
                    className="place-textarea-slim"
                    rows={Math.min(5, Math.max(2, draft.memo.split('\n').length))}
                    value={draft.memo}
                    onChange={(e) => update('memo', e.target.value)}
                    placeholder={'예: 주차 편함. 아이스 아메리카노 추천.'}
                  />
                </div>

                {/* ============ 5) 대표 이미지 (+ 썸네일 후보) ============ */}
                <div className="field">
                  <label className="field-label" htmlFor="place-image">
                    대표 이미지
                  </label>
                  <div className="input-with-btn">
                    <input
                      id="place-image"
                      type="url"
                      value={draft.image_url.startsWith('data:') ? '' : draft.image_url}
                      onChange={(e) => update('image_url', e.target.value)}
                      placeholder="https://... 이미지 주소 (또는 아래에서 파일 선택)"
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => imageInputRef.current?.click()}
                      disabled={imageBusy}
                    >
                      {imageBusy ? (
                        '읽는 중…'
                      ) : (
                        <>
                          <FolderIcon size={15} /> 파일 선택
                        </>
                      )}
                    </button>
                    <input ref={imageInputRef} type="file" accept="image/*" onChange={(e) => void handleImageUpload(e)} hidden />
                  </div>
                  {draft.image_url.startsWith('data:') && (
                    <p className="field-hint">
                      업로드한 사진은 긴 변 720px·WebP로 자동 압축되어 data URL 로 저장돼요.{' '}
                      <button type="button" className="text-btn" onClick={() => update('image_url', '')}>
                        이미지 지우기
                      </button>
                    </p>
                  )}
                  {imageCompressNote && (
                    <p className="field-hint image-compress-note" data-testid="image-compress-note">
                      {imageCompressNote}
                    </p>
                  )}
                  {draft.image_url.trim() && (
                    <div className="image-preview" data-testid="image-preview">
                      {!imagePreviewError ? (
                        <img
                          src={draft.image_url.trim()} referrerPolicy="no-referrer"
                          alt="대표 이미지 미리보기"
                          onError={() => setImagePreviewError(true)}
                        />
                      ) : (
                        <CoverFallback category={draft.category} title={draft.title || '장소'} className="preview-fallback" />
                      )}
                    </div>
                  )}
                  {visibleKakaoImages.length > 0 && (
                    <div className="kakao-image-grid" role="group" aria-label="사진 후보">
                      {visibleKakaoImages.map((img) => {
                        const active = draft.image_url.trim() === img.imageUrl
                        return (
                          <button
                            key={img.imageUrl}
                            type="button"
                            className={`kakao-image-btn${active ? ' active' : ''}`}
                            onClick={() => applyKakaoImage(img)}
                            aria-pressed={active}
                            aria-label={img.displaySitename ? `${img.displaySitename} 사진을 대표 이미지로` : '이 사진을 대표 이미지로'}
                            title={img.displaySitename ? `${img.displaySitename} · 대표 이미지로 적용` : '대표 이미지로 적용'}
                          >
                            <img
                              src={img.thumbnailUrl} referrerPolicy="no-referrer"
                              alt=""
                              loading="lazy"
                              onError={() => setBrokenImages((prev) => ({ ...prev, [img.thumbnailUrl]: true }))}
                            />
                            {img.displaySitename && <span className="kakao-image-src">{img.displaySitename}</span>}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* ============ 6) 하단 연결 상태 칩 (🗺️ 지도 링크 · 🔗 SNS·홈페이지 · 📞 전화번호) ============ */}
          <section className="conn-box" aria-label="연결 정보">
            <div className="conn-chips">
              <button
                type="button"
                className={`conn-chip${draft.map_url.trim() ? ' is-set' : ''}${expandedConn === 'map' ? ' is-open' : ''}`}
                aria-expanded={expandedConn === 'map'}
                data-testid="conn-chip-map"
                onClick={() => setExpandedConn((prev) => (prev === 'map' ? null : 'map'))}
              >
                <span className="conn-chip-label">
                  <MapTabIcon size={14} /> 지도 링크
                </span>
                {draft.map_url.trim() && (
                  <span className="conn-chip-status">
                    <span className="conn-chip-check" aria-hidden="true">
                      <CheckIcon size={12} />
                    </span>
                    <span className="conn-chip-value">{describeLinkHost(draft.map_url)}</span>
                  </span>
                )}
              </button>
              <button
                type="button"
                className={`conn-chip${draft.url.trim() ? ' is-set' : ''}${expandedConn === 'url' ? ' is-open' : ''}`}
                aria-expanded={expandedConn === 'url'}
                data-testid="conn-chip-url"
                onClick={() => setExpandedConn((prev) => (prev === 'url' ? null : 'url'))}
              >
                <span className="conn-chip-label">
                  <LinkIcon size={14} /> SNS·홈페이지
                </span>
                {draft.url.trim() && (
                  <span className="conn-chip-status">
                    <span className="conn-chip-check" aria-hidden="true">
                      <CheckIcon size={12} />
                    </span>
                    <span className="conn-chip-value">{describeLinkHost(draft.url)}</span>
                  </span>
                )}
              </button>
              <button
                type="button"
                className={`conn-chip${draft.phone.trim() ? ' is-set' : ''}${expandedConn === 'phone' ? ' is-open' : ''}`}
                aria-expanded={expandedConn === 'phone'}
                data-testid="conn-chip-phone"
                onClick={() => setExpandedConn((prev) => (prev === 'phone' ? null : 'phone'))}
              >
                <span className="conn-chip-label">
                  <PhoneIcon size={14} /> 전화번호
                </span>
                {draft.phone.trim() && (
                  <span className="conn-chip-status">
                    <span className="conn-chip-check" aria-hidden="true">
                      <CheckIcon size={12} />
                    </span>
                    <span className="conn-chip-value">{draft.phone.trim()}</span>
                  </span>
                )}
              </button>
            </div>

            {expandedConn === 'map' && (
              <div className="conn-panel">
                <label className="field-label conn-panel-label" htmlFor="place-map-url">
                  <MapTabIcon size={14} /> 지도 링크 <span className="field-hint-inline">(지역 버튼에 연결)</span>
                </label>
                <div className="input-with-btn">
                  <input
                    id="place-map-url"
                    type="url"
                    value={draft.map_url}
                    onChange={(e) => update('map_url', e.target.value)}
                    placeholder="검색으로 찾으면 자동으로 채워져요"
                  />
                  {draft.map_url.trim() && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('map_url', '')}>
                      지우기
                    </button>
                  )}
                </div>
              </div>
            )}

            {expandedConn === 'url' && (
              <div className="conn-panel">
                <label className="field-label conn-panel-label" htmlFor="place-url">
                  <LinkIcon size={14} /> SNS · 홈페이지 링크
                </label>
                <div className="input-with-btn">
                  <input
                    id="place-url"
                    type="url"
                    value={draft.url}
                    onChange={(e) => update('url', e.target.value)}
                    placeholder="https://instagram.com/... 또는 블로그·홈페이지"
                  />
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleCheckLink()} disabled={linkBusy}>
                    {linkBusy ? '확인 중…' : '링크 확인'}
                  </button>
                  {draft.url.trim() && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => update('url', '')}
                      aria-label="SNS · 홈페이지 링크 지우기"
                    >
                      <CloseIcon size={12} />
                    </button>
                  )}
                </div>
                {linkMsg && (
                  <div className={`info-banner ${linkMsg.kind}`} role="status">
                    {linkMsg.text}
                  </div>
                )}
              </div>
            )}

            {expandedConn === 'phone' && (
              <div className="conn-panel">
                <label className="field-label conn-panel-label" htmlFor="place-phone">
                  <PhoneIcon size={14} /> 전화번호
                </label>
                <div className="input-with-btn">
                  <input
                    id="place-phone"
                    type="tel"
                    inputMode="tel"
                    value={draft.phone}
                    onChange={(e) => update('phone', e.target.value)}
                    placeholder="예: 054-933-7555"
                  />
                  {draft.phone.trim() && (
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => update('phone', '')}>
                      지우기
                    </button>
                  )}
                </div>
              </div>
            )}
          </section>

          <div className="field-row">
            <div className="field">
              <span className="field-label">방문 상태</span>
              <div className="segmented" role="radiogroup" aria-label="방문 상태">
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.status === 'wish'}
                  className={`seg-btn${draft.status === 'wish' ? ' active' : ''}`}
                  onClick={() => update('status', 'wish')}
                >
                  가볼 곳
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.status === 'visited'}
                  className={`seg-btn${draft.status === 'visited' ? ' active' : ''}`}
                  onClick={() => {
                    setDraft((prev) => {
                      const next: Draft = {
                        ...prev,
                        status: 'visited',
                        visited_date: prev.visited_date || todayLocalDate(),
                      }
                      draftRef.current = next
                      return next
                    })
                  }}
                >
                  다녀온 곳
                </button>
              </div>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="place-visited-date">
                방문일 {draft.status !== 'visited' && <span className="field-hint-inline">(다녀온 곳 선택 시 기록)</span>}
              </label>
              <input
                id="place-visited-date"
                type="date"
                value={draft.visited_date}
                onChange={(e) => update('visited_date', e.target.value)}
                disabled={draft.status !== 'visited'}
              />
            </div>
          </div>

          {formError && (
            <div className="info-banner error" role="alert">
              {formError}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {place && (
            <>
              {confirmDelete ? (
                <span className="inline-confirm">
                  <span className="inline-confirm-text">삭제할까요?</span>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => {
                      setConfirmDelete(false)
                      onDelete(place.id)
                    }}
                  >
                    삭제
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                    취소
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={() => setConfirmDelete(true)}>
                  <TrashIcon size={14} /> 삭제
                </button>
              )}
            </>
          )}
          <div className="modal-footer-right">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              취소
            </button>
            <button type="button" className="btn btn-key" onClick={handleSave}>
              {place ? '저장' : '담기'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
