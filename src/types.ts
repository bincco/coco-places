export type PlaceStatus = 'wish' | 'visited'

/** 모아보기 보기 방식 — 카드(폴라로이드 카드 그리드) · 리스트(고밀도 목록) · 앨범(정사각 갤러리) */
export type ViewMode = 'card' | 'list' | 'album'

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
  image_url: string
  lat: number | null
  lng: number | null
  /** -5 ~ 5 도 */
  pin_rotation: number
  created_at: string
  updated_at?: string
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
}

export const REGION_SUGGESTIONS = ['성주', '대구', '경주', '서울', '부산', '제주']
export const CATEGORY_SUGGESTIONS = ['카페', '맛집', '여행지', '숙소', '전시·문화', '쇼핑', '체험', '기타']
