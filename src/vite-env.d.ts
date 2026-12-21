/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OG_FUNCTION_URL?: string
  readonly VITE_GEMINI_API_KEY?: string
  readonly VITE_OPENAI_API_KEY?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  /** CARTO Basemaps(Voyager) API 키 — 없으면 앱이 워터마크 타일을 감지해 Esri → OpenStreetMap 으로 넘어간다 */
  readonly VITE_CARTO_API_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
