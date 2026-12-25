import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import L from 'leaflet'
import type { Course, Place, PlaceStatus } from '../types'
import { fallbackThumbDataUrl } from '../lib/imageFallback'
import { resolveCourseStops } from '../lib/courses'
import { getLinkButtonInfo, getPlaceLinkUrl } from '../lib/mapLinks'
import { inferRegionFromAddress } from '../lib/kakao'
import { CoverFallback } from './CoverFallback'
import { MapPicker, RegionMapButton } from './MapPicker'
import { CloseIcon, CourseIcon, FilterIcon, PencilIcon, PinIcon, ResetIcon, SearchIcon } from './Icons'
import { PLACE_SEARCH_PLACEHOLDER, matchesPlaceSearch } from '../lib/search'
import { isInKorea, kakaoLevelToZoom, leafletZoomToKakaoLevel, loadKakaoMapsSdk } from '../lib/kakaoMaps'
import type {
  KakaoCustomOverlay,
  KakaoLatLng,
  KakaoMap,
  KakaoMouseEvent,
  KakaoNamespace,
  KakaoPolyline,
} from '../lib/kakaoMaps'

interface MapPageProps {
  places: Place[]
  onUpdatePlace: (id: string, patch: Partial<Place>) => void
  onEdit: (place: Place) => void
  /** 핀 미리보기 카드가 열림/닫힘을 App 에 알려 — 카드와 겹치지 않게 플로팅 + 버튼을 숨긴다 */
  onPreviewOpenChange?: (open: boolean) => void
  /** 포토맵 상단 공유방 전환 바 (공유방을 보고 있을 때만 App 이 RoomBar 를 넘겨준다) */
  roomBar?: ReactNode
  /** 내 주변의 「위치 찍기」에서 넘어온 장소 id — 지도가 열리면 바로 위치 찍기 모드로 시작한다 */
  initialPlacingId?: string | null
  onInitialPlacingConsumed?: () => void
  /** `나들이 코스`의 `포토맵에서 동선 보기` — 숫자 핀 1, 2, 3과 점선으로 코스를 그린다 */
  courseRoute?: Course | null
  /** 포토맵의 동선 배너 `동선 닫기` */
  onCloseCourseRoute?: () => void
}

type PinnedPlace = Place & { lat: number; lng: number }

/** 지도에 표시할 방문 상태 필터 — 전체 · 가볼 곳 · 다녀온 곳 */
type MapStatusFilter = 'all' | PlaceStatus

/** 이 줌 이상으로 확대하면 폴라로이드 사진 핀, 그보다 축소하면 작은 고정핀으로 표시 */
const POLAROID_MIN_ZOOM = 13

/** 카카오맵 JavaScript 키(브라우저 번들에 공개되는 클라이언트 키) — 없으면 기존 Leaflet/CARTO 지도를 쓴다 */
const KAKAO_JS_KEY = String(import.meta.env.VITE_KAKAO_JS_KEY ?? '').trim()
/** 지도 엔진 — 카카오 SDK 로드 전·실패·국내 좌표 없음이면 leaflet 유지 */
type MapEngine = 'leaflet' | 'kakao'

/**
 * CARTO Basemaps 는 2026-09-25 부터 raster 타일에 API 키를 요구한다.
 * 키 없이 요청하면 HTTP 200 으로 'API KEY REQUIRED' 워터마크 타일(약 2KB)이 오기 때문에
 * tileerror 로는 알아챌 수 없어, 시작 시 타일 한 장을 probe 해서 정상 지도 타일이 아니면 CartoDB 를 건너뛴다.
 * 무료 키: https://carto.com/basemaps/apikey → Vercel 환경변수 VITE_CARTO_API_KEY 에 넣으면 된다.
 * probe 에도 같은 키를 붙여야 키를 넣은 뒤에도 워터마크 타일로 오인하지 않는다.
 */
const CARTO_API_KEY = String(import.meta.env.VITE_CARTO_API_KEY ?? '').trim()
/** CARTO 타일 URL 끝에 붙는 키 쿼리 (?key=...) — 키가 없으면 빈 문자열 */
const CARTO_KEY_QUERY = CARTO_API_KEY ? `?key=${encodeURIComponent(CARTO_API_KEY)}` : ''
/** 서울 도심 타일 한 장 — 정상 지도 타일이면 수십 KB, 워터마크 타일이면 약 2KB 라 크기로 구분한다 */
const CARTO_PROBE_URL = `https://a.basemaps.cartocdn.com/rastertiles/voyager/12/3492/1586.png${CARTO_KEY_QUERY}`
const CARTO_PROBE_MIN_BYTES = 4096

/** CartoDB Voyager 타일이 실제 지도인지 확인 (키 없음·키 오류로 워터마크 타일이면 false) */
async function probeCartoTiles(): Promise<boolean> {
  try {
    const res = await fetch(CARTO_PROBE_URL, { mode: 'cors', cache: 'no-store' })
    if (!res.ok) return false
    const blob = await res.blob()
    return blob.size >= CARTO_PROBE_MIN_BYTES
  } catch {
    return false
  }
}

/** 배경 지도 타일 소스 — 기본은 CartoDB Voyager, 타일 오류가 이어지면 Esri → OpenStreetMap 순으로 자동 전환 */
interface TileSource {
  name: string
  url: string
  options: L.TileLayerOptions
}

const TILE_SOURCES: TileSource[] = [
  {
    name: 'CartoDB Voyager',
    url:
      'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png' + CARTO_KEY_QUERY,
    options: {
      subdomains: 'abcd',
      maxZoom: 20,
      /**
       * CARTO raster 타일은 z18 이 최대다 — z19 이상은 403 ("Forbidden: raster tiles are available up to zoom 18").
       * maxNativeZoom: 18 을 두면 19~20 단계에서도 z18 타일을 키워서 보여 주므로 에러 타일 없이 매끄럽게 확대된다.
       */
      maxNativeZoom: 18,
      /**
       * detectRetina 는 끈다: Leaflet 은 detectRetina 가 켜진 레티나 기기(DPR>1)에서 타일 크기를 128px 로 줄이고
       * 요청 z 를 +1 해서 z19@2x 를 받는데, CARTO 는 z19 를 403 으로 거절해 타일 에러가 난다(실측 24/24 실패).
       * detectRetina 여부와 상관없이 Leaflet 은 레티나 기기에서 URL 의 {r} 을 자동으로 '@2x' 로 채워 주므로,
       * 여기서는 z18 @2x(512px) 고화질 타일을 그대로 받으면서 타일 에러가 없다.
       */
      detectRetina: false,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>',
    },
  },
  {
    name: 'Esri World Street Map',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
    options: {
      maxZoom: 20,
      maxNativeZoom: 17,
      attribution:
        'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a> — Esri, HERE, Garmin, &copy; OpenStreetMap contributors',
    },
  },
  {
    name: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    options: {
      maxZoom: 20,
      maxNativeZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
    },
  },
]

/** 연속으로 이만큼 타일 오류가 나면 다음 타일 소스로 자동 전환한다 */
const TILE_ERROR_FALLBACK_THRESHOLD = 4

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function safeDataUrlForAttr(url: string): string {
  return url.replace(/'/g, '%27').replace(/"/g, '%22')
}

/** 축소(전체 보기)용 작은 고정핀 HTML — 겹침이 적고 다녀온 곳/가볼 곳 색으로 구분 */
function buildCompactPinHtml(place: Place, active: boolean): string {
  const fullTitle = place.title || '장소'
  const stateClass = place.status === 'wish' ? 'wish' : 'visited'
  const glyph =
    place.status === 'wish'
      ? '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-9.5A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.5C19 15.6 12 20 12 20Z"/></svg>'
      : '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.6 4.6L19 7.5"/></svg>'
  return `<div class="cp-compact-pin ${stateClass}${active ? ' active' : ''}" title="${escapeHtml(fullTitle)}">
    <span class="cp-compact-pin-head" aria-hidden="true">${glyph}</span>
  </div>`
}

/** 폴라로이드 사진 핀 HTML (커스텀 divIcon 내부) */
function buildPolaroidHtml(place: Place, active: boolean): string {
  const rot = Math.max(-5, Math.min(5, Number.isFinite(place.pin_rotation) ? place.pin_rotation : 0))
  const img = place.image_url.trim()
  const fallbackThumb = safeDataUrlForAttr(fallbackThumbDataUrl(place.category))
  const imgHtml = img
    ? `<img class="cp-polaroid-thumb" src="${escapeHtml(img)}" alt="" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${fallbackThumb}'" />`
    : `<img class="cp-polaroid-thumb" src="${fallbackThumb}" alt="" />`
  const fullTitle = place.title || '장소'
  const shortTitle = fullTitle.length > 11 ? `${fullTitle.slice(0, 11)}…` : fullTitle
  const wishBadge = place.status === 'wish' ? '<span class="cp-polaroid-wish">가볼 곳</span>' : ''
  return `<div class="cp-polaroid ${place.status === 'wish' ? 'wish' : 'visited'}${active ? ' active' : ''}" style="--rot:${rot}deg" title="${escapeHtml(fullTitle)}">
    <span class="cp-polaroid-tack" aria-hidden="true"></span>
    ${wishBadge}
    ${imgHtml}
    <div class="cp-polaroid-caption">${escapeHtml(shortTitle)}</div>
  </div>`
}

function formatVisitedDate(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}. 방문`
}

/** 저장된 region(짧은 지역명 또는 상세 주소)에서 배지·필터용 짧은 지역명을 얻습니다. */
function regionLabel(region: string): string {
  return (inferRegionFromAddress(region) || region).trim()
}

function PreviewCover({ place }: { place: Place }) {
  const [err, setErr] = useState(false)
  const src = place.image_url.trim()
  useEffect(() => {
    setErr(false)
  }, [src])
  if (!src || err) {
    return <CoverFallback category={place.category} title={place.title} className="map-detail-cover cover-fallback" />
  }
  return <img className="map-detail-cover" src={src} alt={place.title} referrerPolicy="no-referrer" onError={() => setErr(true)} />
}

export function MapPage({
  places,
  onUpdatePlace,
  onEdit,
  onPreviewOpenChange,
  roomBar,
  initialPlacingId = null,
  onInitialPlacingConsumed,
  courseRoute = null,
  onCloseCourseRoute,
}: MapPageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markersLayerRef = useRef<L.LayerGroup | null>(null)
  const courseLayerRef = useRef<L.LayerGroup | null>(null)
  const markersRef = useRef<Map<string, L.Marker>>(new Map())
  const didFitRef = useRef(false)
  /** 마지막으로 화면을 맞춘 코스 서명 — 같은 코스에서 목록만 바뀔 때 지도를 다시 흔들지 않는다 */
  const courseFitRef = useRef('')
  /** 지도 엔진: 카카오 SDK 가 준비되면 kakao, 아니면 기존 Leaflet */
  const [engine, setEngine] = useState<MapEngine>('leaflet')
  const engineRef = useRef<MapEngine>('leaflet')
  engineRef.current = engine
  const kakaoNsRef = useRef<KakaoNamespace | null>(null)
  const kakaoMapRef = useRef<KakaoMap | null>(null)
  const kakaoMarkersRef = useRef<Map<string, KakaoCustomOverlay>>(new Map())
  const kakaoCourseOverlaysRef = useRef<KakaoCustomOverlay[]>([])
  const kakaoCourseLineRef = useRef<KakaoPolyline | null>(null)

  const [mapStatus, setMapStatus] = useState<MapStatusFilter>('all')
  const [mapRegion, setMapRegion] = useState('all')
  const [search, setSearch] = useState('')
  // 필터(상태·지역) 접기/펼치기 — 모아보기와 같은 톤의 필터 버튼 하나로 접아 둔다
  const [filterOpen, setFilterOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [placingId, setPlacingId] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [pickerPlace, setPickerPlace] = useState<Place | null>(null)
  const [notice, setNotice] = useState('')
  const [zoomLevel, setZoomLevel] = useState(8)

  // 최신 값 참조 (Leaflet 이벤트 핸들러가 오래된 클로저를 잡지 않도록)
  const placesRef = useRef(places)
  placesRef.current = places
  const placingIdRef = useRef<string | null>(null)
  placingIdRef.current = placingId
  const selectedIdRef = useRef<string | null>(null)
  selectedIdRef.current = selectedId
  const onUpdateRef = useRef(onUpdatePlace)
  onUpdateRef.current = onUpdatePlace

  const regions = useMemo(
    () =>
      Array.from(new Set(places.map((p) => regionLabel(p.region)).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ko')),
    [places],
  )

  const query = search.trim().toLowerCase()

  /** 지역·검색어만 적용한 목록 — 상태 칩 개수는 이 기준으로 센다 */
  const scopedPlaces = useMemo(
    () => places.filter((p) => (mapRegion === 'all' || regionLabel(p.region) === mapRegion) && matchesPlaceSearch(p, query)),
    [places, mapRegion, query],
  )

  const activeFilterCount = (mapStatus !== 'all' ? 1 : 0) + (mapRegion !== 'all' ? 1 : 0)
  const resetMapFilters = () => {
    setMapStatus('all')
    setMapRegion('all')
  }

  const statusCounts = useMemo(
    () => ({
      all: scopedPlaces.length,
      wish: scopedPlaces.filter((p) => p.status === 'wish').length,
      visited: scopedPlaces.filter((p) => p.status === 'visited').length,
    }),
    [scopedPlaces],
  )

  const pinnedPlaces = useMemo<PinnedPlace[]>(() => {
    return scopedPlaces
      .filter((p) => mapStatus === 'all' || p.status === mapStatus)
      .filter((p): p is PinnedPlace => p.lat !== null && p.lng !== null)
  }, [scopedPlaces, mapStatus])

  /** 위치 미지정 장소: 지역 칩·검색 필터만 적용 (상태 칩과 무관하게 위치를 찍을 수 있도록) */
  const unplacedPlaces = useMemo(
    () => scopedPlaces.filter((p) => p.lat === null || p.lng === null),
    [scopedPlaces],
  )

  const selectedPlace = useMemo(
    () => (selectedId ? places.find((p) => p.id === selectedId) ?? null : null),
    [places, selectedId],
  )
  const previewOpen = selectedPlace !== null

  // 미리보기 카드는 지도 하단(모바일은 전체 폭)에 떠서 우측 하단 플로팅 + 버튼과 겹칠 수 있다 → 열려 있는 동안 숨김
  useEffect(() => {
    onPreviewOpenChange?.(previewOpen)
    return () => {
      if (previewOpen) onPreviewOpenChange?.(false)
    }
  }, [previewOpen, onPreviewOpenChange])
  const selectedLinkUrl = selectedPlace ? getPlaceLinkUrl(selectedPlace) : ''
  const selectedLinkInfo = getLinkButtonInfo(selectedLinkUrl)

  const placingTarget = useMemo(
    () => (placingId ? places.find((p) => p.id === placingId) ?? null : null),
    [places, placingId],
  )

  const panMapTo = (lat: number, lng: number) => {
    const kakao = kakaoNsRef.current
    const kakaoMap = kakaoMapRef.current
    if (engineRef.current === 'kakao' && kakao && kakaoMap) {
      kakaoMap.panTo(new kakao.maps.LatLng(lat, lng))
      return
    }
    mapRef.current?.panTo([lat, lng])
  }

  /** 지정 좌표로 지도를 옮기고 최소 Zoom(Leaflet 기준)까지는 확대해 둔다 */
  const focusMapAt = (lat: number, lng: number, minZoom: number) => {
    const kakao = kakaoNsRef.current
    const kakaoMap = kakaoMapRef.current
    if (engineRef.current === 'kakao' && kakao && kakaoMap) {
      const targetLevel = Math.min(leafletZoomToKakaoLevel(minZoom), kakaoMap.getLevel())
      kakaoMap.setLevel(targetLevel)
      kakaoMap.setCenter(new kakao.maps.LatLng(lat, lng))
      return
    }
    const map = mapRef.current
    if (map) map.setView([lat, lng], Math.max(map.getZoom(), minZoom), { animate: false })
  }

  const handleMapClick = (lat: number, lng: number) => {
    const placing = placingIdRef.current
    if (!placing) {
      // 위치 찍기 모드가 아닐 때 지도 빈 곳을 누르면 열린 핀 미리보기 카드를 닫는다
      if (selectedIdRef.current) setSelectedId(null)
      return
    }
    const target = placesRef.current.find((p) => p.id === placing)
    if (!target) {
      setPlacingId(null)
      return
    }
    onUpdateRef.current(target.id, { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) })
    setPlacingId(null)
    setSelectedId(target.id)
    setDrawerOpen(false)
    // 방금 배치한 핀이 지금 필터에 가려지지 않게 보여 준다
    if (target.status === 'wish') setMapStatus((prev) => (prev === 'visited' ? 'all' : prev))
    else setMapStatus((prev) => (prev === 'wish' ? 'all' : prev))
    setNotice(`「${target.title}」 위치를 지도에 꽂았어요`)
    panMapTo(lat, lng)
  }
  const onMapClickRef = useRef(handleMapClick)
  onMapClickRef.current = handleMapClick

  const handlePinClick = (place: PinnedPlace) => {
    if (placingIdRef.current) {
      // 위치 찍기 모드에서 다른 핀을 누르면 그 좌표로 배치
      handleMapClick(place.lat, place.lng)
      return
    }
    setSelectedId(place.id)
  }
  const onPinClickRef = useRef(handlePinClick)
  onPinClickRef.current = handlePinClick

  /** 카카오 지도의 LatLngBounds 로 핀·코스 전체가 보이게 맞춘다 (Leaflet fitBounds.pad(maxZoom) 대응) */
  const fitKakaoBounds = (points: { lat: number; lng: number }[], padRatio: number, maxLevel: number) => {
    const kakao = kakaoNsRef.current
    const map = kakaoMapRef.current
    if (!kakao || !map || points.length === 0) return
    let minLat = Infinity
    let maxLat = -Infinity
    let minLng = Infinity
    let maxLng = -Infinity
    for (const p of points) {
      if (p.lat < minLat) minLat = p.lat
      if (p.lat > maxLat) maxLat = p.lat
      if (p.lng < minLng) minLng = p.lng
      if (p.lng > maxLng) maxLng = p.lng
    }
    const latSpan = maxLat - minLat
    const lngSpan = maxLng - minLng
    const latPad = Math.max(latSpan * padRatio, 0.004)
    const lngPad = Math.max(lngSpan * padRatio, 0.004)
    const bounds = new kakao.maps.LatLngBounds()
    bounds.extend(new kakao.maps.LatLng(minLat - latPad, minLng - lngPad))
    bounds.extend(new kakao.maps.LatLng(maxLat + latPad, maxLng + lngPad))
    map.setBounds(bounds)
    // Leaflet fitBounds 의 maxZoom 처럼 — 너무 가까이 확대됐으면(레벨이 작으면) 최대 확대 레벨로 제한
    if (map.getLevel() < maxLevel) map.setLevel(maxLevel)
  }

  // 0) 카카오맵 SDK 동적 로드 — JavaScript 키가 있고 국내 좌표가 있을 때만 시도, 실패하면 Leaflet 유지
  const kakaoCandidates = useMemo(() => {
    if (!KAKAO_JS_KEY) return false
    const coords = places.filter((p): p is PinnedPlace => p.lat !== null && p.lng !== null)
    if (coords.length > 0 && !coords.some((p) => isInKorea(p.lat, p.lng))) return false
    return true
  }, [places])

  useEffect(() => {
    if (!kakaoCandidates) return
    let cancelled = false
    loadKakaoMapsSdk(KAKAO_JS_KEY)
      .then((kakao) => {
        if (cancelled) return
        kakaoNsRef.current = kakao
        setEngine('kakao')
      })
      .catch((err) => {
        if (cancelled) return
        console.warn('[코코플레이스] 카카오맵 SDK 를 불러오지 못해 기존 지도(CARTO)로 표시합니다:', err)
      })
    return () => {
      cancelled = true
    }
  }, [kakaoCandidates])

  // 국내 좌표가 모두 사라지면(해외만 남으면) 기존 Leaflet 지도로 돌아간다
  useEffect(() => {
    if (!kakaoCandidates && engine === 'kakao') setEngine('leaflet')
  }, [kakaoCandidates, engine])

  // 1-a) 카카오맵 초기화 — engine 이 kakao 로 바뀌면 기존 Leaflet 정리 위에 같은 자리에 만든다
  useEffect(() => {
    if (engine !== 'kakao') return
    const el = containerRef.current
    const kakao = kakaoNsRef.current
    if (!el || !kakao) return

    el.innerHTML = ''
    const host = document.createElement('div')
    host.className = 'kakao-host'
    el.appendChild(host)

    didFitRef.current = false
    courseFitRef.current = ''

    const map = new kakao.maps.Map(host, {
      center: new kakao.maps.LatLng(35.95, 128.1),
      level: leafletZoomToKakaoLevel(8),
    })
    kakaoMapRef.current = map
    setZoomLevel(kakaoLevelToZoom(map.getLevel()))

    const handleZoom = () => setZoomLevel(kakaoLevelToZoom(map.getLevel()))
    const handleClick = (e: KakaoMouseEvent) => {
      const latlng: KakaoLatLng | undefined = e?.latLng
      if (!latlng) return
      onMapClickRef.current(latlng.getLat(), latlng.getLng())
    }
    kakao.maps.event.addListener(map, 'zoomend', handleZoom)
    kakao.maps.event.addListener(map, 'zoom_changed', handleZoom)
    kakao.maps.event.addListener(map, 'click', handleClick)

    const resizeTimer = window.setTimeout(() => {
      if (kakaoMapRef.current === map) map.relayout()
    }, 150)

    return () => {
      window.clearTimeout(resizeTimer)
      kakao.maps.event.removeListener(map, 'zoomend', handleZoom)
      kakao.maps.event.removeListener(map, 'zoom_changed', handleZoom)
      kakao.maps.event.removeListener(map, 'click', handleClick)
      kakaoMarkersRef.current.forEach((overlay) => overlay.setMap(null))
      kakaoMarkersRef.current.clear()
      kakaoCourseOverlaysRef.current.forEach((overlay) => overlay.setMap(null))
      kakaoCourseOverlaysRef.current = []
      kakaoCourseLineRef.current?.setMap(null)
      kakaoCourseLineRef.current = null
      el.innerHTML = ''
      kakaoMapRef.current = null
      didFitRef.current = false
      courseFitRef.current = ''
    }
  }, [engine])

  // 1) Leaflet 지도 초기화 (leaflet 직접 사용 — react-leaflet 의존성 없음) — 카카오 SDK 로드 전·실패 시의 기본 지도
  useEffect(() => {
    if (engine !== 'leaflet') return
    const el = containerRef.current
    if (!el) return
    el.innerHTML = ''
    didFitRef.current = false
    courseFitRef.current = ''

    const map = L.map(el, {
      zoomControl: false,
      attributionControl: true,
      minZoom: 3,
      // 타일 레이어의 maxZoom(20)과 같은 선 — 20 을 넘겨 더 확대하면 타일이 사라지므로 지도 자체를 20 에서 멈춘다
      maxZoom: 20,
      worldCopyJump: true,
    })
    map.setView([35.95, 128.1], 8)
    setZoomLevel(map.getZoom())

    map.on('zoomend', () => {
      setZoomLevel(map.getZoom())
    })

    L.control.zoom({ position: 'bottomleft' }).addTo(map)

    // 배경 타일: CartoDB Voyager 로 시작하고, 타일 오류가 연속 TILE_ERROR_FALLBACK_THRESHOLD 회 이상
    // 나면 Esri World Street Map → OpenStreetMap 순으로 자동 전환한다
    // (PC 회사 네트워크 등에서 한 타일 서버가 막혀 있어도 지도가 뜨도록)
    let tileSourceIndex = 0
    let consecutiveTileErrors = 0
    let switchingTileSource = false
    let activeTileLayer: L.TileLayer | null = null
    const fallbackTimers: number[] = []

    const applyTileSource = (index: number) => {
      const sourceIndex = Math.min(index, TILE_SOURCES.length - 1)
      const source = TILE_SOURCES[sourceIndex]
      tileSourceIndex = sourceIndex
      consecutiveTileErrors = 0

      const previousLayer = activeTileLayer
      let previousRemoved = false
      const removePreviousLayer = () => {
        if (previousRemoved) return
        previousRemoved = true
        if (previousLayer && map.hasLayer(previousLayer)) map.removeLayer(previousLayer)
      }

      const layer = L.tileLayer(source.url, source.options)
      const layerIndex = sourceIndex
      // 지난 레이어가 남긴 늦은 이벤트가 새 레이어의 판단에 끼어들지 않게 현재 레이어만 반응한다
      layer.on('tileload', () => {
        if (layerIndex !== tileSourceIndex) return
        consecutiveTileErrors = 0
        removePreviousLayer()
      })
      layer.on('load', () => {
        if (layerIndex === tileSourceIndex) removePreviousLayer()
      })
      layer.on('tileerror', () => {
        if (layerIndex !== tileSourceIndex) return
        consecutiveTileErrors += 1
        if (consecutiveTileErrors < TILE_ERROR_FALLBACK_THRESHOLD) return
        if (layerIndex >= TILE_SOURCES.length - 1) return
        if (switchingTileSource) return
        switchingTileSource = true
        const nextIndex = layerIndex + 1
        console.warn(
          `[코코플레이스] 지도 타일 오류 ${consecutiveTileErrors}건 연속 — ${source.name} → ${TILE_SOURCES[nextIndex].name} 로 전환합니다`,
        )
        // 오류 이벤트가 몰려 들어오는 중에 레이어를 바꾸지 않도록 다음 틱에 전환한다
        const timer = window.setTimeout(() => {
          switchingTileSource = false
          if (mapRef.current !== map) return
          applyTileSource(nextIndex)
        }, 0)
        fallbackTimers.push(timer)
      })

      layer.addTo(map)
      activeTileLayer = layer
    }

    // 시작 타일 정하기: probe(키가 있으면 키를 붙여서)로 실제 지도 타일이 오는지 확인해
    // 워터마크 타일이거나 키가 없으면 CartoDB 를 건너뛰고 Esri World Street Map 으로 시작한다
    let disposed = false
    const startTileSource = async () => {
      let startIndex = 0
      const cartoOk = await probeCartoTiles()
      if (disposed || mapRef.current !== map) return
      if (!cartoOk) {
        startIndex = 1
        console.warn(
          CARTO_API_KEY
            ? '[코코플레이스] CartoDB Voyager 타일 확인 실패(키 오류 또는 워터마크) — Esri World Street Map 로 시작합니다'
            : '[코코플레이스] CartoDB Voyager API 키 없음(워터마크 타일) — Esri World Street Map 로 시작합니다',
        )
      }
      applyTileSource(startIndex)
    }
    mapRef.current = map
    void startTileSource()

    map.on('click', (e: L.LeafletMouseEvent) => {
      onMapClickRef.current(e.latlng.lat, e.latlng.lng)
    })

    const resizeTimer = window.setTimeout(() => map.invalidateSize(), 150)

    return () => {
      disposed = true
      window.clearTimeout(resizeTimer)
      fallbackTimers.forEach((timer) => window.clearTimeout(timer))
      map.off()
      map.remove()
      // Leaflet 이 컨테이너에 붙인 클래스 정리 — 카카오맵으로 넘어간 뒤 `.leaflet-container` 로 남지 않게
      el.classList.remove('leaflet-container', 'leaflet-touch', 'leaflet-fade-anim', 'leaflet-grab', 'leaflet-touch-drag', 'leaflet-touch-zoom')
      mapRef.current = null
      activeTileLayer = null
      markersLayerRef.current = null
      markersRef.current.clear()
      courseLayerRef.current = null
      courseFitRef.current = ''
      didFitRef.current = false
    }
  }, [engine])

  // 2) 첫 로드 시 핀 전체가 보이도록 지도 범위 맞춤
  useEffect(() => {
    if (didFitRef.current) return
    const withCoords = places.filter((p): p is PinnedPlace => p.lat !== null && p.lng !== null)
    if (withCoords.length === 0) return
    if (engine === 'kakao') {
      const map = kakaoMapRef.current
      if (!map) return
      didFitRef.current = true
      fitKakaoBounds(withCoords, 0.35, leafletZoomToKakaoLevel(12))
      setZoomLevel(kakaoLevelToZoom(map.getLevel()))
      return
    }
    const map = mapRef.current
    if (!map) return
    didFitRef.current = true
    const bounds = L.latLngBounds(withCoords.map((p) => [p.lat, p.lng] as [number, number]))
    map.fitBounds(bounds.pad(0.35), { maxZoom: 12, animate: false })
    setZoomLevel(map.getZoom())
  }, [places, engine])

  // 3) 줌 레벨에 따라 핀 마커 동기화 — 축소 시 작은 고정핀, 확대 시 폴라로이드 사진 핀
  useEffect(() => {
    if (engine === 'kakao') {
      const kakao = kakaoNsRef.current
      const map = kakaoMapRef.current
      if (!kakao || !map) return
      kakaoMarkersRef.current.forEach((overlay) => overlay.setMap(null))
      kakaoMarkersRef.current.clear()

      const useCompact = zoomLevel < POLAROID_MIN_ZOOM
      pinnedPlaces.forEach((p) => {
        const active = p.id === selectedId
        const root = document.createElement('div')
        root.className = useCompact ? 'cp-pin-root cp-pin-root--compact' : 'cp-pin-root'
        root.style.width = useCompact ? '30px' : '96px'
        root.style.height = useCompact ? '38px' : '122px'
        root.innerHTML = useCompact ? buildCompactPinHtml(p, active) : buildPolaroidHtml(p, active)
        root.addEventListener('click', (event) => {
          event.stopPropagation()
          onPinClickRef.current(p)
        })
        const overlay = new kakao.maps.CustomOverlay({
          position: new kakao.maps.LatLng(p.lat, p.lng),
          content: root,
          xAnchor: 0.5,
          yAnchor: useCompact ? 36 / 38 : 118 / 122,
          zIndex: active ? 2100 : 100,
          clickable: true,
        })
        overlay.setMap(map)
        kakaoMarkersRef.current.set(p.id, overlay)
      })
      return
    }
    const map = mapRef.current
    if (!map) return
    if (!markersLayerRef.current) {
      markersLayerRef.current = L.layerGroup().addTo(map)
    }
    const layer = markersLayerRef.current
    layer.clearLayers()
    markersRef.current.clear()

    const useCompact = zoomLevel < POLAROID_MIN_ZOOM

    pinnedPlaces.forEach((p) => {
      const active = p.id === selectedId
      const marker = L.marker([p.lat, p.lng], {
        icon: useCompact
          ? L.divIcon({
              className: 'cp-pin-root cp-pin-root--compact',
              html: buildCompactPinHtml(p, active),
              iconSize: [30, 38],
              iconAnchor: [15, 36],
            })
          : L.divIcon({
              className: 'cp-pin-root',
              html: buildPolaroidHtml(p, active),
              iconSize: [96, 122],
              iconAnchor: [48, 118],
            }),
        riseOnHover: true,
        zIndexOffset: active ? 2000 : 0,
        keyboard: false,
      })
      marker.on('click', () => {
        onPinClickRef.current(p)
      })
      marker.addTo(layer)
      markersRef.current.set(p.id, marker)
    })
  }, [engine, pinnedPlaces, selectedId, zoomLevel])

  // 3-1) 나들이 코스 동선 — 숫자 핀 1, 2, 3을 순서대로 찍고 점선으로 잇는다 (코스 장소는 스냅샷 좌표로도 그린다)
  const coursePoints = useMemo(() => {
    if (!courseRoute) return []
    const resolved = resolveCourseStops(courseRoute, places)
    return resolved
      .map((s, idx) => ({ ...s, order: idx + 1 }))
      .filter((s): s is typeof s & { lat: number; lng: number } => s.lat !== null && s.lng !== null)
  }, [courseRoute, places])
  const courseStopCount = courseRoute ? resolveCourseStops(courseRoute, places).length : 0
  const courseSignature = courseRoute
    ? `${courseRoute.id}:${coursePoints.map((p) => `${p.placeId}:${p.lat}:${p.lng}`).join(',')}`
    : ''

  useEffect(() => {
    if (engine === 'kakao') {
      const kakao = kakaoNsRef.current
      const map = kakaoMapRef.current
      if (!kakao || !map) return
      kakaoCourseOverlaysRef.current.forEach((overlay) => overlay.setMap(null))
      kakaoCourseOverlaysRef.current = []
      kakaoCourseLineRef.current?.setMap(null)
      kakaoCourseLineRef.current = null
      if (coursePoints.length === 0) return

      const path = coursePoints.map((p) => new kakao.maps.LatLng(p.lat, p.lng))
      if (path.length >= 2) {
        // 코랄 점선 — Leaflet dashArray '1 10' · lineCap round 와 같은 둥근 점선 느낌.
        // 카카오 SDK 실측: strokeStyle 'dotted' 는 이 버전에서 실선으로 그려지고, 'dashed' 가 0.4px·7.6px 간격 둥근 점선으로 나온다
        kakaoCourseLineRef.current = new kakao.maps.Polyline({
          map,
          path,
          strokeWeight: 4,
          strokeColor: '#D94E28',
          strokeOpacity: 0.9,
          strokeStyle: 'dashed',
          zIndex: 3000,
        })
      }
      coursePoints.forEach((p, idx) => {
        const root = document.createElement('div')
        root.className = 'cp-course-pin-root'
        root.style.width = '38px'
        root.style.height = '38px'
        root.innerHTML = `<div class="cp-course-pin" data-course-order="${p.order}" title="${escapeHtml(p.title)}"><span>${p.order}</span></div>`
        root.addEventListener('click', (event) => {
          event.stopPropagation()
          const live = placesRef.current.find((pl) => pl.id === p.placeId)
          if (live) setSelectedId(live.id)
        })
        const overlay = new kakao.maps.CustomOverlay({
          position: path[idx],
          content: root,
          xAnchor: 0.5,
          yAnchor: 0.5,
          zIndex: 3100,
          clickable: true,
        })
        overlay.setMap(map)
        kakaoCourseOverlaysRef.current.push(overlay)
      })
      if (courseFitRef.current !== courseSignature) {
        courseFitRef.current = courseSignature
        fitKakaoBounds(coursePoints, 0.3, leafletZoomToKakaoLevel(14))
        setZoomLevel(kakaoLevelToZoom(map.getLevel()))
      }
      return
    }
    const map = mapRef.current
    if (!map) return
    if (!courseLayerRef.current) {
      courseLayerRef.current = L.layerGroup().addTo(map)
    }
    const layer = courseLayerRef.current
    layer.clearLayers()
    if (coursePoints.length === 0) return
    const latlngs = coursePoints.map((p) => [p.lat, p.lng] as [number, number])
    if (latlngs.length >= 2) {
      L.polyline(latlngs, {
        color: '#D94E28',
        weight: 3.5,
        dashArray: '1 10',
        lineCap: 'round',
        opacity: 0.9,
        interactive: false,
      }).addTo(layer)
    }
    coursePoints.forEach((p, idx) => {
      const marker = L.marker(latlngs[idx], {
        icon: L.divIcon({
          className: 'cp-course-pin-root',
          html: `<div class="cp-course-pin" data-course-order="${p.order}" title="${escapeHtml(p.title)}"><span>${p.order}</span></div>`,
          iconSize: [38, 38],
          iconAnchor: [19, 19],
        }),
        zIndexOffset: 3000,
        keyboard: false,
      })
      marker.on('click', () => {
        const live = placesRef.current.find((pl) => pl.id === p.placeId)
        if (live) setSelectedId(live.id)
      })
      marker.addTo(layer)
    })
    if (courseFitRef.current !== courseSignature) {
      courseFitRef.current = courseSignature
      map.fitBounds(L.latLngBounds(latlngs).pad(0.3), { maxZoom: 14, animate: false })
      setZoomLevel(map.getZoom())
    }
  }, [engine, coursePoints, courseSignature])

  // 4) 안내 문구 자동 숨김
  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(''), 3200)
    return () => window.clearTimeout(t)
  }, [notice])

  // 5) 선택된 장소가 없어지면 선택 해제
  useEffect(() => {
    if (selectedId && !places.some((p) => p.id === selectedId)) setSelectedId(null)
    if (placingId && !places.some((p) => p.id === placingId)) setPlacingId(null)
  }, [places, selectedId, placingId])

  // Esc: 위치 찍기 취소 / 미리보기 닫기 / 서랍 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // 지도 선택 팝업이 열려 있으면 팝업만 닫도록 여기서는 무시
      if (document.querySelector('.map-picker')) return
      if (placingId) setPlacingId(null)
      else if (selectedId) setSelectedId(null)
      else if (drawerOpen) setDrawerOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [placingId, selectedId, drawerOpen])

  const startPlacing = (id: string) => {
    setPlacingId(id)
    setSelectedId(null)
    setDrawerOpen(false)
  }

  // 내 주변의 「위치 찍기」로 들어오면 그 장소를 바로 위치 찍기 모드로 시작한다
  useEffect(() => {
    if (!initialPlacingId) return
    const target = places.find((p) => p.id === initialPlacingId)
    if (!target) return
    setPlacingId(initialPlacingId)
    setSelectedId(null)
    setDrawerOpen(false)
    if (target.lat !== null && target.lng !== null) {
      focusMapAt(target.lat, target.lng, 14)
    }
    onInitialPlacingConsumed?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPlacingId, places])

  const statusChips: [MapStatusFilter, string][] = [
    ['all', '전체'],
    ['wish', '가볼 곳'],
    ['visited', '다녀온 곳'],
  ]

  return (
    <section className="map-page" aria-label="포토맵">
      <div className="map-stage">
        <div
          ref={containerRef}
          className={`leaflet-host${placingId ? ' placing-mode' : ''}`}
          data-zoom={zoomLevel}
          data-engine={engine}
        />

        {engine === 'kakao' && (
          <div className="kakao-zoom-control" role="group" aria-label="지도 확대·축소">
            <button
              type="button"
              aria-label="확대"
              onClick={() => {
                const map = kakaoMapRef.current
                if (map) map.setLevel(Math.max(1, map.getLevel() - 1))
              }}
            >
              +
            </button>
            <button
              type="button"
              aria-label="축소"
              onClick={() => {
                const map = kakaoMapRef.current
                if (map) map.setLevel(Math.min(14, map.getLevel() + 1))
              }}
            >
              −
            </button>
          </div>
        )}

        <div className="map-top-layer">
          {roomBar}
          {courseRoute && (
            <div className="course-route-banner" role="status" data-testid="course-route-banner">
              <span className="course-route-banner-text">
                <span className="course-route-banner-icon" aria-hidden="true">
                  <CourseIcon size={15} />
                </span>
                <span className="course-route-banner-label">
                  <strong>{courseRoute.title}</strong>
                  <span className="course-route-banner-sub" data-testid="course-route-sub">
                    코스 동선 ·{' '}
                    {coursePoints.length > 0
                      ? `${coursePoints.length}곳 · ${coursePoints.map((p) => p.order).join(' → ')}`
                      : '지도에 표시할 위치가 있는 장소가 없어요'}
                    {courseStopCount > coursePoints.length && ` (위치 없는 ${courseStopCount - coursePoints.length}곳 제외)`}
                  </span>
                </span>
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onCloseCourseRoute?.()}
                data-testid="course-route-close"
              >
                동선 닫기
              </button>
            </div>
          )}
          <div className="map-overlay-bar">
            <div className="map-search-row">
              <div className="map-search">
                <span className="search-icon" aria-hidden="true">
                  <SearchIcon size={18} />
                </span>
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={PLACE_SEARCH_PLACEHOLDER}
                  aria-label="지도 장소 검색"
                  data-testid="map-search-input"
                />
              </div>
              <button
                type="button"
                className={`board-tool-btn map-filter-btn${filterOpen ? ' open' : ''}${activeFilterCount > 0 ? ' has-active' : ''}`}
                aria-label={
                  filterOpen
                    ? '필터 접기'
                    : `지도 필터 열기${activeFilterCount > 0 ? ` (활성 필터 ${activeFilterCount}개)` : ''}`
                }
                aria-expanded={filterOpen}
                aria-controls="map-filter-panel"
                data-testid="map-filter-toggle"
                onClick={() => setFilterOpen((v) => !v)}
              >
                <FilterIcon size={17} />
                {activeFilterCount > 0 && (
                  <span
                    className="filter-badge board-tool-badge"
                    data-testid="map-filter-active-count"
                    aria-label={`활성 필터 ${activeFilterCount}개`}
                  >
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            <div
              id="map-filter-panel"
              className={`filter-collapse map-filter-collapse${filterOpen ? ' open' : ''}`}
              aria-hidden={!filterOpen}
            >
              <div className="filter-collapse-inner">
                <div className="filter-panel map-filter-panel">
                  <div className="status-tabs-row">
                    <div className="status-tabs" role="tablist" aria-label="지도에 표시할 방문 상태">
                      {statusChips.map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          role="tab"
                          aria-selected={mapStatus === value}
                          className={`status-tab status-tab--${value}${mapStatus === value ? ' active' : ''}`}
                          data-testid={`map-status-${value}`}
                          onClick={() => setMapStatus(value)}
                        >
                          {label}
                          <span className="status-tab-count">{statusCounts[value]}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="filter-row">
                    <div className="filter-chips-track" role="group" aria-label="지역 필터">
                      <button
                        type="button"
                        className={`category-chip map-region-chip${mapRegion === 'all' ? ' active' : ''}`}
                        aria-pressed={mapRegion === 'all'}
                        data-testid="map-region-all"
                        onClick={() => setMapRegion('all')}
                      >
                        <PinIcon size={13} /> 전체
                      </button>
                      {regions.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`category-chip map-region-chip${mapRegion === r ? ' active' : ''}`}
                          aria-pressed={mapRegion === r}
                          data-testid={`map-region-${r}`}
                          onClick={() => setMapRegion(r)}
                        >
                          <PinIcon size={13} /> {r}
                        </button>
                      ))}
                    </div>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        className="filter-reset-chip"
                        data-testid="map-filter-reset"
                        onClick={resetMapFilters}
                      >
                        <ResetIcon size={11} /> 초기화
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="map-overlay-row map-overlay-row--compact">
              <button
                type="button"
                className={`chip-btn unplaced-btn${drawerOpen ? ' active' : ''}`}
                aria-expanded={drawerOpen}
                aria-controls="unplaced-drawer"
                data-testid="map-unplaced-toggle"
                onClick={() => setDrawerOpen((v) => !v)}
              >
                <PinIcon size={13} /> 위치 미지정 {unplacedPlaces.length}
                <span className="chip-caret" aria-hidden="true">
                  {drawerOpen ? '▾' : '▸'}
                </span>
              </button>
            </div>
          </div>

          {zoomLevel < POLAROID_MIN_ZOOM && pinnedPlaces.length > 0 && !placingTarget && (
            <div className="map-zoom-hint" role="note">
              <SearchIcon size={13} /> 확대하면 사진 핀으로 바뀌어요
            </div>
          )}

          {placingTarget && (
            <div className="placing-banner" role="status">
              <span>
                <PinIcon size={14} /> 「{placingTarget.title}」 놓을 위치를 지도에서 클릭하세요
                <span className="placing-sub"> (핀이 이미 있는 곳을 눌러도 그 자리로 배치돼요)</span>
              </span>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setPlacingId(null)}>
                취소
              </button>
            </div>
          )}

          {notice && (
            <div className="map-notice" role="status">
              {notice}
            </div>
          )}

          {drawerOpen && (
            <aside className="unplaced-drawer" id="unplaced-drawer" aria-label="위치 미지정 목록">
              <div className="drawer-head">
                <h3 className="drawer-title">위치 미지정 {unplacedPlaces.length}</h3>
                <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="서랍 닫기">
                  <CloseIcon size={15} />
                </button>
              </div>
              {unplacedPlaces.length === 0 ? (
                <p className="drawer-empty">이 지역의 모든 장소가 지도에 배치됐어요.</p>
              ) : (
                <>
                  <p className="drawer-desc">장소를 고르고 지도를 클릭하면 그 자리에 폴라로이드 핀이 꽂혀요.</p>
                  <ul className="drawer-list">
                    {unplacedPlaces.map((p) => (
                      <li key={p.id} className="drawer-item">
                        <div className="drawer-item-info">
                          <span className="drawer-item-title">{p.title}</span>
                          <span className="drawer-item-tags">
                            {p.region && (
                              <span className="tag tag-region">
                                <PinIcon size={11} /> {regionLabel(p.region)}
                              </span>
                            )}
                            {p.category && <span className="tag tag-category">{p.category}</span>}
                            <span className={`tag ${p.status === 'visited' ? 'tag-visited' : 'tag-wish'}`}>
                              {p.status === 'visited' ? '다녀온 곳' : '가볼 곳'}
                            </span>
                          </span>
                        </div>
                        <div className="drawer-item-actions">
                          <button type="button" className="btn btn-key btn-xs" onClick={() => startPlacing(p.id)}>
                            <PinIcon size={12} /> 위치 찍기
                          </button>
                          <button type="button" className="btn btn-ghost btn-xs" onClick={() => onEdit(p)} aria-label={`${p.title} 수정`}>
                            <PencilIcon size={13} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </aside>
          )}
        </div>

        {selectedPlace && (
          <div className="map-detail-card" role="dialog" aria-label={`${selectedPlace.title} 미리보기`}>
            <button
              type="button"
              className="icon-btn map-detail-close"
              onClick={() => setSelectedId(null)}
              aria-label="미리보기 닫기"
            >
              <CloseIcon size={15} />
            </button>

            <div className="map-detail-top">
              <div className="map-detail-thumb">
                <PreviewCover place={selectedPlace} />
              </div>
              <div className="map-detail-info">
                <div className="tag-row map-detail-tags">
                  {selectedPlace.region && <RegionMapButton place={selectedPlace} />}
                  {selectedPlace.category && <span className="tag tag-category">{selectedPlace.category}</span>}
                  <span className={`tag ${selectedPlace.status === 'visited' ? 'tag-visited' : 'tag-wish'}`}>
                    {selectedPlace.status === 'visited'
                      ? formatVisitedDate(selectedPlace.visited_at) || '다녀온 곳'
                      : '가볼 곳'}
                  </span>
                </div>
                <h3 className="map-detail-title">{selectedPlace.title}</h3>
                {selectedPlace.summary && <p className="map-detail-summary">{selectedPlace.summary}</p>}
              </div>
            </div>

            {selectedPlace.memo && <p className="map-detail-memo">{selectedPlace.memo}</p>}
            <p className="map-detail-coords">
              {selectedPlace.lat !== null && selectedPlace.lng !== null
                ? `위도 ${selectedPlace.lat.toFixed(5)} · 경도 ${selectedPlace.lng.toFixed(5)}`
                : '아직 지도에 배치되지 않은 장소예요'}
            </p>

            <div className="map-detail-actions">
              <button
                type="button"
                className="btn btn-key btn-sm map-go-btn"
                onClick={() => setPickerPlace(selectedPlace)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20.5 3.5 3.8 10.2l6.9 2.9 2.9 6.9 6.9-16.5Z" />
                </svg>
                길찾기
              </button>
              {selectedLinkUrl && (
                <a
                  className={`btn btn-sm map-link-btn link-btn-${selectedLinkInfo.kind}`}
                  href={selectedLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {selectedLinkInfo.label}
                </a>
              )}
            </div>

            <div className="map-detail-sub-actions">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => startPlacing(selectedPlace.id)}
              >
                <PinIcon size={11} /> 위치 다시 찍기
              </button>
              <button type="button" className="btn btn-ghost btn-xs" onClick={() => onEdit(selectedPlace)}>
                <PencilIcon size={13} /> 수정/메모
              </button>
            </div>
          </div>
        )}

        {pickerPlace && <MapPicker target={pickerPlace} onClose={() => setPickerPlace(null)} />}
      </div>
    </section>
  )
}
