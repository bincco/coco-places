/**
 * 코코플레이스 — 실용 태그 프리셋
 * 장소를 고를 때 바로 쓸 수 있는 짧은 기준(아이 동반 · 주차 편함 등)을
 * PlaceModal 의 「더 적기」 안에서 탭으로 여러 개 고르고, 상세·필터·추천에서 쓴다.
 */
export const PRESET_TAGS = [
  '아이 동반',
  '주차 편함',
  '실내/비 오는 날',
  '유모차 가능',
  '웨이팅',
  '예약 필요',
  '반려동물',
  '야외',
] as const

export type PresetTag = (typeof PRESET_TAGS)[number]

/** 태그 하나의 최대 길이 · 장소당 최대 개수 */
export const MAX_TAG_LENGTH = 24
export const MAX_TAGS_PER_PLACE = 12

/**
 * 저장·원격·백업에서 들어온 값을 안전한 태그 배열로 정리한다.
 * - 배열(JSONB) · 쉼표 구분 문자열 모두 받는다
 * - 공백 제거, 빈 값·너무 긴 값 버림, 중복 제거, 최대 개수 제한
 */
export function normalizeTags(input: unknown): string[] {
  let raw: unknown[] = []
  if (Array.isArray(input)) raw = input
  else if (typeof input === 'string') raw = input.split(/[,#\n]/)
  else return []

  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const tag = item.replace(/\s+/g, ' ').trim()
    if (!tag || tag.length > MAX_TAG_LENGTH) continue
    if (!out.includes(tag)) out.push(tag)
    if (out.length >= MAX_TAGS_PER_PLACE) break
  }
  return out
}

/** 프리셋에 있으면 그대로, 없으면 뒤에 붙여 표시 순서를 정리한다 */
export function orderTags(tags: string[]): string[] {
  const preset = PRESET_TAGS as readonly string[]
  const known = preset.filter((t) => tags.includes(t))
  const custom = tags.filter((t) => !preset.includes(t))
  return [...known, ...custom]
}
