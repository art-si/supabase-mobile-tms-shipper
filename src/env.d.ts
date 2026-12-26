/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_MP_URL?: string
  readonly VITE_SUPABASE_KEY?: string
  readonly VITE_TMS_WEB_URL?: string
  readonly VITE_TMS_DEMO_WEB_URL?: string
  readonly VITE_TMS_MOBILE_URL?: string
  readonly VITE_ENABLE_DEMO?: string
  readonly VITE_ENABLE_WECHAT_PHONE_LOGIN?: string
}
