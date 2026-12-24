/**
 * 코코플레이스 — 안드로이드(갤럭시 Chrome WebAPK) 이미지 공유(share_target) 다리
 *
 * public/manifest.webmanifest 의 share_target(POST /share-target, multipart/form-data)으로
 * 갤러리·캡처 이미지가 공유되면 public/sw.js 가 그 이미지를 전용 Cache Storage
 * ('coco-share-target-v1', 키 '/__shared-image__')에 Content-Type·파일명과 함께 잠시 넣어 두고
 * '/?shared_image=1' 로 303 리다이렉트한다.
 * 앱은 이 모듈로 그 파라미터를 확인·정리하고, 캐시에서 File 을 꺼낸 뒤 캐시를 비운다.
 * 꺼낸 File 은 PlaceModal 로 넘겨져 무료 OCR(또는 AI 키가 있으면 AI 추출) → 파싱 → 카카오 검색이 바로 시작된다.
 */

export const SHARE_TARGET_CACHE = 'coco-share-target-v1'
export const SHARE_TARGET_KEY = '/__shared-image__'
export const SHARE_TARGET_PARAM = 'shared_image'

const IMAGE_NAME_RE = /\.(png|jpe?g|webp|heic|heif|gif|bmp)$/i

/** 파일 이름 확장자로 MIME 을 추정한다 (type 이 비어 오는 공유 대비) */
function guessImageType(name: string): string {
  const lower = (name || '').toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.bmp')) return 'image/bmp'
  return 'image/jpeg'
}

/** Content-Type 이 이미지가 아니거나 비어 있으면 파일 이름으로 이미지 MIME 을 채운다 */
function normalizeImageType(name: string, type: string): string {
  const t = (type || '').toLowerCase()
  if (t.startsWith('image/')) return t === 'image/jpg' ? 'image/jpeg' : t
  return guessImageType(name)
}

async function readSharedImageFromCache(): Promise<File | null> {
  try {
    if (typeof caches === 'undefined') return null
    const cache = await caches.open(SHARE_TARGET_CACHE)
    const key = new URL(SHARE_TARGET_KEY, window.location.origin).href
    const response = await cache.match(key)
    if (!response) return null
    try {
      const blob = await response.blob()
      if (!blob || blob.size === 0) return null
      let name = 'shared-image.jpg'
      const rawName = response.headers.get('X-File-Name')
      if (rawName) {
        try {
          name = decodeURIComponent(rawName)
        } catch {
          name = rawName
        }
      }
      if (!IMAGE_NAME_RE.test(name)) name = 'shared-image.jpg'
      const type = normalizeImageType(name, blob.type || response.headers.get('Content-Type') || '')
      return new File([blob], name, { type, lastModified: Date.now() })
    } finally {
      // 한 번 꺼낸 이미지는 캐시에서 바로 지운다 (다음 공유·개인정보 보호)
      try {
        await cache.delete(key)
      } catch {
        // 삭제 실패는 무시 — 다음 공유가 같은 키를 덮어쓴다
      }
    }
  } catch {
    return null
  }
}

/** 한 페이지 로드 안에서 공유 이미지 요청은 한 번만 읽는다(React StrictMode 의 effect 두 번 실행 대비) */
let pendingRequest: Promise<File | null> | null = null

/**
 * 주소창의 `?shared_image=1` 을 확인하고(읽은 뒤 shared_image 파라미터만 지움) 캐시에서 이미지를 꺼내는 약속을 돌려준다.
 * 공유 이미지 요청이 아니면 null.
 */
export function takeSharedImageRequestFromLocation(): Promise<File | null> | null {
  if (typeof window === 'undefined') return null
  if (pendingRequest) return pendingRequest
  const params = new URLSearchParams(window.location.search)
  if (params.get(SHARE_TARGET_PARAM) !== '1') return null
  params.delete(SHARE_TARGET_PARAM)
  const search = params.toString()
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + (search ? `?${search}` : '') + window.location.hash,
  )
  pendingRequest = readSharedImageFromCache()
  return pendingRequest
}
