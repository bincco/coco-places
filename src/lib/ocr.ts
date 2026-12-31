/**
 * 코코플레이스 — 캡처 이미지 무료 글자 인식(OCR)
 *
 * 개인 AI API 키 없이도 캡처 속 글자를 읽을 수 있도록, 브라우저 안에서 도는
 * Tesseract.js(한국어 LSTM 모델)를 '필요할 때만' 동적으로 불러와 사용합니다.
 * - 메인 번들은 가볍게 두고, 캡처를 실제로 읽을 때만 별도 청크(tesseract.js)를 내려받습니다.
 * - 한국어 모델(약 1.6MB)과 WASM 엔진은 jsDelivr CDN 에서 한 번 받아 브라우저(IndexedDB)에 캐시됩니다.
 * - 인스타 다크 모드 캡처(어두운 배경 + 흰 글씨)는 자동으로 색을 반전하고, 이어서 그레이스케일 +
 *   완만한 대비 보정(양 끝 1% 잘라내기, 이진화 없음)으로 사진·회색 배경 노이즈를 줄여 '흰 배경 + 검은 글씨'에
 *   가깝게 만든 뒤 읽습니다.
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
 * OCR 전처리: 긴 변 1600px 이하로 맞춰 다시 그리고, 어두운 캡처면 색을 반전한 뒤
 * 그레이스케일 + 완만한 대비 보정으로 '흰 배경 + 검은 글씨'에 가깝게 만듭니다.
 * (Tesseract 는 밝은 배경의 어두운 글씨에서 가장 정확하고, 큰 사진 영역의 색 노이즈는 글자 인식을 방해)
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
  const invert = mean < 120

  // 그레이스케일 변환(다크 모드 캡처는 색 반전) + 히스토그램
  const pixels = w * h
  const gray = new Uint8ClampedArray(pixels)
  const hist = new Uint32Array(256)
  for (let p = 0, i = 0; p < pixels; p += 1, i += 4) {
    let r = d[i]
    let g = d[i + 1]
    let b = d[i + 2]
    if (invert) {
      r = 255 - r
      g = 255 - g
      b = 255 - b
    }
    const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b)
    gray[p] = lum
    hist[lum] += 1
  }

  // 양 끝 1% 를 잘라내는 부드러운 대비 보정 — 회색 배경·사진 영역은 밝게, 글자는 진하게.
  // 이진화(threshold)는 하지 않는다: 한글 얇은 획이 뭉개지고 회색 아이콘·얇은 글씨가 사라지기 때문.
  const tail = Math.max(1, Math.floor(pixels * 0.01))
  let lo = 0
  let acc = 0
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v]
    if (acc >= tail) {
      lo = v
      break
    }
  }
  let hi = 255
  acc = 0
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v]
    if (acc >= tail) {
      hi = v
      break
    }
  }
  const range = hi - lo
  // 대비가 이미 충분하거나(255) 거의 없는 그림(range<32)이면 원래 밝기를 그대로 둔다
  const stretch = range >= 32 && range < 255
  const gain = stretch ? 255 / range : 1
  for (let p = 0, i = 0; p < pixels; p += 1, i += 4) {
    let v = gray[p]
    if (stretch) v = Math.max(0, Math.min(255, Math.round((v - lo) * gain)))
    d[i] = v
    d[i + 1] = v
    d[i + 2] = v
    d[i + 3] = 255
  }
  ctx.putImageData(imageData, 0, 0)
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
