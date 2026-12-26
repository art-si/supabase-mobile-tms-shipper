import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useBusinessAuth } from '@mobile-core/business-auth'
import { workspaceAccount } from '@mobile-core/workspace-account'
import { redirectToLogin } from '@mobile-core/login-navigation'
import { fetchShipperProfile } from '@/api/shipper'
import { fetchStaffButtons, fetchStaffMenus } from '@/api/staff'
import { setupScope } from '@/api/finance-setup-scope'
import { ApiError, bindWechatPhoneCode, demoEnabled, exchangeWechatPhoneCode, loginWithPassword, refreshToken, revokeSession, SUPABASE_URL } from '@/api/supabase'
import { clearShipmentDraft } from '@/utils/shipment-draft'
import { BUSINESS_GROUPS, isSetupKey, setupKeys, workspace, type WorkspaceKey } from '@/utils/workspace'

const DEMO_KEY = 'tms-shipper-demo'
const STAFF_KEY = 'tms-shipper-staff'

function permitsWorkspace(key: WorkspaceKey, menus: string[], buttons: string[]): boolean {
  const entry = workspace(key)
  if (key === 'qaCustomer' && !permitsWorkspace('receivable', menus, buttons)) return false
  if (key === 'qaOpening' && (!menus.includes('FinanceAccountingSubject') || !menus.includes('FinanceAccountSet') ||
    !buttons.includes('FinanceAccountSet:View') || !buttons.includes('FinanceAccountingSubject:Add') ||
    !buttons.includes('FinanceOpeningBalance:Confirm'))) return false
  return menus.includes(entry.menu) && (!entry.permission || buttons.includes(entry.permission))
    && (!isSetupKey(key) || buttons.includes(entry.menu + ':Add'))
}

async function setupAccess(token: string, menus: string[], buttons: string[], owner?: string) {
  if (!setupKeys.some(key => permitsWorkspace(key, menus, buttons))) return null
  // A failed tenant lookup should only hide the optional QA actions.
  return setupScope(token, owner).catch(() => null)
}

export const useAuthStore = defineStore('auth', () => {
  const demo = ref(false)
  const staff = ref(false)
  const shipmentEntry = ref<boolean | null>(null)
  const staffMenus = ref<string[]>([])
  const staffButtons = ref<string[]>([])
  const setupOwner = ref('')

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
      setupOwner.value = ''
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
          setupOwner.value = ''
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
        const scope = await setupAccess(token, menus, buttons)
        return () => {
          setupOwner.value = scope?.owner || ''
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
    if (isSetupKey(key) && (!staff.value || demo.value || !setupOwner.value || auth.session.value?.user.id !== setupOwner.value)) return false
    return demo.value || staff.value && permitsWorkspace(key, staffMenus.value, staffButtons.value)
  }
  const hasBusiness = computed(() => staff.value && BUSINESS_GROUPS.some(group => group.keys.some(permits)))
  const hasTransport = computed(() => permits('pending') || permits('loaded') || permits('open'))
  async function checkWorkspaceAccess(key: WorkspaceKey) {
    if (demo.value || !staff.value) return permits(key)
    await loadStaffAccess(true)
    return permits(key)
  }
  async function loadStaffAccess(force = false) {
    if (!staff.value || (!force && staffMenus.value.length)) return
    const uid = auth.session.value?.user.id
    const { menus, buttons, scope } = await authenticated(async token => {
      const [menus, buttons] = await Promise.all([fetchStaffMenus(token), fetchStaffButtons(token)])
      return { menus, buttons, scope: await setupAccess(token, menus, buttons, uid) }
    })
    if (!staff.value || !uid || uid !== auth.session.value?.user.id) throw new ApiError(401, '')
    setupOwner.value = scope?.owner || ''
    staffMenus.value = menus
    staffButtons.value = buttons
    return scope
  }
  return { ...auth, demo, staff, shipmentEntry, staffMenus, staffButtons, active, guard, startDemo,
    hasBusiness, hasTransport, authenticated, bindWechatPhone, permits, checkWorkspaceAccess, loadStaffAccess }
})
