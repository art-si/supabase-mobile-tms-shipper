import { computed, ref, watch } from 'vue'
import { onUnload } from '@dcloudio/uni-app'
import { returnToModule } from '@mobile-core/module-route'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { staffTenant } from '@/api/finance/settlement'
import { ApiError, userMessage } from '@/api/supabase'
import { workspace } from '@/utils/workspace'
import type { Kind } from '@/utils/finance/settlement'

export function useSettlement() {
  const auth = useAuthStore()
  const { themeName, theme } = usePageTheme()
  const kind = ref<Kind>('expenses')
  const tenant = ref('')
  const saving = ref(false)
  const dirty = ref(false)
  const uploading = ref(false)
  const failure = ref('')
  const uncertain = ref(false)
  const locked = computed(() => saving.value || uploading.value || uncertain.value)
  const leaveOpen = ref(false)
  let owner = ''
  let active = true
  let resolveLeave: ((choice: boolean) => void) | undefined
  function confirmBack() {
    if (saving.value || uploading.value || leaveOpen.value) return Promise.resolve(false)
    if (!dirty.value || uncertain.value) return Promise.resolve(true)
    return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
  }
  function settleLeave(choice: boolean) {
    resolveLeave?.(choice)
    resolveLeave = undefined
  }
  onUnload(() => { active = false; settleLeave(false) })
  watch(() => auth.session?.user.id, uid => {
    if (!active || !owner || uid === owner) return
    tenant.value = ''
    active = false
    returnToModule('/pages/home/index')
  }, { flush: 'sync' })
  function permitted(action: string) {
    return auth.staff && auth.permits(kind.value) &&
      (!action || auth.staffButtons.includes(workspace(kind.value).menu + ':' + action))
  }
  async function check(action: string) {
    if (!owner) owner = auth.session?.user.id || ''
    if (!active || !owner || !auth.staff) throw new ApiError(403, '')
    await auth.loadStaffAccess(true)
    if (!active || !permitted(action)) throw new ApiError(403, '')
    const current = await auth.authenticated(token => staffTenant(token, owner))
    if (!active || owner !== auth.session?.user.id || (tenant.value && current !== tenant.value)) throw new ApiError(403, '')
    return current
  }
  async function commit(action: string, preflight: (token: string) => Promise<void>,
    write: (token: string) => Promise<unknown>, success: string, fallback: string) {
    if (locked.value) return
    saving.value = true
    failure.value = ''
    let sent = false
    try {
      await check(action)
      await auth.authenticated(preflight)
      await auth.authenticated(token => {
        if (!active || !permitted(action) || owner !== auth.session?.user.id) throw new ApiError(403, '')
        sent = true
        return write(token)
      }, { retryUnauthorized: false })
      if (!active) return
      uncertain.value = true
      dirty.value = false
      showMobileNotice({ title: success, icon: 'success' })
      returnToModule('/pages/business/index?key=' + kind.value)
    } catch (cause) {
      uncertain.value = sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500)
      failure.value = uncertain.value ? '结果未确认，请返回列表核对后再操作，避免重复提交。'
        : userMessage(cause, cause instanceof ApiError && cause.status === 409 ? '数据已变更，请返回列表刷新后重新核对。' : fallback)
    } finally {
      saving.value = false
    }
  }
  return { auth, themeName, theme, kind, tenant, dirty, uploading, saving, locked, leaveOpen, failure,
    confirmBack, settleLeave, permitted, check, commit }
}
