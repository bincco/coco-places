import type { Place, VisitLog } from '../types'

/**
 * 코코플레이스 — 사진(IndexedDB) 저장소
 *
 * localStorage 는 약 5MB 한도라 비로그인 상태에서 방문 사진·장소 사진(data:image/... data URL)을
 * 40장 넘게 저장하면 QuotaExceededError 가 난다. 그래서 사진 데이터는 IndexedDB 에 보관하고,
 * localStorage 의 장소 목록에는 가벼운 참조 키(`idb:place:<id>`, `idb:visit:<placeId>:<logId>:<index>`)만 남긴다.
 * - 앱을 열 때 `hydratePlaces` 로 IndexedDB 에서 사진을 다시 채운다(메모리에서는 늘 실제 data URL).
 * - 기존 localStorage 에 이미 들어 있던 data URL 사진은 첫 저장 때 자동으로 IndexedDB 로 옮겨진다.
 */

export const PHOTO_DB_NAME = 'coco_place_photos'
export const PHOTO_STORE_NAME = 'photos'
const DB_VERSION = 1

export const PLACE_PHOTO_REF_PREFIX = 'idb:place:'
export const VISIT_PHOTO_REF_PREFIX = 'idb:visit:'

/** 브라우저가 IndexedDB 를 열지 못할 때(사생활 보호 모드·차단 등) */
export class PhotoStoreUnavailableError extends Error {
  constructor() {
    super('IndexedDB를 사용할 수 없어요')
    this.name = 'PhotoStoreUnavailableError'
  }
}

export function isDataImageUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\//i.test(value.trim())
}

export function isPlacePhotoRef(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PLACE_PHOTO_REF_PREFIX)
}

export function isVisitPhotoRef(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(VISIT_PHOTO_REF_PREFIX)
}

export function isPhotoRef(value: unknown): value is string {
  return isPlacePhotoRef(value) || isVisitPhotoRef(value)
}

export function placePhotoRef(placeId: string): string {
  return `${PLACE_PHOTO_REF_PREFIX}${placeId}`
}

export function visitPhotoRef(placeId: string, logId: string, index: number): string {
  return `${VISIT_PHOTO_REF_PREFIX}${placeId}:${logId}:${index}`
}

/** 이미 IndexedDB 에 들어가 있는 것으로 확인한 [키, data URL] — 같은 사진을 매번 다시 쓰지 않게 한다 */
const knownPhotoValues = new Map<string, string>()

let dbPromise: Promise<IDBDatabase | null> | null = null

function openPhotoDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null)
        return
      }
      const req = indexedDB.open(PHOTO_DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const database = req.result
        if (!database.objectStoreNames.contains(PHOTO_STORE_NAME)) {
          database.createObjectStore(PHOTO_STORE_NAME)
        }
      }
      req.onsuccess = () => {
        const database = req.result
        database.onversionchange = () => {
          try {
            database.close()
          } catch {
            // 무시
          }
          dbPromise = null
        }
        resolve(database)
      }
      req.onerror = () => {
        console.warn('[코코플레이스] 사진 저장소(IndexedDB)를 열지 못했어요:', req.error)
        dbPromise = null
        resolve(null)
      }
      req.onblocked = () => {
        console.warn('[코코플레이스] 사진 저장소(IndexedDB)가 다른 창에서 사용 중이에요')
        resolve(null)
      }
    } catch (err) {
      console.warn('[코코플레이스] 사진 저장소(IndexedDB)를 열지 못했어요:', err)
      dbPromise = null
      resolve(null)
    }
  })
  return dbPromise
}

/** IndexedDB 사용 가능 여부 — 사용할 수 없으면 예전처럼 localStorage 에 직접 저장한다 */
export async function isPhotoStoreAvailable(): Promise<boolean> {
  return (await openPhotoDb()) !== null
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
  })
}

/** 여러 장의 사진을 한 트랜잭션으로 저장한다. QuotaExceededError 등은 그대로 던진다 */
export async function putPhotos(entries: Array<[string, string]>): Promise<void> {
  const pending = entries.filter(([key, value]) => knownPhotoValues.get(key) !== value)
  if (pending.length === 0) return
  const database = await openPhotoDb()
  if (!database) throw new PhotoStoreUnavailableError()
  const tx = database.transaction(PHOTO_STORE_NAME, 'readwrite')
  const done = txDone(tx)
  const store = tx.objectStore(PHOTO_STORE_NAME)
  for (const [key, value] of pending) store.put(value, key)
  await done
  for (const [key, value] of pending) knownPhotoValues.set(key, value)
}

export async function deletePhotos(keys: string[]): Promise<void> {
  if (keys.length === 0) return
  const database = await openPhotoDb()
  if (!database) return
  const tx = database.transaction(PHOTO_STORE_NAME, 'readwrite')
  const done = txDone(tx)
  const store = tx.objectStore(PHOTO_STORE_NAME)
  for (const key of keys) store.delete(key)
  await done
  for (const key of keys) knownPhotoValues.delete(key)
}

export async function getAllPhotoKeys(): Promise<string[]> {
  const database = await openPhotoDb()
  if (!database) return []
  try {
    const tx = database.transaction(PHOTO_STORE_NAME, 'readonly')
    const req = tx.objectStore(PHOTO_STORE_NAME).getAllKeys()
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB getAllKeys failed'))
    })
    return keys.filter((key): key is string => typeof key === 'string')
  } catch (err) {
    console.warn('[코코플레이스] IndexedDB 사진 키 목록을 읽지 못했어요:', err)
    return []
  }
}

async function getPhotos(keys: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  if (keys.length === 0) return found
  const database = await openPhotoDb()
  if (!database) return found
  try {
    const tx = database.transaction(PHOTO_STORE_NAME, 'readonly')
    const store = tx.objectStore(PHOTO_STORE_NAME)
    const values = await Promise.all(
      keys.map(
        (key) =>
          new Promise<unknown>((resolve, reject) => {
            const req = store.get(key)
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'))
          }),
      ),
    )
    keys.forEach((key, index) => {
      const value = values[index]
      if (typeof value === 'string' && value) found.set(key, value)
    })
  } catch (err) {
    console.warn('[코코플레이스] IndexedDB 사진을 불러오지 못했어요:', err)
  }
  return found
}

export interface PackedPlaces {
  /** localStorage 에 저장할 경량 장소 목록 — data:image 사진은 `idb:…` 참조 키로 바뀐다 */
  places: Place[]
  /** IndexedDB 에 저장할 [참조 키, data URL] 목록 */
  photos: Array<[string, string]>
}

/** 저장용으로 장소 목록을 가볍게 만든다 — data URL 사진은 참조 키로 바꾸고 실제 값은 photos 로 분리 */
export function packPlacesForStorage(places: Place[]): PackedPlaces {
  const photos: Array<[string, string]> = []
  const packed = places.map((place) => {
    let imageUrl = place.image_url ?? ''
    if (isDataImageUrl(imageUrl)) {
      const key = placePhotoRef(place.id)
      photos.push([key, imageUrl.trim()])
      imageUrl = key
    }
    let visitLogs = place.visit_logs
    if (Array.isArray(visitLogs) && visitLogs.length > 0) {
      visitLogs = visitLogs.map((log) => {
        const logPhotos = log.photos
        if (!Array.isArray(logPhotos) || logPhotos.length === 0) return log
        let changed = false
        const nextPhotos = logPhotos.map((photo, index) => {
          if (!isDataImageUrl(photo)) return photo
          changed = true
          const key = visitPhotoRef(place.id, log.id, index)
          photos.push([key, photo.trim()])
          return key
        })
        return changed ? { ...log, photos: nextPhotos } : log
      })
    }
    const next: Place = { ...place, image_url: imageUrl }
    if (Array.isArray(visitLogs)) next.visit_logs = visitLogs
    return next
  })
  return { places: packed, photos }
}

/** 장소 목록에서 IndexedDB 참조 키(`idb:…`)만 모은다 */
export function collectPhotoRefs(places: Place[]): string[] {
  const refs: string[] = []
  for (const place of places) {
    if (isPhotoRef(place.image_url)) refs.push(place.image_url.trim())
    for (const log of place.visit_logs ?? []) {
      for (const photo of log.photos ?? []) {
        if (isPhotoRef(photo)) refs.push(photo.trim())
      }
    }
  }
  return refs
}

export function placesHavePhotoRefs(places: Place[]): boolean {
  return places.some((place) => {
    if (isPhotoRef(place.image_url)) return true
    return (place.visit_logs ?? []).some((log) => (log.photos ?? []).some((photo) => isPhotoRef(photo)))
  })
}

export function placesHaveDataPhotos(places: Place[]): boolean {
  return places.some((place) => {
    if (isDataImageUrl(place.image_url)) return true
    return (place.visit_logs ?? []).some((log) => (log.photos ?? []).some((photo) => isDataImageUrl(photo)))
  })
}

/** localStorage 에서 읽은 참조 키(`idb:…`)를 IndexedDB 의 실제 data URL 로 되돌린다 */
export async function hydratePlaces(places: Place[]): Promise<Place[]> {
  const refs = collectPhotoRefs(places)
  if (refs.length === 0) return places
  const found = await getPhotos(refs)
  found.forEach((value, key) => knownPhotoValues.set(key, value))
  return places.map((place) => {
    let imageUrl = place.image_url
    if (isPhotoRef(imageUrl)) imageUrl = found.get(imageUrl.trim()) ?? ''
    let visitLogs = place.visit_logs
    if (Array.isArray(visitLogs) && visitLogs.length > 0) {
      visitLogs = visitLogs.map((log) => {
        if (!Array.isArray(log.photos) || log.photos.length === 0) return log
        const nextPhotos = log.photos
          .map((photo) => (isPhotoRef(photo) ? found.get(photo.trim()) ?? '' : photo))
          .filter((photo) => photo.length > 0)
        const next: VisitLog = { ...log }
        if (nextPhotos.length > 0) next.photos = nextPhotos
        else delete next.photos
        return next
      })
    }
    const next: Place = { ...place, image_url: imageUrl }
    if (Array.isArray(visitLogs)) next.visit_logs = visitLogs
    return next
  })
}
