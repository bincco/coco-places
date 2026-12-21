import type { ApiKeys, ExtractedInfo } from '../types'
import { canvasToCompressedDataUrl } from './imageCompress'

export class NoApiKeyError extends Error {
  constructor() {
    super('API 키가 없습니다.')
    this.name = 'NoApiKeyError'
  }
}

export function fileToDataUrl(file: File): Promise<string> {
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

export function getEffectiveKeys(keys: ApiKeys): { provider: 'gemini' | 'openai'; geminiKey: string; openaiKey: string } {
  const geminiKey = (keys.gemini || import.meta.env.VITE_GEMINI_API_KEY || '').trim()
  const openaiKey = (keys.openai || import.meta.env.VITE_OPENAI_API_KEY || '').trim()
  let provider = keys.provider
  if (provider === 'gemini' && !geminiKey && openaiKey) provider = 'openai'
  if (provider === 'openai' && !openaiKey && geminiKey) provider = 'gemini'
  return { provider, geminiKey, openaiKey }
}

export function hasAnyApiKey(keys: ApiKeys): boolean {
  const k = getEffectiveKeys(keys)
  return Boolean(k.geminiKey || k.openaiKey)
}

const PROMPT = `너는 장소 캡처 이미지(지도 앱, 블로그, 인스타그램, 예약 페이지 등의 스크린샷)에서 장소 정보를 뽑아내는 추출기다.
이미지에 실제로 보이는 정보만 사용하고 추측하지 마라. 확실하지 않거나 없는 값은 null 로 둬라.
반드시 아래 키만 가진 JSON 객체 하나로만 답하라. 코드블록이나 설명을 붙이지 마라.
{
  "title": "장소명 (상호/이름)",
  "phone": "전화번호 (없으면 null)",
  "address": "도로명 또는 지번 주소 (없으면 null)",
  "region": "짧은 지역명. 예: '성주', '대구 수성구', '경주' (없으면 null)",
  "category": "다음 중 가장 알맞은 하나: 카페, 맛집, 여행지, 숙소, 전시·문화, 쇼핑, 체험, 기타",
  "summary": "장소에 대한 한두 문장 소개 요약 (원문이 없으면 null)",
  "photo_box": "캡처 이미지 안에 매장·음식·풍경 등 실제 사진이 들어 있으면 가장 대표 사진 1개의 [ymin, xmin, ymax, xmax] (0~1000 정수 좌표), 사진이 없으면 null"
}`

function stripCodeFence(text: string): string {
  const trimmed = text.trim()
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  return fenced ? fenced[1].trim() : trimmed
}

export function parseExtractedJson(text: string): ExtractedInfo {
  const cleaned = stripCodeFence(text)
  let candidate = cleaned
  if (!candidate.startsWith('{')) {
    const start = cleaned.indexOf('{')
    const end = cleaned.lastIndexOf('}')
    if (start === -1 || end === -1 || end <= start) {
      throw new Error('추출 결과에서 JSON 을 찾지 못했어요.')
    }
    candidate = cleaned.slice(start, end + 1)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(candidate)
  } catch {
    throw new Error('추출 결과 JSON 을 해석하지 못했어요.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('추출 결과가 JSON 객체가 아니에요.')
  }
  const obj = parsed as Record<string, unknown>
  const str = (key: string): string | null => {
    const v = obj[key]
    if (typeof v !== 'string') return null
    const t = v.trim()
    if (!t || /^(null|none|n\/a|없음|-)$/i.test(t)) return null
    return t
  }
  return {
    title: str('title') ?? str('name'),
    phone: str('phone') ?? str('tel'),
    address: str('address'),
    region: str('region'),
    category: str('category'),
    summary: str('summary') ?? str('description'),
    photo_box: Array.isArray((obj as any).photo_box) && (obj as any).photo_box.length === 4 ? (obj as any).photo_box.map(Number) as [number,number,number,number] : null,
  }
}
export function cropImageByBox(dataUrl: string, box: [number, number, number, number]): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const [y1, x1, y2, x2] = box.map(n => Math.max(0, Math.min(1000, Number(n))));
      const sx = Math.round((x1/1000)*img.naturalWidth), sy = Math.round((y1/1000)*img.naturalHeight);
      const sw = Math.max(1, Math.round(((x2-x1)/1000)*img.naturalWidth)), sh = Math.max(1, Math.round(((y2-y1)/1000)*img.naturalHeight));
      const c = document.createElement('canvas'); c.width = sw; c.height = sh;
      c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      // 대표 사진 크롭 결과도 WebP 품질 0.72(미지원 시 JPEG)로 가볍게 저장
      res(canvasToCompressedDataUrl(c, 0.72));
    }; img.onerror = () => rej(new Error('크롭 실패')); img.src = dataUrl;
  });
}

async function callGemini(dataUrl: string, mimeType: string, apiKey: string, signal?: AbortSignal): Promise<string> {
  const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl
  const res = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: PROMPT },
              { inline_data: { mime_type: mimeType || 'image/png', data: base64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    },
  )

  const raw = await res.text()
  let data: unknown = null
  try {
    data = JSON.parse(raw)
  } catch {
    // ignore
  }
  if (!res.ok) {
    const errObj = data as { error?: { message?: string; status?: string } } | null
    const msg = errObj?.error?.message || raw.slice(0, 200) || res.statusText
    throw new Error(`Gemini API 오류 (${res.status}): ${msg}`)
  }
  const obj = data as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]
    promptFeedback?: { blockReason?: string }
  }
  if (obj.promptFeedback?.blockReason) {
    throw new Error(`Gemini가 이미지를 차단했어요: ${obj.promptFeedback.blockReason}`)
  }
  const parts = obj.candidates?.[0]?.content?.parts ?? []
  const text = parts
    .filter((p) => !p.thought && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('')
    .trim()
  if (!text) throw new Error('Gemini가 빈 응답을 보냈어요.')
  return text
}

async function callOpenAI(dataUrl: string, apiKey: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: PROMPT },
            { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
          ],
        },
      ],
    }),
  })

  const raw = await res.text()
  let data: unknown = null
  try {
    data = JSON.parse(raw)
  } catch {
    // ignore
  }
  if (!res.ok) {
    const errObj = data as { error?: { message?: string } } | null
    const msg = errObj?.error?.message || raw.slice(0, 200) || res.statusText
    throw new Error(`OpenAI API 오류 (${res.status}): ${msg}`)
  }
  const obj = data as { choices?: { message?: { content?: string } }[] }
  const text = obj.choices?.[0]?.message?.content?.trim() ?? ''
  if (!text) throw new Error('OpenAI가 빈 응답을 보냈어요.')
  return text
}

export interface VisionCallResult {
  info: ExtractedInfo
  provider: 'gemini' | 'openai'
  usedEnvKey: boolean
}

/**
 * 캡처 이미지에서 { title, phone, address, region, category, summary } 를 추출합니다.
 * Gemini(기본: gemini-3.5-flash-lite) 또는 OpenAI(gpt-4o-mini) 를 사용합니다.
 */
export async function extractFromCapture(params: {
  dataUrl: string
  mimeType: string
  keys: ApiKeys
  signal?: AbortSignal
}): Promise<VisionCallResult> {
  const { dataUrl, mimeType, keys, signal } = params
  const eff = getEffectiveKeys(keys)
  if (eff.provider === 'gemini') {
    if (!eff.geminiKey) throw new NoApiKeyError()
    const text = await callGemini(dataUrl, mimeType, eff.geminiKey, signal)
    return {
      info: parseExtractedJson(text),
      provider: 'gemini',
      usedEnvKey: !keys.gemini && Boolean(import.meta.env.VITE_GEMINI_API_KEY),
    }
  }
  if (!eff.openaiKey) throw new NoApiKeyError()
  const text = await callOpenAI(dataUrl, eff.openaiKey, signal)
  return {
    info: parseExtractedJson(text),
    provider: 'openai',
    usedEnvKey: !keys.openai && Boolean(import.meta.env.VITE_OPENAI_API_KEY),
  }
}
