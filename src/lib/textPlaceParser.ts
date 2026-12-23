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
  /정기\s*휴무|휴무일?|휴관일?|무료\s*주차|주차\s*(?:가능|불가|무료|유료)|입장\s*마감|브레이크\s*타임/u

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
  let t = raw.replace(/#[^\s#]+/g, ' ').replace(/\s+/g, ' ').trim()
  t = t.replace(/^[\s\-–—•·*>»:：,.'"“”‘’|]+/u, '')
  t = t.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]+\s*/u, '')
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
  return INFO_LABEL_RE.test(cleaned) || INFO_KEYWORD_RE.test(cleaned)
}

function cleanMemoLine(line: string): string {
  let t = cleanSpaces(line)
  t = t.replace(/^[-–—•·*▪︎▶▷>»]+\s*/u, '')
  t = t.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]+\s*/u, '')
  // '운영시간 : 09:30' → '운영시간: 09:30' (시각 09:30 의 콜론은 공백이 없어 그대로 둔다)
  t = t.replace(/\s*:\s+/g, ': ').replace(/\s+:\s*/g, ': ')
  t = t.replace(/\s+/g, ' ').trim()
  t = t.replace(/^[-–—•·<>.,;:!?~"“”'‘’]+|[-–—•·<>.,;~"“”'‘’]+$/gu, '').trim()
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
  if (addressLineIndex > 0) {
    for (let step = 1; step <= 2 && addressLineIndex - step >= 0; step += 1) {
      const raw = lines[addressLineIndex - step]
      const cleaned = cleanMemoLine(raw)
      const bulletless = stripBullets(raw)
      if (!bulletless || isInfoLine(cleaned)) continue
      if (ADDRESS_LABEL_RE.test(bulletless) || KOREAN_ADDRESS_RE.test(bulletless)) continue
      if (/^#/.test(bulletless)) continue
      if (/[!?~]$/.test(cleaned) || cleaned.length > 40) continue
      const t = cleanTitleCandidate(bulletless, address)
      if (isUsableTitle(t)) candidates.push({ text: t, score: 60 })
      break
    }
  }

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

    let practical = false
    const label = cleaned.match(INFO_LABEL_RE)
    if (label) {
      const hasColon = cleaned.includes(':')
      // '입장료 부담 없고…' 같은 서술 문장은 구체적인 숫자·무료/가능 표시가 있을 때만 넣는다
      const concrete = /\d|무료|유료|가능|불가|원/.test(cleaned)
      if (!hasColon && !concrete) practical = false
      else if (cleaned.length > 80) practical = false
      else practical = true
    } else if (INFO_KEYWORD_RE.test(cleaned) && cleaned.length <= 60) {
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
