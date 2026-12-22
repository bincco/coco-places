export type PlaceStatus = 'wish' | 'visited'

/** 모아보기 보기 방식 — 카드(폴라로이드 카드 그리드) · 리스트(고밀도 목록) · 앨범(정사각 갤러리) */
export type ViewMode = 'card' | 'list' | 'album'

/** 방문 기록 한 건 — `또 다녀왔어요` 또는 처음 도장 찍을 때 자동 기록된다 */
export interface VisitLog {
  id: string
  /** 방문 날짜 (YYYY-MM-DD) */
  date: string
  /** 간단한 방문 메모 */
  memo?: string
  /** 방문 사진 data URL / 이미지 주소 여러 장 (720px WebP 압축) */
  photos?: string[]
}

export interface Place {
  id: string
  title: string
  summary: string
  region: string
  category: string
  status: PlaceStatus
  /** 방문일 ISO 문자열. 가볼 곳이면 null */
  visited_at: string | null
  memo: string
  /** SNS · 홈페이지 링크 (인스타·블로그·홈페이지 등) */
  url: string
  /** 지도 링크 (카카오맵 placeUrl 등). 📍 지역 지도 선택 팝업에서 사용. 구버전 데이터에는 없을 수 있음 */
  map_url?: string
  /** 전화번호 (예: 054-933-7555). 상세 창에서 tel: 로 바로 걸기. 구버전 데이터에는 없을 수 있음 */
  phone?: string
  image_url: string
  lat: number | null
  lng: number | null
  /** -5 ~ 5 도 */
  pin_rotation: number
  created_at: string
  updated_at?: string
  /** 공유방 장소일 때 방 id. 개인 장소는 null (또는 없음) */
  room_id?: string | null
  /** 공유방에서 누가 담았는지 표시용 이름 */
  author_name?: string | null
  /** 원격 공유방 장소를 담은 계정 id — 수정·삭제 권한 판단에 쓴다 */
  user_id?: string | null
  /** `또 갈래` — 다시 가고 싶은 곳 표시 (기본 false) */
  revisit?: boolean
  /** 실용 태그 (예: 아이 동반 · 주차 편함 · 실내/비 오는 날) */
  tags?: string[]
  /** 누적 방문 기록 (최신 기능). 없거나 비어 있으면 visited_at 으로 1회 방문으로 호환한다 */
  visit_logs?: VisitLog[]
}

/** 모임별 공유방 (public.rooms + 내 room_members 정보) */
export interface Room {
  id: string
  name: string
  emoji: string
  invite_code: string
  owner_id: string
  created_at: string
  /** 이 방에서 내 역할 */
  role?: 'owner' | 'member'
  /** 이 방에서 내가 표시되는 이름 (room_members.display_name) */
  my_display_name?: string
}

/** 공유방 멤버 한 명 (public.room_members) */
export interface RoomMember {
  room_id: string
  user_id: string
  role: 'owner' | 'member'
  display_name: string | null
  joined_at: string
}

/** 공유방 모달 탭 */
export type RoomTab = 'create' | 'join' | 'info'

/** 모임원 `여기 갈래?` 투표 한 표 (public.place_votes) */
export type VoteKind = 'want' | 'pass'

export interface PlaceVote {
  /** public.place_votes.id (낙관적 반영 전에는 없을 수 있다) */
  id?: string
  /** public.places.id (text) */
  place_id: string
  room_id: string
  user_id: string
  /** 표에 함께 저장해 둔 모임원 표시 이름 (닉네임) */
  user_name: string
  vote: VoteKind
  updated_at?: string
}

/** 코스 한 곳 멈춤 — 장소 id 와 당시 정보 스냅샷(장소가 나중에 지워져도 코스는 남는다) */
export interface CourseStop {
  place_id: string
  title: string
  region?: string
  lat: number | null
  lng: number | null
  map_url?: string
  /** 간단 메모 / 시간 (예: 오전 10시 · 커피) */
  memo?: string
}

/** 저장한 곳 `나들이 코스` (public.courses · localStorage coco_place_courses_v1) */
export interface Course {
  id: string
  user_id?: string | null
  /** null 이면 내 개인 코스, 값이 있으면 그 공유방 코스 */
  room_id?: string | null
  title: string
  /** 'YYYY-MM-DD' 또는 null */
  course_date: string | null
  stops: CourseStop[]
  created_at: string
  updated_at: string
}

export type Provider = 'gemini' | 'openai'

export interface ApiKeys {
  provider: Provider
  gemini: string
  openai: string
}

export interface ExtractedInfo {
  title?: string | null
  phone?: string | null
  address?: string | null
  region?: string | null
  category?: string | null
  summary?: string | null
  photo_box?: [number, number, number, number] | null
}

export interface LinkMeta {
  title?: string
  description?: string
  image?: string
  /** YouTube 설명란에서 찾은 지도 링크 */
  mapUrl?: string
  /** YouTube 설명란에서 찾은 한국 주소 */
  address?: string
  /** YouTube 설명란에서 찾은 가게 이름 힌트 */
  placeHint?: string
}

export const ROOM_EMOJI_PRESETS = ['🧸', '🐶', '🍷', '☕', '✈️', '🍽️'] as const
export const ROOM_NAME_SUGGESTIONS = [
  { name: '키즈모임', emoji: '🧸' },
  { name: '반려동물 모임', emoji: '🐶' },
  { name: '사교모임', emoji: '🍷' },
] as const

export const REGION_SUGGESTIONS = ['성주', '대구', '경주', '서울', '부산', '제주']
export const CATEGORY_SUGGESTIONS = ['카페', '맛집', '여행지', '숙소', '전시·문화', '쇼핑', '체험', '기타']
