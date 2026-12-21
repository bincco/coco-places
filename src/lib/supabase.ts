import { createClient } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

// Vercel / .env 의 환경변수. 하나라도 비어 있으면 클라우드 동기화 없이 localStorage 전용 모드로 동작한다.
const supabaseUrl = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const supabaseAnonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()

function createSupabaseClient(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseAnonKey) return null
  try {
    return createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        // 이메일·비밀번호 전용이라 implicit 방식을 쓴다.
        // 비밀번호 찾기 메일 링크가 #access_token=...&type=recovery 로 돌아오므로,
        // 홈 화면 앱(PWA)·사파리·메일 인앱 브라우저 중 어디에서 링크를 열어도
        // localStorage 에 남은 code_verifier 없이 바로 PASSWORD_RECOVERY 이벤트가 발생한다.
        flowType: 'implicit',
      },
    })
  } catch (err) {
    console.warn('[코코플레이스] Supabase 클라이언트 생성 실패 — localStorage 모드로 동작합니다:', err)
    return null
  }
}

/** 두 환경변수가 모두 들어 있을 때만 만들어진 Supabase 클라이언트. 없으면 null */
export const supabase: SupabaseClient | null = createSupabaseClient()

/** Supabase 환경변수(VITE_SUPABASE_URL · VITE_SUPABASE_ANON_KEY)가 모두 설정돼 있는지 */
export const isSupabaseConfigured = supabase !== null
