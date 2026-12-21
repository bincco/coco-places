/**
 * 코코플레이스 — 사진 초경량 압축 유틸
 *
 * 브라우저 Canvas 로 긴 변을 최대 720px 로 줄이고, WebP(미지원 브라우저는 JPEG) 품질 0.72 로
 * 다시 인코딩해 data URL 로 돌려줍니다. 사진·캡처를 Supabase(무료 500MB)·localStorage 에
 * 저장할 때 용량을 아끼려는 목적이며, 원본이 작으면 확대하지 않습니다.
 *
 * - 90KB 를 넘는 이미지는 품질을 0.62 → 0.54 → 0.46 → 0.40 순으로 낮추고,
 *   그래도 크면 가로·세로를 85% → 72% 로 줄여 「약 30~80KB 이하」에 맞춥니다.
 * - 원본이 JPEG/WebP 이고 압축본보다 이미 작으면 원본을 그대로 돌려줍니다.
 */

export interface CompressImageOptions {
  /** 긴 변 최대 px (기본 720) */
  maxEdge?: number
  /** WebP/JPEG 인코딩 품질 0~1 (기본 0.72) */
  quality?: number
  /** 이 바이트 수를 넘으면 품질·크기를 낮춰 다시 인코딩합니다. 0 이면 이 단계를 건너뜁니다 */
  maxBytes?: number
}

export interface CompressedImage {
  /** data:image/webp;base64,... (또는 JPEG) */
  dataUrl: string
  mime: string
  width: number
  height: number
  /** 압축 후 대략적인 바이트 수(디코딩된 이진 크기) */
  bytes: number
  originalBytes: number
  originalWidth: number
  originalHeight: number
  /** 품질·크기를 낮추는 적응 압축을 거쳤는지 */
  squeezed: boolean
}

let webpSupportCache: boolean | null = null

function supportsWebp(): boolean {
  if (webpSupportCache !== null) return webpSupportCache
  try {
    const c = document.createElement('canvas')
    c.width = 1
    c.height = 1
    webpSupportCache = c.toDataURL('image/webp', 0.72).startsWith('data:image/webp')
  } catch {
    webpSupportCache = false
  }
  return webpSupportCache
}

/** data URL 에 들어 있는 base64 길이로 실제 이진 바이트 수를 어림합니다 */
export function dataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return 0
  const payload = dataUrl.slice(comma + 1)
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding)
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : ''
    const reader = !objectUrl ? new FileReader() : null
    const img = new Image()
    const cleanup = () => {
      if (objectUrl) {
        try {
          URL.revokeObjectURL(objectUrl)
        } catch {
          // ignore
        }
      }
    }
    img.onload = () => {
      cleanup()
      resolve(img)
    }
    img.onerror = () => {
      cleanup()
      reject(new Error('이미지를 읽지 못했어요.'))
    }
    if (objectUrl) {
      img.src = objectUrl
    } else if (reader) {
      reader.onload = () => {
        if (typeof reader.result === 'string') img.src = reader.result
        else reject(new Error('이미지를 읽지 못했어요.'))
      }
      reader.onerror = () => reject(new Error('이미지를 읽지 못했어요.'))
      reader.readAsDataURL(file)
    } else {
      reject(new Error('이미지를 읽지 못했어요.'))
    }
  })
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('이미지를 읽지 못했어요.'))
    }
    reader.onerror = () => reject(new Error('이미지를 읽지 못했어요.'))
    reader.readAsDataURL(file)
  })
}

function normalizeImageMime(type: string): string {
  const t = (type || '').toLowerCase()
  if (t === 'image/jpg') return 'image/jpeg'
  return t
}

/**
 * 이미지 파일을 긴 변 maxEdge(720px)·WebP(미지원 시 JPEG) 품질 0.72 로 압축한 data URL 로 돌려줍니다.
 */
export async function compressImageFile(file: File, options: CompressImageOptions = {}): Promise<CompressedImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('이미지 파일만 올릴 수 있어요. (PNG, JPG, WebP 등)')
  }
  const maxEdge = Math.max(64, options.maxEdge ?? 720)
  const quality = Math.min(1, Math.max(0.05, options.quality ?? 0.72))
  const maxBytes = options.maxBytes ?? 90000

  const img = await loadImageFromFile(file)
  const ow = img.naturalWidth || img.width
  const oh = img.naturalHeight || img.height
  if (!ow || !oh) throw new Error('이미지 크기를 읽지 못했어요.')

  const useWebp = supportsWebp()
  const mime = useWebp ? 'image/webp' : 'image/jpeg'
  const initialScale = Math.min(1, maxEdge / Math.max(ow, oh))

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('이 브라우저에서는 이미지 압축을 지원하지 않아요.')

  let width = Math.max(1, Math.round(ow * initialScale))
  let height = Math.max(1, Math.round(oh * initialScale))

  const render = (w: number, h: number, q: number): { dataUrl: string; bytes: number } => {
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    if (useWebp) {
      ctx.clearRect(0, 0, w, h)
    } else {
      // JPEG 는 투명 채널이 없어 흰 배경을 깔아야 검게 나오지 않는다
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
    }
    ctx.drawImage(img, 0, 0, w, h)
    const dataUrl = canvas.toDataURL(mime, q)
    return { dataUrl, bytes: dataUrlBytes(dataUrl) }
  }

  let squeezed = false
  let best = render(width, height, quality)

  if (maxBytes > 0 && best.bytes > maxBytes) {
    squeezed = true
    // 1차: 같은 크기에서 품질을 단계적으로 낮춘다
    for (const q of [quality, 0.62, 0.54, 0.46, 0.4]) {
      const trial = render(width, height, q)
      if (trial.bytes < best.bytes) best = trial
      if (trial.bytes <= maxBytes) break
    }
    // 2차: 그래도 크면 해상도를 85% → 72% 로 줄여 한 번 더
    if (best.bytes > maxBytes) {
      for (const f of [0.85, 0.72]) {
        const w = Math.max(1, Math.round(width * f))
        const h = Math.max(1, Math.round(height * f))
        for (const q of [0.62, 0.5, 0.4]) {
          const trial = render(w, h, q)
          if (trial.bytes < best.bytes) best = trial
          if (trial.bytes <= maxBytes) break
        }
        if (best.bytes <= maxBytes) break
      }
    }
  }

  let finalDataUrl = best.dataUrl
  let finalBytes = best.bytes
  let finalMime = mime
  let finalWidth = canvas.width
  let finalHeight = canvas.height

  // 이미 매우 작은 JPEG/WebP 원본이면 억지로 다시 인코딩하지 않고 원본을 그대로 사용
  const origMime = normalizeImageMime(file.type)
  if ((origMime === 'image/jpeg' || origMime === 'image/webp') && file.size > 0 && file.size <= finalBytes) {
    try {
      const original = await readFileAsDataUrl(file)
      finalDataUrl = original
      finalBytes = dataUrlBytes(original)
      finalMime = origMime
      finalWidth = ow
      finalHeight = oh
    } catch {
      // 원본을 못 읽으면 압축본 유지
    }
  }

  return {
    dataUrl: finalDataUrl,
    mime: finalMime,
    width: finalWidth,
    height: finalHeight,
    bytes: finalBytes,
    originalBytes: file.size,
    originalWidth: ow,
    originalHeight: oh,
    squeezed,
  }
}

/** 바이트를 `1.8MB` · `42KB` 처럼 짧게 표시 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0KB'
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`
  return `${Math.round(bytes)}B`
}

/** Canvas 를 긴 변 maxEdge 이하로 줄여 WebP 품질 0.72(미지원 시 JPEG 0.72) data URL 로 만듭니다 (크롭 결과용) */
export function canvasToCompressedDataUrl(canvas: HTMLCanvasElement, quality = 0.72): string {
  if (supportsWebp()) {
    const webp = canvas.toDataURL('image/webp', quality)
    if (webp.startsWith('data:image/webp')) return webp
  }
  // JPEG 폴백: 투명 영역이 검게 보이지 않도록 흰 배경을 깐 새 캔버스에 다시 그린다
  try {
    const flat = document.createElement('canvas')
    flat.width = canvas.width
    flat.height = canvas.height
    const ctx = flat.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, flat.width, flat.height)
      ctx.drawImage(canvas, 0, 0)
      return flat.toDataURL('image/jpeg', quality)
    }
  } catch {
    // ignore
  }
  return canvas.toDataURL('image/jpeg', quality)
}
