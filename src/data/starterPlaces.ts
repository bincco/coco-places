import type { Place } from '../types'

/**
 * 첫 실행 시 보여 주는 샘플 장소 6곳.
 * `가볼 곳(wish)` 3곳을 먼저, `다녀온 곳(visited)` 3곳을 뒤에 둬서 첫 화면이 항상 가볼 곳 위 / 다녀온 곳 아래 순서로 보입니다.
 * starter-1, 2, 3, 6 은 lat/lng 와 pin_rotation 이 있어 /map 탭을 열자마자
 * 폴라로이드 핀이 지도 위에 꽂혀 보입니다. (4, 5 는 '위치 미지정 장소')
 */
export const STARTER_PLACES: Place[] = [
  {
    id: 'starter-3',
    title: '소금빵이 맛있는 골목 베이커리',
    summary:
      '겉바속촉 버터 소금빵과 바닐라빈 라떼가 유명한 작은 빵집. 11시·14시 빵 나오는 시간 참고.',
    region: '대구',
    category: '맛집',
    image_url: '/covers/bakery.svg',
    status: 'wish',
    visited_at: null,
    lat: 35.8691,
    lng: 128.5955,
    pin_rotation: -1.5,
    map_url: 'https://map.naver.com/p/search/%EB%8C%80%EA%B5%AC%20%EC%86%8C%EA%B8%88%EB%B9%B5%EC%9D%B4%20%EB%A7%9B%EC%9E%88%EB%8A%94%20%EA%B3%A8%EB%AA%A9%20%EB%B2%A0%EC%9D%B4%EC%BB%A4%EB%A6%AC',
    url: 'https://www.youtube.com/@saltbread_alley',
    memo: '소금빵 1인 4개 제한. 포장해서 집에서 먹기.',
    created_at: '2026-12-10T09:15:00+09:00',
  },
  {
    id: 'starter-4',
    title: '조용한 동네 그림책 독립서점',
    summary:
      '아기 그림책부터 어른 에세이까지 큐레이션이 섬세한 서점. 주말에는 작은 전시도 열려요.',
    region: '대구',
    category: '전시·문화',
    image_url: '/covers/bookshop.svg',
    status: 'wish',
    visited_at: null,
    lat: null,
    lng: null,
    pin_rotation: 3.5,
    map_url: 'https://map.naver.com/p/search/%EB%8C%80%EA%B5%AC%20%EC%A1%B0%EC%9A%A9%ED%95%9C%20%EB%8F%99%EB%84%A4%20%EA%B7%B8%EB%A6%BC%EC%B1%85%20%EB%8F%85%EB%A6%BD%EC%84%9C%EC%A0%90',
    url: 'https://smartstore.naver.com/picturebook_store',
    memo: '서윤이 선물할 그림책 고르기.',
    created_at: '2026-12-12T16:40:00+09:00',
  },
  {
    id: 'starter-5',
    title: '가족끼리 가기 좋은 파스타 다이닝',
    summary:
      '아기의자와 넉넉한 테이블 간격이 장점인 양식당. 트러플 크림 파스타와 스테이크 리조또가 인기.',
    region: '성주',
    category: '맛집',
    image_url: '/covers/dining.svg',
    status: 'wish',
    visited_at: null,
    lat: null,
    lng: null,
    pin_rotation: -4.0,
    map_url: 'https://map.naver.com/p/search/%EC%84%B1%EC%A3%BC%20%EA%B0%80%EC%A1%B1%EB%81%BC%EB%A6%AC%20%EA%B0%80%EA%B8%B0%20%EC%A2%8B%EC%9D%80%20%ED%8C%8C%EC%8A%A4%ED%83%80%20%EB%8B%A4%EC%9D%B4%EB%8B%9D',
    url: '',
    memo: '저녁 방문 시 미리 예약 필수.',
    created_at: '2026-12-14T19:00:00+09:00',
  },
  {
    id: 'starter-1',
    title: '성밖숲 한옥 로스터리',
    summary:
      '오래된 왕버들 숲이 보이는 고즈넉한 한옥 카페. 주말 오후 햇살이 좋고 디저트가 깔끔해요.',
    region: '성주',
    category: '카페',
    image_url: '/covers/hanok-cafe.svg',
    status: 'visited',
    visited_at: '2026-12-06T14:30:00+09:00',
    lat: 35.9189,
    lng: 128.2827,
    pin_rotation: -3.5,
    map_url: 'https://map.naver.com/p/search/%EC%84%B1%EC%A3%BC%20%EC%84%B1%EB%B0%96%EC%88%B2%20%ED%95%9C%EC%98%A5%20%EB%A1%9C%EC%8A%A4%ED%84%B0%EB%A6%AC',
    url: 'https://www.instagram.com/seongbak_roastery',
    memo: '아이스 아메리카노랑 흑임자 크림라떼 추천. 서윤이랑 유모차 끌고 가기 편함.',
    created_at: '2026-12-05T10:00:00+09:00',
  },
  {
    id: 'starter-2',
    title: '수성못 산책길 & 전망 데크',
    summary:
      '아이와 유모차 끌고 가볍게 한 바퀴 돌기 좋은 호수 산책 코스. 해 질 녘 야경이 예뻐요.',
    region: '대구',
    category: '여행지',
    image_url: '/covers/lake-park.svg',
    status: 'visited',
    visited_at: '2026-12-11T17:10:00+09:00',
    lat: 35.8286,
    lng: 128.6177,
    pin_rotation: 2.5,
    map_url:
      'https://map.kakao.com/link/map/%EC%88%98%EC%84%B1%EB%AA%BB%20%EC%82%B0%EC%B1%85%EA%B8%B8%20%26%20%EC%A0%84%EB%A7%9D%20%EB%8D%B0%ED%81%AC,35.8286,128.6177',
    url: 'https://blog.naver.com/suseong_lake_walk',
    memo: '주말엔 주차장 혼잡하니 오전이나 늦은 오후 방문.',
    created_at: '2026-12-08T11:20:00+09:00',
  },
  {
    id: 'starter-6',
    title: '마당이 넓은 독채 감성 스테이',
    summary:
      '마당에서 아이가 뛰어놀 수 있고 조용히 쉬기 좋은 독채 숙소. 바비큐와 조식 바구니 제공.',
    region: '경주',
    category: '숙소',
    image_url: '/covers/stay.svg',
    status: 'visited',
    visited_at: '2026-11-22T15:00:00+09:00',
    lat: 35.8347,
    lng: 129.219,
    pin_rotation: 4.0,
    map_url: 'https://map.naver.com/p/search/%EA%B2%BD%EC%A3%BC%20%EB%A7%88%EB%8B%B9%EC%9D%B4%20%EB%84%93%EC%9D%80%20%EB%8F%85%EC%B1%84%20%EA%B0%90%EC%84%B1%20%EC%8A%A4%ED%85%8C%EC%9D%B4',
    url: 'https://www.instagram.com/gyeongju_stay_house',
    memo: '봄 나들이 때 한 번 더 가기!',
    created_at: '2026-12-16T21:10:00+09:00',
  },
]

export function cloneStarterPlaces(): Place[] {
  return STARTER_PLACES.map((p) => ({ ...p }))
}
