/**
 * 코코플레이스 — 캡처 이미지 무료 글자 인식(OCR)
 *
 * 개인 AI API 키 없이도 캡처 속 글자를 읽을 수 있도록, 브라우저 안에서 도는
 * Tesseract.js(한국어 LSTM 모델)를 '필요할 때만' 동적으로 불러와 사용합니다.
 * - 메인 번들은 가볍게 두고, 캡처를 실제로 읽을 때만 별도 청크(tesseract.js)를 내려받습니다.
 * - 한국어 모델(약 1.6MB)과 WASM 엔진은 jsDelivr CDN 에서 한 번 받아 브라우저(IndexedDB)에 캐시됩니다.
 * - 인스타 다크 모드 캡처(어두운 배경 + 흰 글씨)는 자동으로 색을 반전해 흰 배경 + 검은 글씨로 만든 뒤 읽습니다.
 */

export interface OcrProgress {
  /** 화면에 보여 줄 단계 설명 */
  stage: string
  /** 0~100 */
  percent: number
}

export interface OcrResult {
  text: string
  confidence: number
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('이미지를 읽지 못했어요.'))
    img.src = dataUrl
  })
}

/**
 * OCR 전처리: 긴 변 1600px 이하로 맞춰 다시 그리고, 어두운 캡처면 색을 반전해
 * '흰 배경 + 검은 글씨'로 만듭니다. (Tesseract 는 밝은 배경의 어두운 글씨에서 가장 정확)
 */
export async function preprocessImageForOcr(dataUrl: string, maxEdge = 1600): Promise<string> {
  const img = await loadImage(dataUrl)
  const ow = img.naturalWidth || img.width
  const oh = img.naturalHeight || img.height
  if (!ow || !oh) throw new Error('이미지 크기를 읽지 못했어요.')
  const scale = Math.min(1, maxEdge / Math.max(ow, oh))
  const w = Math.max(1, Math.round(ow * scale))
  const h = Math.max(1, Math.round(oh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('이 브라우저에서는 캡처 글자 인식을 지원하지 않아요.')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  // 투명 영역이 검게 보이지 않게 흰 배경을 깐다
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0, w, h)

  const imageData = ctx.getImageData(0, 0, w, h)
  const d = imageData.data
  // 평균 밝기(샘플링)로 다크 모드 캡처인지 판단
  let sum = 0
  let count = 0
  for (let i = 0; i < d.length; i += 4 * 37) {
    sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    count += 1
  }
  const mean = count > 0 ? sum / count : 255
  if (mean < 120) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i]
      d[i + 1] = 255 - d[i + 1]
      d[i + 2] = 255 - d[i + 2]
    }
    ctx.putImageData(imageData, 0, 0)
  }
  return canvas.toDataURL('image/png')
}

function describeStage(status: string): string {
  const s = status.toLowerCase()
  if (s.includes('loading tesseract core')) return '글자 인식 엔진 불러오는 중'
  if (s.includes('initializing tesseract')) return '인식 엔진 준비 중'
  if (s.includes('loading language traineddata')) return '한국어 글자 모델 불러오는 중'
  if (s.includes('initializing api')) return '글자 인식 준비 중'
  if (s.includes('recognizing text')) return '캡처에서 글자 읽는 중'
  return '글자 인식 준비 중'
}

function abortError(): Error {
  if (typeof DOMException !== 'undefined') {
    const err = new DOMException('작업이 취소됐어요.', 'AbortError')
    return err
  }
  return new Error('작업이 취소됐어요.')
}

/**
 * 캡처 이미지에서 한국어 글자를 읽습니다. (무료 · 브라우저 내 실행 · API 키 불필요)
 */
export async function recognizeTextLocally(
  dataUrl: string,
  options: { onProgress?: (progress: OcrProgress) => void; signal?: AbortSignal } = {},
): Promise<OcrResult> {
  const { onProgress, signal } = options
  if (signal?.aborted) throw abortError()
  onProgress?.({ stage: '캡처 글자를 읽을 준비 중', percent: 0 })

  const mod = await import('tesseract.js')
  if (signal?.aborted) throw abortError()

  const prepared = await preprocessImageForOcr(dataUrl)
  if (signal?.aborted) throw abortError()
  onProgress?.({ stage: '글자 인식 엔진 불러오는 중', percent: 5 })

  let lastPercent = -1
  let lastStage = ''
  const worker = await mod.createWorker('kor', 1, {
    logger: (m: { status: string; progress: number }) => {
      const stage = describeStage(m.status)
      const percent = Math.max(0, Math.min(100, Math.round((m.progress ?? 0) * 100)))
      if (stage === lastStage && percent === lastPercent) return
      lastStage = stage
      lastPercent = percent
      onProgress?.({ stage, percent })
    },
  })

  try {
    if (signal?.aborted) throw abortError()
    const { data } = await worker.recognize(prepared)
    if (signal?.aborted) throw abortError()
    return {
      text: String(data.text ?? ''),
      confidence: Number(data.confidence ?? 0),
    }
  } finally {
    try {
      await worker.terminate()
    } catch {
      // 종료 실패는 무시
    }
  }
}
