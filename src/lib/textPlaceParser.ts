/**
 * 코코플레이스 — 인스타·블로그·캡처 글(자유 텍스트)에서 장소 정보를 뽑는 무료 규칙 파서
 *
 * AI API 키 없이도 동작하도록, 사람이 쓴 캡션/블로그 본문(또는 무료 OCR 로 읽은 글자)에서
 * 장소명 · 주소 · 운영시간/휴무/주차 같은 실용 메모 · 전화번호 · 카테고리 힌트를 찾아냅니다.
 * 찾은 장소명·주소는 그대로 `/api/kakao-place` 검색어로 써서 정확한 좌표·도로명 주소·
 * 전화번호·카테고리·사진 후보를 채우는 데 이어집니다.
 */

import { inferRegionFromAddress } from './kakao'
import { suggestCategoryFromText } from './category'

export interface ParsedPlaceText {
  /** 장소 캡션·글처럼 보이는지(여러 줄, 주소, 마커 이모지, 운영시간 라벨 등) */
  isPlaceText: boolean
  title: string | null
  address: string | null
  /** 운영시간·휴무·주차·입장료 등 실용 정보 줄을 정리한 메모 */
  memo: string
  phone: string | null
  category: string | null
  /** 주소에서 추론한 짧은 지역명 (예: 상주) */
  region: string | null
  /** 하나라도 뽑았는지 */
  hasInfo: boolean
}

const PROVINCE_RE =
  '(?:서울(?:특별시)?|부산(?:광역시)?|대구(?:광역시)?|인천(?:광역시)?|광주(?:광역시)?|대전(?:광역시)?|울산(?:광역시)?|세종(?:특별자치시)?|경기도?|강원(?:특별자치도|도)?|충청북도|충북|충청남도|충남|전라북도|전북|전라남도|전남|경상북도|경북|경상남도|경남|제주(?:특별자치도|도)?)'
const ADMIN_TOKEN_RE =
  '[가-힣A-Za-z0-9]+(?:특별시|광역시|특별자치시|특별자치도|도|시|군|구|읍|면|동|리|가)'
const ROAD_RE = '[가-힣A-Za-z0-9]+(?:로|길)\\s*\\d+(?:-\\d+)?'
const JIBUN_RE = '[가-힣A-Za-z0-9]+(?:동|읍|면|리|가)\\s*\\d+(?:-\\d+)?(?:\\s*번지)?'

/** 한국 도로명·지번 주소 (예: '경북 상주시 화북면 우복동길 63-23', '성주읍 성산리 123-4') */
const KOREAN_ADDRESS_RE = new RegExp(
  `(?:${PROVINCE_RE}\\s+)?(?:${ADMIN_TOKEN_RE}\\s+)*(?:${ROAD_RE}|${JIBUN_RE})`,
)

/** 주소 라벨 줄 — '주소 : …', '위치: …', '오시는 길 …' */
const ADDRESS_LABEL_RE =
  /^(?:주소|소재지|위치|오시는\s*길|오시는길|길찾기|찾아오시는\s*길|address)\s*[:：]?\s*(.+)$/i

/** 장소명 라벨 줄 — '상호: …', '장소명: …', '가게: …' */
const TITLE_LABEL_RE = /^(?:상호명?|가게명?|장소명?|업체명?|이름|title|place)\s*[:：]\s*(.+)$/i

/** 장소명 앞에 붙는 마커 이모지 — 🏷️ … 처럼 한 줄을 장소명으로 표시 */
const TITLE_MARKER_RE = /(?:🏷️?|🏷|📍|🏠|📌|🔖|🏪|📎)/u

/** 실용 정보 라벨 (줄 시작) — 운영시간·휴무·주차·입장료 등 */
const INFO_LABEL_RE =
  /^(?:운영\s*시간|영업\s*시간|이용\s*시간|관람\s*시간|입장\s*시간|휴무(?:일|일정)?|정기\s*휴무|쉬는\s*날|휴관(?:일)?|브레이크\s*타임|주차(?:장)?|입장료|입장\s*료|이용\s*요금|이용료|요금|가격|전화(?:번호)?|문의(?:처)?|예약(?:방법|문의)?|입장\s*마감|마감\s*시간|소요\s*시간)/u

/** 라벨 없이도 실용 정보로 보이는 줄 */
const INFO_KEYWORD_RE =
  /정기\s*휴무|휴무일?|휴관일?|무료\s*주차|주차\s*(?:가능|불가|무료|유료)|포장\s*(?:가능|불가)|입장\s*마감|브레이크\s*타임/u

/** 네이버·카카오 플레이스 화면의 버튼·링크 글자 — 한 줄 전체가 버튼 조합일 때만 노이즈로 본다 */
const UI_NOISE_TOKENS = new Set([
  '전화', '전화걸기', '전화하기', '전화번호', '전화번호보기', '보기',
  '길찾기', '공유', '공유하기', '배달', '배달주문', '저장', '저장하기',
  '예약', '예약하기', '지도', '내비게이션', '거리뷰', '로드뷰',
  '방문자', '알림받기', '알림', '쿠폰', '블로그', '리뷰', '사진', '영상',
  '메뉴', '홈', '검색', '주변', '더보기', '목록', '뒤로', '닫기', '신고',
  '수정', '삭제', '찜', '좋아요', '팔로우', '톡톡', '채팅', '문의하기', '입점문의',
])

/** 플레이스 메타 줄(업종·별점·리뷰)에 자주 나오는 업종 단서 */
const PLACE_CATEGORY_HINT_RE =
  /전문|맛집|카페|음식점|베이커리|제과|빵집|디저트|분식|식당|고깃집|호프|주점|미용실|네일|피부과|치과|병원|약국|학원|스터디카페|마트|편의점|은행|꽃집|세탁|부동산|헬스|필라테스|요가|주유소|숙박|호텔|펜션|모텔|글램핑/

/** '영업 중 · 20:10에 라스트오더', '곧 영업 종료', '휴무일 · 01/03' 같은 영업 상태 줄 */
const BUSINESS_INFO_RE =
  /영업\s*(?:중|종료|준비\s*중|시작|마감|전)|곧\s*영업|라스트\s*오더|라스트오더|브레이크\s*타임|정기\s*휴무|임시\s*휴무|휴무일|오늘\s*휴무/u

/** 편의시설 요약 줄 — '남/녀 화장실 구분, 단체 이용 가능, 주차, 포장, 무선 인터넷…' */
const AMENITY_RE =
  /화장실|주차|포장|무선\s*인터넷|와이파이|단체\s*이용|반려동물|유아\s*의자|수유실|예약\s*가능|대관|케이터링|노키즈|금연|콘센트|충전\s*(?:가능|코드)|테이크아웃|픽업/u
const AMENITY_STRONG_RE =
  /화장실|무선\s*인터넷|와이파이|단체\s*이용|반려동물|유아\s*의자|수유실|대관|케이터링|노키즈|콘센트|테이크아웃|픽업/u

const PHONE_RE = /(?:0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4})/

const MAX_MEMO_LINES = 6
const MAX_MEMO_CHARS = 320

function normalizeText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/：/g, ':')
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
}

function stripBullets(line: string): string {
  return line
    .replace(/^[\s\-–—•·*>»▪︎▶▷]+/u, '')
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u20E3]+\s*/u, '')
    .trim()
}

function cleanSpaces(text: string): string {
  return text.replace(/[ \t]+/g, ' ').trim()
}

/** 주소에서 짧은 지역명(예: '상주')을 만든다 — OCR 로 장소명 앞에 끼어든 잡음을 걸러낼 때 쓴다 */
function shortRegionOf(address: string | null): string {
  if (!address) return ''
  const region = inferRegionFromAddress(address)
  const tokens = region.split(/\s+/).filter(Boolean)
  return tokens[tokens.length - 1] ?? ''
}

/** 장소명 후보에서 #해시태그·글머리 기호·이모지·문장부호를 다듬는다 */
export function cleanTitleCandidate(raw: string, address: string | null = null): string {
  let t = stripTrailingIconNoise(raw.replace(/#[^\s#]+/g, ' ').replace(/\s+/g, ' ').trim())
  t = t.replace(/^[\s\-–—•·*>»:：,.'"“”‘’|&%@+^~=\\[\]{}_]+/u, '')
  t = t.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]+\s*/u, '')
  t = stripTrailingIconNoise(t)
  t = t.replace(/[\s\-–—•·<>.,;:!?~"“”'‘’|_]+$/u, '')
  t = t.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]+$/u, '').trim()

  // OCR 로 마커 이모지(🏷️)가 한 글자 잡음으로 읽힌 경우: '해상주 거꾸로…' → '상주 거꾸로…'
  const region = shortRegionOf(address)
  if (region && region.length >= 2) {
    const idx = t.indexOf(region)
    if (idx > 0 && idx <= 2) {
      const prefix = t.slice(0, idx)
      if (!/\s/.test(prefix) && prefix.length === 1) t = t.slice(idx).trim()
    }
    const tokens = t.split(/\s+/).filter(Boolean)
    if (tokens.length >= 2 && tokens[0].length === 1 && tokens[1] === region) {
      t = tokens.slice(1).join(' ')
    }
  }
  return t
}

function isUsableTitle(t: string): boolean {
  if (t.length < 2 || t.length > 48) return false
  if (/^[\d\s\-–—.,:;!?~()]+$/.test(t)) return false
  if (/^#/.test(t)) return false
  if (!/[가-힣A-Za-z]/.test(t)) return false
  return true
}

function isInfoLine(cleaned: string): boolean {
  return (
    INFO_LABEL_RE.test(cleaned) ||
    INFO_KEYWORD_RE.test(cleaned) ||
    (BUSINESS_INFO_RE.test(cleaned) && cleaned.length <= 60) ||
    isAmenitySummary(cleaned)
  )
}

/**
 * 줄 끝에 붙은 아이콘·화살표·괄호 OCR 잡음을 떼어낸다.
 * 예: '인프루트 ~' → '인프루트', '휴무일 ㆍ01/03 <)' → '휴무일 ㆍ01/03', '전화번호 보기 1)' → '전화번호 보기'
 */
function stripTrailingIconNoise(input: string): string {
  let t = input.replace(/[ \t]+$/u, '')
  for (let pass = 0; pass < 4; pass += 1) {
    const before = t
    t = t.replace(/\s*[☆★⭐]+$/u, '')
    t = t.replace(/\s+[vV∨›»~&|\\]+$/u, '')
    t = t.replace(/([가-힣])[vV∨›»]+$/u, '$1')
    // 괄호 안에 한글·영문이 없는 '<)', '(.)', '(1)' 같은 아이콘 잡음만 제거한다
    t = t.replace(/[(<[〔【]\s*[.)\d]{0,3}\s*[)\]>〕】]?$/u, (m) => (/[가-힣A-Za-z]/.test(m) ? m : ''))
    t = t.replace(/\s+\d{1,2}[)\]}]$/u, '')
    t = t.replace(/[\s~&|\\]+$/u, '')
    if (t === before) break
  }
  return t.trim()
}

function isUiNoiseToken(token: string): boolean {
  if (UI_NOISE_TOKENS.has(token)) return true
  for (const word of UI_NOISE_TOKENS) {
    if (word.length >= 2 && token.length > word.length && token.length <= word.length + 1 && token.endsWith(word)) {
      return true
    }
  }
  return false
}

/**
 * 플레이스 화면의 버튼·링크 줄인지 판별한다.
 * '전화', '길찾기 · 공유 · 배달', '지도 · 내비게이션 · 거리뷰', '전화번호 보기' 처럼
 * 한 줄 전체가 버튼 글자 조합일 때만 노이즈로 본다. (전화번호가 든 정보 줄은 제외)
 */
function isUiNoiseLine(raw: string): boolean {
  const cleaned = stripTrailingIconNoise(cleanSpaces(raw))
  if (!cleaned) return false
  if (PHONE_RE.test(cleaned)) return false
  if ((cleaned.match(/\d/g) ?? []).length >= 5) return false

  const normalized = cleaned
    .replace(/[^가-힣A-Za-z0-9\s·ㆍ•,/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return false
  if (UI_NOISE_TOKENS.has(normalized.replace(/\s+/g, ''))) return true
  const tokens = normalized
    .split(/[\s·ㆍ•,/|]+/)
    .map((t) => t.replace(/[^가-힣A-Za-z0-9]/g, ''))
    .filter((t) => t.length >= 2 && !/^\d+$/.test(t))
  if (tokens.length === 0) return false
  return tokens.every(isUiNoiseToken)
}

/** 플레이스 상단 메타 줄 — '케이크전문 · ★4.57 · 리뷰 187', '리뷰 187', '카페 · 4.5' */
function isPlaceMetaLine(raw: string): boolean {
  const cleaned = cleanSpaces(stripTrailingIconNoise(raw))
  if (!cleaned || cleaned.length > 48) return false
  if (/(?:리뷰|별점|평점)\s*[\d,]+/.test(cleaned)) return true
  if (/[★☆⭐]/.test(cleaned)) return true
  const hasSep = /[·ㆍ•|]/.test(cleaned)
  if (hasSep && /\d(?:\.\d+)?/.test(cleaned) && PLACE_CATEGORY_HINT_RE.test(cleaned)) return true
  return false
}

/** 편의시설 요약 줄인지 판별한다 (화장실·주차·포장·무선 인터넷 등이 두 가지 이상 나열) */
function isAmenitySummary(cleaned: string): boolean {
  if (!cleaned || cleaned.length > 100) return false
  const count = cleaned.match(new RegExp(AMENITY_RE.source, 'gu'))?.length ?? 0
  if (count >= 2) return true
  return count >= 1 && AMENITY_STRONG_RE.test(cleaned)
}

/**
 * 라벨·마커 없이 한 줄만 있는 장소명 후보 (플레이스 화면 맨 위 제목 등).
 * 버튼 줄·메타 줄·영업 정보 줄·주소·해시태그·너무 긴 줄은 후보에서 뺀다.
 */
function plainTitleCandidate(raw: string, address: string | null, maxLen = 24): string | null {
  const bulletless = stripBullets(raw)
  if (!bulletless) return null
  if (ADDRESS_LABEL_RE.test(bulletless) || KOREAN_ADDRESS_RE.test(bulletless)) return null
  if (isUiNoiseLine(raw) || isPlaceMetaLine(raw)) return null
  if (/^#/.test(bulletless)) return null
  const cleaned = cleanMemoLine(raw)
  if (!cleaned || cleaned.length > maxLen) return null
  if (isInfoLine(cleaned)) return null
  if (cleaned.split(/\s+/).length > 5) return null
  const t = cleanTitleCandidate(bulletless, address)
  if (!t || !isUsableTitle(t) || t.length > maxLen) return null
  const letters = (t.match(/[가-힣A-Za-z]/g) ?? []).length
  if (letters < 2) return null
  if (letters / t.replace(/\s/g, '').length < 0.5) return null
  return t
}

function isBuildingOrFloorToken(token: string): boolean {
  if (/\S*(?:빌딩|타워|상가|플라자|센터|아파트|오피스텔|몰)$/.test(token)) return true
  if (/^(?:지하\s*)?\d+\s*층$/.test(token)) return true
  if (/^[A-Za-z]?\d{2,4}\s*호$/.test(token)) return true
  if (/^\d+-\d+$/.test(token)) return true
  return false
}

/**
 * 주소 줄 끝에 남은 건물·층 표기 뒤의 가게명 — 예: '… 평장길 42 MS빌딩 1층 인프루트' → '인프루트'.
 * OCR 로 맨 위 제목이 깨졌을 때의 보조 후보.
 */
function titleFromAddressTail(rawLine: string, address: string | null): string | null {
  if (!address) return null
  const m = rawLine.match(KOREAN_ADDRESS_RE)
  if (!m || m.index === undefined) return null
  const tail = stripTrailingIconNoise(rawLine.slice(m.index + m[0].length)).trim()
  if (!tail) return null
  const tokens = tail.split(/\s+/).filter(Boolean)
  let lastTitleIndex = -1
  for (let i = 0; i < tokens.length; i += 1) {
    if (!isBuildingOrFloorToken(tokens[i])) lastTitleIndex = i
  }
  if (lastTitleIndex < 0) return null
  const rest = tokens.slice(0, lastTitleIndex + 1).filter((tok) => !isBuildingOrFloorToken(tok))
  const t = cleanTitleCandidate(rest.join(' '), address)
  if (!t || !isUsableTitle(t) || t.length > 24) return null
  if (isUiNoiseLine(t) || isPlaceMetaLine(t)) return null
  return t
}

function cleanMemoLine(line: string): string {
  let t = cleanSpaces(line)
  t = t.replace(/^[-–—•·*▪︎▶▷>»]+\s*/u, '')
  t = t.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]+\s*/u, '')
  t = stripTrailingIconNoise(t)
  // '운영시간 : 09:30' → '운영시간: 09:30' (시각 09:30 의 콜론은 공백이 없어 그대로 둔다)
  t = t.replace(/\s*:\s+/g, ': ').replace(/\s+:\s*/g, ': ')
  // OCR 이 'ㆍ' 나 '•' 로 읽은 가운뎃점을 ' · ' 로 통일
  t = t.replace(/\s*[ㆍ•∙⋅]\s*/g, ' · ')
  t = t.replace(/\s+/g, ' ').trim()
  t = t.replace(/^[-–—•·<>.,;:!?~"“”'‘’]+|[-–—•·<>.,;:~"“”'‘’]+$/gu, '').trim()
  return t
}

function extractAddress(lines: string[]): { address: string | null; lineIndex: number } {
  // 1) 주소 라벨 줄 우선
  for (let i = 0; i < lines.length; i += 1) {
    const cleaned = stripBullets(lines[i])
    const label = cleaned.match(ADDRESS_LABEL_RE)
    if (!label) continue
    const value = cleanSpaces(label[1])
    const found = value.match(KOREAN_ADDRESS_RE)
    if (found && found[0].trim().length >= 6) return { address: cleanSpaces(found[0]), lineIndex: i }
    // 라벨은 있는데 정규식에 안 걸리면(예: 건물명 위주) 값이 짧은 주소처럼 보일 때만 사용
    if (value.length >= 4 && value.length <= 80 && /[가-힣]/.test(value)) {
      return { address: value.replace(/[\s,.;]+$/u, ''), lineIndex: i }
    }
  }
  // 2) 라벨 없이 본문 어디든 한국 주소가 있으면 첫 번째
  for (let i = 0; i < lines.length; i += 1) {
    const found = lines[i].match(KOREAN_ADDRESS_RE)
    if (found && found[0].trim().length >= 6) return { address: cleanSpaces(found[0]), lineIndex: i }
  }
  return { address: null, lineIndex: -1 }
}

function extractTitle(lines: string[], address: string | null, addressLineIndex: number): string | null {
  const candidates: { text: string; score: number }[] = []
  const tailTitle = addressLineIndex >= 0 ? titleFromAddressTail(lines[addressLineIndex], address) : null

  // 0) 플레이스 화면 상단 헤더 — 짧은 줄 바로 아래(1~2줄 안)에 업종·별점·리뷰 메타 줄이 오면 그 위 줄을 장소명으로 본다
  const headerLimit = Math.min(lines.length, 8)
  for (let i = 1; i < headerLimit; i += 1) {
    if (!isPlaceMetaLine(lines[i])) continue
    for (let step = 1; step <= 2; step += 1) {
      const idx = i - step
      if (idx < 0) break
      const t = plainTitleCandidate(lines[idx], address)
      if (!t) continue
      // 상단 제목이 한두 글자 잡음으로만 읽혔고 주소 줄 끝에 더 그럴듯한 가게명이 있으면 그쪽을 믿는다
      if (tailTitle && t !== tailTitle && t.length <= 2 && tailTitle.length > t.length && !tailTitle.includes(t)) continue
      candidates.push({ text: t, score: 85 - (step - 1) * 12 })
    }
  }

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i]
    if (!raw.trim()) continue
    if (i === addressLineIndex) continue
    const bulletless = stripBullets(raw)
    if (!bulletless) continue

    // 1) 라벨 줄: '상호: …' '장소명: …'
    const label = bulletless.match(TITLE_LABEL_RE)
    if (label) {
      const t = cleanTitleCandidate(label[1], address)
      if (isUsableTitle(t)) candidates.push({ text: t, score: 100 })
      continue
    }

    // 2) 마커 이모지 줄: '🏷️상주 거꾸로옛이야기나라숲' '📍 …'
    const marker = raw.match(TITLE_MARKER_RE)
    if (marker && marker.index !== undefined) {
      const rest = raw.slice(marker.index + marker[0].length)
      const t = cleanTitleCandidate(rest, address)
      if (isUsableTitle(t)) candidates.push({ text: t, score: 90 })
      continue
    }

    // 3) 대괄호만 있는 줄: '[거꾸로 옛이야기나라숲]'
    const bracket = bulletless.match(/^[\[<〈「『](.+?)[\]>〉」』]$/u)
    if (bracket) {
      const t = cleanTitleCandidate(bracket[1], address)
      if (isUsableTitle(t)) candidates.push({ text: t, score: 70 })
    }
  }

  // 4) 주소 바로 앞 줄 — '주소' 라벨이나 주소가 있는 줄의 위쪽 1~2줄 중 제목처럼 생긴 줄
  //    (버튼 줄·메타 줄·영업 정보 줄·해시태그는 건너뛴다)
  if (addressLineIndex > 0) {
    for (let step = 1; step <= 2 && addressLineIndex - step >= 0; step += 1) {
      const raw = lines[addressLineIndex - step]
      const cleaned = cleanMemoLine(raw)
      const bulletless = stripBullets(raw)
      if (!bulletless || isInfoLine(cleaned)) continue
      if (isUiNoiseLine(raw) || isPlaceMetaLine(raw)) continue
      if (ADDRESS_LABEL_RE.test(bulletless) || KOREAN_ADDRESS_RE.test(bulletless)) continue
      if (/^#/.test(bulletless)) continue
      if (/[!?~]$/.test(cleaned) || cleaned.length > 40) continue
      const t = cleanTitleCandidate(bulletless, address)
      if (isUsableTitle(t)) candidates.push({ text: t, score: 60 })
      break
    }
  }

  // 5) 주소 줄 끝 가게명 보조 후보 — 상단 제목이 OCR 로 깨졌을 때 (예: '… 42 MS빌딩 1층 인프루트')
  if (tailTitle) candidates.push({ text: tailTitle, score: 50 })

  if (candidates.length === 0) return null
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0].text
}

function extractMemo(lines: string[], addressLineIndex: number, title: string | null): string {
  const out: string[] = []
  const seen = new Set<string>()
  for (let i = 0; i < lines.length; i += 1) {
    if (i === addressLineIndex) continue
    const raw = lines[i]
    if (!raw.trim()) continue
    const cleaned = cleanMemoLine(raw)
    if (!cleaned) continue
    if (title && cleanTitleCandidate(raw) === title) continue
    if (ADDRESS_LABEL_RE.test(cleaned) || KOREAN_ADDRESS_RE.test(cleaned)) continue
    if (isUiNoiseLine(raw)) continue

    let practical = false
    const label = cleaned.match(INFO_LABEL_RE)
    if (label) {
      const hasColon = cleaned.includes(':')
      // '입장료 부담 없고…' 같은 서술 문장은 구체적인 숫자·무료/가능 표시가 있을 때만 넣는다
      const concrete = /\d|무료|유료|가능|불가|원/.test(cleaned)
      if (cleaned.length > 80) practical = false
      else if (hasColon || concrete) practical = true
      // 날짜 없이 '휴무일' 처럼만 읽힌 줄도 키워드가 맞으면 남긴다
      else practical = INFO_KEYWORD_RE.test(cleaned) || (BUSINESS_INFO_RE.test(cleaned) && cleaned.length <= 60)
    } else if (INFO_KEYWORD_RE.test(cleaned) && cleaned.length <= 60) {
      practical = true
    } else if (BUSINESS_INFO_RE.test(cleaned) && cleaned.length <= 60) {
      // '영업 중 · 20:10에 라스트오더', '곧 영업 종료', '휴무일 · 01/03'
      practical = true
    } else if (isAmenitySummary(cleaned)) {
      // '남/녀 화장실 구분, 단체 이용 가능, 주차, 포장, 무선 인터넷'
      practical = true
    }
    if (!practical) continue
    if (seen.has(cleaned)) continue
    seen.add(cleaned)
    out.push(cleaned)
    if (out.length >= MAX_MEMO_LINES) break
  }
  // 전체 길이 제한
  const result: string[] = []
  let total = 0
  for (const line of out) {
    if (total + line.length > MAX_MEMO_CHARS) break
    result.push(line)
    total += line.length + 1
  }
  return result.join('\n')
}

function extractPhone(text: string): string | null {
  const m = text.match(PHONE_RE)
  if (!m) return null
  const digits = m[0].replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 11) return null
  // 0XX-XXX(X)-XXXX 형태로 정리
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`
  if (digits.length === 11) return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`
  return m[0]
}

/**
 * 자유 텍스트(인스타·블로그 본문, OCR 결과)에서 장소 정보를 추출합니다.
 * 규칙 기반이라 네트워크·API 키 없이 즉시 동작합니다.
 */
export function parsePlaceText(rawInput: string): ParsedPlaceText {
  const text = normalizeText(rawInput ?? '')
  const lines = text.split('\n')
  const { address, lineIndex: addressLineIndex } = extractAddress(lines)
  const title = extractTitle(lines, address, addressLineIndex)
  const memo = extractMemo(lines, addressLineIndex, title)
  const phone = extractPhone(text)

  const hasMarker = lines.some((line) => TITLE_MARKER_RE.test(line) || TITLE_LABEL_RE.test(stripBullets(line)))
  const hasInfoLabel = lines.some((line) => INFO_LABEL_RE.test(cleanMemoLine(line)))
  const trimmed = text.trim()
  const isPlaceText =
    Boolean(address) ||
    hasMarker ||
    hasInfoLabel ||
    (trimmed.includes('\n') && trimmed.length >= 30) ||
    (trimmed.length >= 80 && /주소|위치|운영|영업|휴무|주차|입장/.test(trimmed))

  const region = address ? inferRegionFromAddress(address) || null : null
  const category = suggestCategoryFromText([title, memo], [text]) || null
  const hasInfo = Boolean(title || address || memo || phone)

  return {
    isPlaceText,
    title: title ?? null,
    address: address ?? null,
    memo,
    phone,
    category,
    region,
    hasInfo,
  }
}

/** 파서 결과를 한 줄 안내 문구로 요약합니다 (예: '장소명·주소·메모') */
export function describeParsedPlace(parsed: ParsedPlaceText): string {
  const parts: string[] = []
  if (parsed.title) parts.push('장소명')
  if (parsed.address) parts.push('주소')
  if (parsed.memo) parts.push('메모')
  if (parsed.category) parts.push('카테고리')
  if (parsed.phone) parts.push('전화번호')
  return parts.join('·')
}
