/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OG_FUNCTION_URL?: string
  readonly VITE_GEMINI_API_KEY?: string
  readonly VITE_OPENAI_API_KEY?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  /** CARTO Basemaps(Voyager) API 키 — 없으면 앱이 워터마크 타일을 감지해 Esri → OpenStreetMap 으로 넘어간다 */
  readonly VITE_CARTO_API_KEY?: string
  /** 카카오맵 JavaScript 키 — 있으면 카카오맵 SDK 로 포토맵을 띄우고, 없거나 실패하면 Leaflet/CARTO 로 폴백 */
  readonly VITE_KAKAO_JS_KEY?: string
  /** 웹 푸시 VAPID 공개키 — 없으면 /api/push-config 에서 받아 온다 (비밀키는 서버 전용) */
  readonly VITE_VAPID_PUBLIC_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
