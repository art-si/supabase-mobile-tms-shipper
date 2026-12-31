import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useBusinessAuth } from '@mobile-core/business-auth'
import { workspaceAccount } from '@mobile-core/workspace-account'
import { redirectToLogin } from '@mobile-core/login-navigation'
import { fetchShipperProfile } from '@/api/shipper/shipper'
import { fetchStaffButtons, fetchStaffMenus } from '@/api/staff/staff'
import { ApiError, bindWechatPhoneCode, exchangeWechatPhoneCode, loginWithPassword, refreshToken, revokeSession, SUPABASE_URL } from '@/api/supabase'
import { clearShipmentDraft } from '@/utils/shipment-draft'
import { BUSINESS_GROUPS, workspace, type WorkspaceKey } from '@/utils/workspace'

const STAFF_KEY = 'tms-shipper-staff'

function permitsWorkspace(key: WorkspaceKey, menus: string[], buttons: string[]): boolean {
  const entry = workspace(key)
  return menus.includes(entry.menu) && (!entry.permission || buttons.includes(entry.permission))
}

export const useAuthStore = defineStore('auth', () => {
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
    },
    clear() {
      staff.value = false
      shipmentEntry.value = null
      staffMenus.value = []
      staffButtons.value = []
      if (workspaceAccount()) return
      clearShipmentDraft()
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

  const active = auth.isLoggedIn
  function guard() {
    auth.hydrate()
    if (active.value) return true
    redirectToLogin()
    return false
  }
  async function authenticated<T>(operation: (token: string) => Promise<T>, { retryUnauthorized = true } = {}) {
    if (!guard() || !auth.session.value) throw new ApiError(401, '')
    return auth.withFreshAccess(operation, retryUnauthorized)
  }
  function bindWechatPhone(code: string) {
    return authenticated(token => bindWechatPhoneCode(code, token), { retryUnauthorized: false })
  }
  function permits(key: WorkspaceKey) {
    return staff.value && permitsWorkspace(key, staffMenus.value, staffButtons.value)
  }
  const hasBusiness = computed(() => staff.value && BUSINESS_GROUPS.some(group => group.keys.some(permits)))
  const hasTransport = computed(() => permits('pending') || permits('loaded') || permits('open'))
  async function checkWorkspaceAccess(key: WorkspaceKey) {
    if (!staff.value) return permits(key)
    await loadStaffAccess(true)
    return permits(key)
  }
  // An employee can also be bound to a shipper. A directed workspace launch
  // may use employee mode only after checking that account's own server grants.
  async function enterStaffTool(key: WorkspaceKey) {
    if (!workspaceAccount() || !auth.session.value) return false
    if (staff.value) return permits(key)
    const uid = auth.session.value.user.id
    const [menus, buttons] = await authenticated(token => Promise.all([fetchStaffMenus(token), fetchStaffButtons(token)]))
    if (uid !== auth.session.value?.user.id || !permitsWorkspace(key, menus, buttons)) return false
    staffMenus.value = menus
    staffButtons.value = buttons
    shipmentEntry.value = false
    staff.value = true
    return true
  }
  async function loadStaffAccess(force = false) {
    if (!staff.value || (!force && staffMenus.value.length)) return
    const uid = auth.session.value?.user.id
    const [menus, buttons] = await authenticated(token => Promise.all([fetchStaffMenus(token), fetchStaffButtons(token)]))
    if (!staff.value || !uid || uid !== auth.session.value?.user.id) throw new ApiError(401, '')
    staffMenus.value = menus
    staffButtons.value = buttons
  }
  return { ...auth, staff, shipmentEntry, staffMenus, staffButtons, active, guard,
    hasBusiness, hasTransport, authenticated, bindWechatPhone, permits, checkWorkspaceAccess, loadStaffAccess, enterStaffTool }
})
