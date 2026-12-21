import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useBusinessAuth } from '@mobile-core/business-auth'
import { workspaceAccount } from '@mobile-core/workspace-account'
import { redirectToLogin } from '@mobile-core/login-navigation'
import { fetchShipperProfile } from '@/api/shipper'
import { fetchStaffButtons, fetchStaffMenus } from '@/api/staff'
import { ApiError, bindWechatPhoneCode, demoEnabled, exchangeWechatPhoneCode, loginWithPassword, refreshToken, revokeSession, SUPABASE_URL } from '@/api/supabase'
import { clearShipmentDraft } from '@/utils/shipment-draft'
import { workspace, type WorkspaceKey } from '@/utils/workspace'

const DEMO_KEY = 'tms-shipper-demo'
const STAFF_KEY = 'tms-shipper-staff'

function permitsWorkspace(key: WorkspaceKey, menus: string[], buttons: string[]) {
  const entry = workspace(key)
  return menus.includes(entry.menu) && (!entry.permission || buttons.includes(entry.permission))
}

const fetchStaffAccess = (token: string) => Promise.all([fetchStaffMenus(token), fetchStaffButtons(token)])

export const useAuthStore = defineStore('auth', () => {
  const demo = ref(false)
  const staff = ref(false)
  const shipmentEntry = ref<boolean | null>(null)
  const staffMenus = ref<string[]>([])
  const staffButtons = ref<string[]>([])

  const auth = useBusinessAuth({
    app: 'tms-shipper',
    api: SUPABASE_URL,
    storageKey: 'tms-shipper-session',
    password: loginWithPassword,
    phone: exchangeWechatPhoneCode,
    refresh: refreshToken,
    revoke: revokeSession,
    onHydrate(signedIn) {
      staff.value = signedIn && uni.getStorageSync(STAFF_KEY) === true
      demo.value = demoEnabled && !signedIn && uni.getStorageSync(DEMO_KEY) === true
    },
    clear() {
      demo.value = staff.value = false
      shipmentEntry.value = null
      staffMenus.value = []
      staffButtons.value = []
      if (workspaceAccount()) return
      clearShipmentDraft()
      uni.removeStorageSync(DEMO_KEY)
      uni.removeStorageSync(STAFF_KEY)
    },
    async verify(token) {
      try {
        const profile = await fetchShipperProfile(token)
        return () => {
          staff.value = false
          staffMenus.value = []
          staffButtons.value = []
          shipmentEntry.value = profile.canCreate === true
        }
      } catch (cause) {
        if (!(cause instanceof ApiError) || !['SHIPPER_NOT_BOUND', 'NOT_FOUND'].includes(cause.code)) throw cause
        const menus = await fetchStaffMenus(token)
        if (!menus.length) throw cause
        const buttons = await fetchStaffButtons(token)
        return () => {
          staff.value = true
          shipmentEntry.value = false
          staffMenus.value = menus
          staffButtons.value = buttons
          if (!workspaceAccount()) uni.setStorageSync(STAFF_KEY, true)
        }
      }
    }
  })

  const active = computed(() => demo.value || auth.isLoggedIn.value)
  function guard() {
    auth.hydrate()
    if (active.value) return true
    redirectToLogin()
    return false
  }
  function startDemo() {
    if (!demoEnabled) return
    auth.clearSession()
    demo.value = true
    uni.setStorageSync(DEMO_KEY, true)
  }
  async function authenticated<T>(operation: (token: string) => Promise<T>, { retryUnauthorized = true } = {}) {
    if (!guard() || !auth.session.value) throw new ApiError(401, '')
    return auth.withFreshAccess(operation, retryUnauthorized)
  }
  function bindWechatPhone(code: string) {
    return authenticated(token => bindWechatPhoneCode(code, token), { retryUnauthorized: false })
  }
  function permits(key: WorkspaceKey) {
    return demo.value || staff.value && permitsWorkspace(key, staffMenus.value, staffButtons.value)
  }
  async function checkWorkspaceAccess(key: WorkspaceKey) {
    if (demo.value || !staff.value) return permits(key)
    const [menus, buttons] = await authenticated(fetchStaffAccess)
    return staff.value && permitsWorkspace(key, menus, buttons)
  }
  async function loadStaffAccess() {
    if (!staff.value || staffMenus.value.length) return
    const [menus, buttons] = await authenticated(fetchStaffAccess)
    if (staff.value) {
      staffMenus.value = menus
      staffButtons.value = buttons
    }
  }
  return { ...auth, demo, staff, shipmentEntry, staffMenus, staffButtons, active, guard, startDemo,
    authenticated, bindWechatPhone, permits, checkWorkspaceAccess, loadStaffAccess }
})
