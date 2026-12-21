import type { LinkMeta } from '../types'

export class MissingOgEndpointError extends Error {
  constructor() {
    super('VITE_OG_FUNCTION_URL 이 설정되지 않았습니다.')
    this.name = 'MissingOgEndpointError'
  }
}

export function getOgEndpoint(): string {
  return (import.meta.env.VITE_OG_FUNCTION_URL ?? '').trim() || '/api/og'
}

/** VITE_OG_FUNCTION_URL 환경변수를 따로 지정했는지 (비어 있으면 내장 /api/og 사용) */
export function hasCustomOgEndpoint(): boolean {
  return Boolean((import.meta.env.VITE_OG_FUNCTION_URL ?? '').trim())
}

interface RawOgResponse {
  title?: unknown
  description?: unknown
  image?: unknown
  imageUrl?: unknown
  og_title?: unknown
  og_description?: unknown
  og_image?: unknown
  mapUrl?: unknown
  address?: unknown
  placeHint?: unknown
  og?: { title?: unknown; description?: unknown; image?: unknown; mapUrl?: unknown; address?: unknown; placeHint?: unknown }
  data?: { title?: unknown; description?: unknown; image?: unknown; mapUrl?: unknown; address?: unknown; placeHint?: unknown }
}

function pickString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return undefined
}

/**
 * 링크의 OG 메타데이터를 가져옵니다.
 * VITE_OG_FUNCTION_URL 환경변수(또는 기본값 /api/og) 서버리스 함수를 호출합니다.
 * 함수는 `?url=<인코딩된 URL>` 을 받아 `{ title, description, image }` JSON 을 반환하면 됩니다.
 */
export async function fetchLinkMeta(url: string): Promise<LinkMeta> {
  const endpoint = getOgEndpoint()
  if (!endpoint) throw new MissingOgEndpointError()

  let target: URL
  try {
    target = new URL(url)
  } catch {
    throw new Error('올바른 URL 형식이 아니에요. (예: https://map.naver.com/...)')
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    throw new Error('http 또는 https 로 시작하는 링크만 확인할 수 있어요.')
  }

  const sep = endpoint.includes('?') ? '&' : '?'
  const res = await fetch(`${endpoint}${sep}url=${encodeURIComponent(target.toString())}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  })
  if (!res.ok) {
    throw new Error(`OG 함수가 ${res.status} 응답을 보냈어요.`)
  }
  const data = (await res.json()) as RawOgResponse
  const nested = data.og ?? data.data ?? {}
  const meta: LinkMeta = {
    title: pickString(data.title, data.og_title, nested.title),
    description: pickString(data.description, data.og_description, nested.description),
    image: pickString(data.image, data.imageUrl, data.og_image, nested.image),
    mapUrl: pickString(data.mapUrl, nested.mapUrl),
    address: pickString(data.address, nested.address),
    placeHint: pickString(data.placeHint, nested.placeHint),
  }
  if (!meta.title && !meta.description && !meta.image && !meta.mapUrl && !meta.address && !meta.placeHint) {
    throw new Error('응답에서 제목·설명·이미지를 찾지 못했어요.')
  }
  if (meta.image && !/^https?:\/\//i.test(meta.image) && !meta.image.startsWith('data:')) {
    try {
      meta.image = new URL(meta.image, target).toString()
    } catch {
      delete meta.image
    }
  }
  return meta
}
