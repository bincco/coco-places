import type { Place } from '../types'
import { ensureVisitLogs, visitCount } from './visits'
import { haversineMeters } from './geo'
import { isPhotoRef } from './photoStore'

/**
 * 코코플레이스 — 📸 VISIT 도장 `발자국 포스터` (1080×1350 PNG)
 *
 * · 다녀온 곳(VISIT) 기록으로 크림·코랄 감성 폴라로이드 요약 포스터를 HTML5 canvas 로 그린다.
 * · 제목/연도 · 총 방문 장소 수 · 총 방문 횟수 · 커버 거리(km) · 베스트 사진 최대 4컷 콜라주 · 방문 장소명 · coco-places 워터마크.
 * · 외부 이미지가 CORS 로 막히거나 실패하면(픽셀을 못 읽음) 조용히 폴백 카드 그래픽으로 그려서
 *   canvas 가 오염(tainted)되지 않아 PNG 저장·공유가 항상 동작한다.
 */

export const POSTER_WIDTH = 1080
export const POSTER_HEIGHT = 1350
export const POSTER_MAX_PHOTOS = 4

const COLORS = {
  bg: '#FAF6F0',
  ink: '#2D241E',
  quiet: '#7B6E64',
  faint: '#A79A8E',
  coral: '#D94E28',
  coralSoft: '#FBECE6',
  coralMist: '#F6DFD3',
  soft2: '#F4E7DA',
  line: '#E9DFD3',
  white: '#FFFFFF',
  cream: '#FFFDF9',
}

const FONT_STACK =
  '"Apple SD Gothic Neo", "Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", "Pretendard", system-ui, sans-serif'

function font(weight: number, size: number): string {
  return `${weight} ${size}px ${FONT_STACK}`
}

export interface FootprintPhotoSlot {
  /** data URL 또는 http(s) 주소. 빈 값이면 폴백 카드 그래픽으로 그린다 */
  src: string
  title: string
  category: string
}

export interface FootprintStats {
  year: number
  /** 방문 완료 장소 수 */
  totalPlaces: number
  /** 누적 방문 횟수 합계 */
  totalVisits: number
  /** 방문지를 방문 순서대로 이은 직선 이동 거리(m) */
  coverMeters: number
  /** 방문 장소 이름 (자주 간 곳 우선) */
  names: string[]
  /** 콜라주 슬롯 최대 4컷 */
  photos: FootprintPhotoSlot[]
}

function latestVisitDate(place: Place): string {
  const logs = ensureVisitLogs(place)
  let latest = ''
  for (const log of logs) {
    if (log.date > latest) latest = log.date
  }
  return latest || '0000-00-00'
}

function latestVisitIso(place: Place): string {
  const logs = ensureVisitLogs(place)
  let latest = ''
  for (const log of logs) {
    if (log.date > latest) latest = log.date
  }
  return latest
}

/** 다녀온 곳 목록으로 포스터 통계(장소 수·방문 횟수·커버 거리·사진 슬롯·장소명)를 만든다 */
export function buildFootprintStats(places: Place[], year: number = new Date().getFullYear()): FootprintStats {
  const visited = places.filter((p) => p.status === 'visited' && visitCount(p) > 0)
  const totalPlaces = visited.length
  const totalVisits = visited.reduce((sum, p) => sum + visitCount(p), 0)

  // 방문 순서(가장 최근 방문일)대로 이은 직선 이동 거리
  const withCoords = visited
    .filter((p) => typeof p.lat === 'number' && typeof p.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng))
    .map((p) => ({ place: p, date: latestVisitDate(p) }))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1))
  let coverMeters = 0
  for (let i = 1; i < withCoords.length; i += 1) {
    const a = withCoords[i - 1].place
    const b = withCoords[i].place
    coverMeters += haversineMeters({ lat: a.lat as number, lng: a.lng as number }, { lat: b.lat as number, lng: b.lng as number })
  }

  // 자주 간 곳 우선 → 최근 방문 순
  const names = visited
    .slice()
    .sort((a, b) => visitCount(b) - visitCount(a) || latestVisitIso(b).localeCompare(latestVisitIso(a)))
    .map((p) => p.title.trim() || '이름 없는 장소')

  // 베스트 사진 — 방문 사진(최근 순) → 장소 대표 사진 → 폴백 카드 순서로 최대 4컷
  const photos: FootprintPhotoSlot[] = []
  const pushPhoto = (src: string, title: string, category: string) => {
    if (photos.length >= POSTER_MAX_PHOTOS) return
    const clean = src.trim()
    if (!clean || isPhotoRef(clean)) return
    if (!/^data:image\//i.test(clean) && !/^https?:\/\//i.test(clean)) return
    if (photos.some((slot) => slot.src === clean)) return
    photos.push({ src: clean, title: title.trim() || '이름 없는 장소', category: category.trim() })
  }
  const byRecent = visited
    .slice()
    .sort((a, b) => latestVisitDate(b).localeCompare(latestVisitDate(a)))
  for (const place of byRecent) {
    const logs = ensureVisitLogs(place).slice().sort((a, b) => b.date.localeCompare(a.date))
    for (const log of logs) {
      for (const photo of log.photos ?? []) pushPhoto(photo, place.title, place.category)
    }
  }
  for (const place of byRecent) pushPhoto(place.image_url ?? '', place.title, place.category)
  for (const place of byRecent) {
    if (photos.length >= POSTER_MAX_PHOTOS) break
    const title = place.title.trim() || '이름 없는 장소'
    // 이미 사진(또는 실패한 사진) 슬롯이 있는 장소는 같은 카드를 두 번 그리지 않는다
    if (photos.some((slot) => slot.title === title)) continue
    photos.push({ src: '', title, category: place.category.trim() })
  }

  return { year, totalPlaces, totalVisits, coverMeters, names, photos }
}

/** 커버 거리 문구 — 항상 km 단위 (예: 12.4km) */
export function formatCoverKm(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0km'
  const km = meters / 1000
  if (km >= 100) return `${Math.round(km)}km`
  return `${km.toFixed(1)}km`
}

// ---------------- canvas 그리기 도우미 ----------------

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.arcTo(x + w, y, x + w, y + radius, radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius)
  ctx.lineTo(x + radius, y + h)
  ctx.arcTo(x, y + h, x, y + h - radius, radius)
  ctx.lineTo(x, y + radius)
  ctx.arcTo(x, y, x + radius, y, radius)
  ctx.closePath()
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let out = text
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxWidth) out = out.slice(0, -1)
  return `${out}…`
}

/** 공백 기준으로 줄바꿈하고, 한 단어가 너무 길면 글자 단위로 자른다. maxLines 를 넘으면 마지막 줄을 … 처리 */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  const pushCurrent = () => {
    if (current) {
      lines.push(current)
      current = ''
    }
  }
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }
    pushCurrent()
    if (ctx.measureText(word).width <= maxWidth) {
      current = word
      continue
    }
    // 한 단어가 한 줄보다 길면 글자 단위로 나눈다
    let chunk = ''
    for (const ch of Array.from(word)) {
      if (ctx.measureText(chunk + ch).width > maxWidth) {
        lines.push(chunk)
        chunk = ch
      } else {
        chunk += ch
      }
    }
    current = chunk
  }
  pushCurrent()
  if (lines.length <= maxLines) return lines
  const kept = lines.slice(0, maxLines)
  kept[maxLines - 1] = fitText(ctx, `${kept[maxLines - 1]} …`, maxWidth)
  return kept
}

/** 이미지 안전 로드 — 외부 http(s) 는 crossOrigin='anonymous' 로 받아 캔버스 오염을 막는다. 실패하면 null */
function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
    }
    let settled = false
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(value)
    }
    const timer = window.setTimeout(() => finish(null), 6500)
    img.onload = () => finish(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null)
    img.onerror = () => finish(null)
    img.src = src
  })
}

function drawImageCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
): void {
  const iw = img.naturalWidth || img.width
  const ih = img.naturalHeight || img.height
  if (iw <= 0 || ih <= 0) return
  ctx.save()
  roundRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  const scale = Math.max(w / iw, h / ih)
  const dw = iw * scale
  const dh = ih * scale
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh)
  ctx.restore()
}

/** 벡터 지도 핀 (이모지 글꼴 없이도 그려지도록 직접 도형으로) */
function drawPin(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string, dotColor: string): void {
  ctx.save()
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(cx, cy - 10 * scale, 26 * scale, Math.PI * 0.82, Math.PI * 0.18, false)
  ctx.lineTo(cx, cy + 40 * scale)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = dotColor
  ctx.beginPath()
  ctx.arc(cx, cy - 10 * scale, 9 * scale, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

/** 사진 대신 그려지는 폴백 카드 — 크림·코랄 그라데이션 + 핀 도형 + 장소명 */
function drawFallbackPhoto(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  slot: FootprintPhotoSlot | null,
): void {
  const gradient = ctx.createLinearGradient(x, y, x + w, y + h)
  gradient.addColorStop(0, '#FBECE6')
  gradient.addColorStop(0.55, '#F6E2D6')
  gradient.addColorStop(1, '#F1D8C6')
  ctx.save()
  roundRectPath(ctx, x, y, w, h, 10)
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.clip()
  // 장식 원
  ctx.fillStyle = 'rgba(255,255,255,0.42)'
  ctx.beginPath()
  ctx.arc(x + w * 0.82, y + h * 0.2, h * 0.46, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(x + w * 0.14, y + h * 0.95, h * 0.34, 0, Math.PI * 2)
  ctx.fill()
  drawPin(ctx, x + w * 0.5, y + h * 0.44, 1.45, COLORS.coral, COLORS.cream)
  ctx.fillStyle = COLORS.coral
  ctx.font = font(800, 18)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText('COCO PLACES', x + 16, y + 30)
  ctx.restore()

  if (slot?.title) {
    ctx.save()
    ctx.font = font(800, 22)
    ctx.fillStyle = COLORS.ink
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const label = fitText(ctx, slot.title, w - 28)
    ctx.fillText(label, x + w / 2, y + h - 14)
    ctx.restore()
  }
}

/**
 * 발자국 포스터를 1080×1350 canvas 에 그려 돌려준다.
 * 모든 이미지 로드가 끝난 뒤(실패분은 폴백 카드) 호출되므로, 결과 canvas 는 항상
 * toBlob/toDataURL 이 가능하다.
 */
export async function renderFootprintPoster(
  places: Place[],
  options: { year?: number; today?: Date } = {},
): Promise<{ canvas: HTMLCanvasElement; stats: FootprintStats }> {
  const stats = buildFootprintStats(places, options.year ?? new Date().getFullYear())
  const today = options.today ?? new Date()

  if (typeof document === 'undefined') throw new Error('document unavailable')
  const images = await Promise.all(stats.photos.slice(0, POSTER_MAX_PHOTOS).map((slot) => loadImageSafe(slot.src)))

  const canvas = document.createElement('canvas')
  canvas.width = POSTER_WIDTH
  canvas.height = POSTER_HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas context unavailable')

  const W = POSTER_WIDTH
  const M = 64
  const contentW = W - M * 2

  // 배경
  ctx.fillStyle = COLORS.bg
  ctx.fillRect(0, 0, W, POSTER_HEIGHT)
  ctx.save()
  ctx.fillStyle = COLORS.coralMist
  ctx.beginPath()
  ctx.arc(W + 40, -20, 320, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = COLORS.soft2
  ctx.beginPath()
  ctx.arc(-10, POSTER_HEIGHT + 10, 300, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  // 상단 배지 + 날짜
  ctx.save()
  ctx.fillStyle = COLORS.coral
  roundRectPath(ctx, M, 64, 232, 46, 23)
  ctx.fill()
  drawPin(ctx, M + 34, 89, 0.44, COLORS.white, COLORS.coral)
  ctx.fillStyle = COLORS.white
  ctx.font = font(800, 20)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('COCO PLACES', M + 58, 88)
  ctx.restore()

  ctx.save()
  ctx.fillStyle = COLORS.quiet
  ctx.font = font(700, 22)
  ctx.textAlign = 'right'
  ctx.textBaseline = 'middle'
  const dateLabel = `${today.getFullYear()}. ${today.getMonth() + 1}. ${today.getDate()}.`
  ctx.fillText(dateLabel, W - M, 88)
  ctx.restore()

  // 제목 — 연도(코랄) + 나의 발자국(잉크)
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.font = font(800, 86)
  const yearText = String(stats.year)
  ctx.fillStyle = COLORS.coral
  ctx.fillText(yearText, M, 216)
  const yearW = ctx.measureText(yearText).width
  ctx.fillStyle = COLORS.ink
  ctx.fillText(' 나의 발자국', M + yearW, 216)
  ctx.font = font(600, 28)
  ctx.fillStyle = COLORS.quiet
  ctx.fillText('코코플레이스와 함께 남긴 방문 기록', M, 268)
  ctx.restore()

  // 통계 카드 3장
  const statTop = 306
  const statH = 156
  const statGap = 20
  const statW = (contentW - statGap * 2) / 3
  const statItems: Array<{ label: string; value: string; accent?: boolean }> = [
    { label: '방문 장소', value: `${stats.totalPlaces}곳`, accent: true },
    { label: '총 방문', value: `${stats.totalVisits}회` },
    { label: '커버 거리', value: formatCoverKm(stats.coverMeters) },
  ]
  statItems.forEach((item, i) => {
    const x = M + i * (statW + statGap)
    ctx.save()
    ctx.shadowColor = 'rgba(45, 36, 30, 0.08)'
    ctx.shadowBlur = 22
    ctx.shadowOffsetY = 8
    ctx.fillStyle = COLORS.white
    roundRectPath(ctx, x, statTop, statW, statH, 28)
    ctx.fill()
    ctx.restore()
    ctx.save()
    ctx.strokeStyle = COLORS.line
    ctx.lineWidth = 2
    roundRectPath(ctx, x, statTop, statW, statH, 28)
    ctx.stroke()
    ctx.fillStyle = COLORS.quiet
    ctx.font = font(700, 22)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(item.label, x + 26, statTop + 48)
    ctx.fillStyle = item.accent ? COLORS.coral : COLORS.ink
    ctx.font = font(800, 54)
    ctx.fillText(fitText(ctx, item.value, statW - 46), x + 24, statTop + 118)
    ctx.restore()
  })

  // 콜라주 2×2 폴라로이드
  const collageTop = 496
  const collageH = 524
  const gap = 20
  const cardW = (contentW - gap) / 2
  const cardH = (collageH - gap) / 2
  const rotations = [-2.1, 1.5, 1.7, -1.4]
  for (let i = 0; i < POSTER_MAX_PHOTOS; i += 1) {
    const col = i % 2
    const row = Math.floor(i / 2)
    const cx = M + col * (cardW + gap) + cardW / 2
    const cy = collageTop + row * (cardH + gap) + cardH / 2
    const slot = stats.photos[i] ?? null
    const img = images[i] ?? null
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((rotations[i] * Math.PI) / 180)
    ctx.shadowColor = 'rgba(45, 36, 30, 0.16)'
    ctx.shadowBlur = 26
    ctx.shadowOffsetY = 10
    ctx.fillStyle = COLORS.cream
    roundRectPath(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 12)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((rotations[i] * Math.PI) / 180)
    const pad = 13
    const photoW = cardW - pad * 2
    const photoH = cardH - pad * 2 - 38
    const px = -cardW / 2 + pad
    const py = -cardH / 2 + pad
    if (img && slot) {
      drawImageCover(ctx, img, px, py, photoW, photoH, 8)
    } else {
      drawFallbackPhoto(ctx, px, py, photoW, photoH, slot)
    }
    // 캡션 — 장소명
    ctx.fillStyle = COLORS.ink
    ctx.font = font(800, 22)
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const caption = fitText(ctx, slot?.title ?? '코코플레이스', photoW)
    ctx.fillText(caption, px + 2, py + photoH + 22)
    ctx.restore()
  }

  // 다녀온 곳 이름 목록
  const namesTop = 1068
  ctx.save()
  drawPin(ctx, M + 14, namesTop - 8, 0.36, COLORS.coral, COLORS.cream)
  ctx.fillStyle = COLORS.coral
  ctx.font = font(800, 26)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText('다녀온 곳', M + 40, namesTop)
  ctx.restore()

  ctx.save()
  ctx.font = font(700, 28)
  ctx.fillStyle = COLORS.ink
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const listed = stats.names.slice(0, 14)
  let namesLine = listed.join('  ·  ')
  if (stats.names.length > listed.length) namesLine += `  외 ${stats.names.length - listed.length}곳`
  if (!namesLine) namesLine = '아직 다녀온 곳이 없어요'
  const nameLines = wrapText(ctx, namesLine, contentW, 3)
  nameLines.forEach((line, i) => {
    ctx.fillStyle = i === nameLines.length - 1 && stats.names.length > listed.length ? COLORS.quiet : COLORS.ink
    ctx.fillText(line, M, namesTop + 46 + i * 42)
  })
  ctx.restore()

  // 구분선 + 워터마크
  ctx.save()
  ctx.strokeStyle = COLORS.line
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(M, 1254)
  ctx.lineTo(W - M, 1254)
  ctx.stroke()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = COLORS.ink
  ctx.font = font(800, 30)
  ctx.fillText('coco-places', M, 1300)
  ctx.fillStyle = COLORS.coral
  ctx.beginPath()
  ctx.arc(M + 202, 1302, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = COLORS.quiet
  ctx.font = font(600, 22)
  ctx.textAlign = 'right'
  ctx.fillText('coco-places.vercel.app', W - M, 1300)
  ctx.restore()

  return { canvas, stats }
}

/** canvas → PNG Blob (toBlob 미지원 시 toDataURL 폴백) */
export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  try {
    if (typeof canvas.toBlob === 'function') {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
      if (blob) return blob
    }
  } catch {
    // toBlob 예외 → dataURL 폴백
  }
  try {
    const dataUrl = canvas.toDataURL('image/png')
    const res = await fetch(dataUrl)
    return await res.blob()
  } catch {
    return null
  }
}
