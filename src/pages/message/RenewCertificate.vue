<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import { usePageFieldKeyboard, revealField } from '@mobile-core/form-focus'
import { isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { ApiError, userMessage } from '@/api/supabase'
import { readCertificateTarget, type CertificateTarget, type MessageCertificate } from '@/api/messages/message-links'
import { certificateTypeName, createRenewal, renewalOwners, renewalRecords, type RenewalForm } from '@/api/staff/certificate-renewal'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const target = shallowRef<CertificateTarget>()
const old = shallowRef<MessageCertificate>()
const renewal = shallowRef<MessageCertificate>()
const owners = shallowRef<{ id: string; name: string }[]>([])
const emptyForm = (): RenewalForm => ({ number: '', expires: '', issued: '', starts: '', responsible: '' })
const form = ref(emptyForm())
const initialOwner = ref('')
const busy = ref(true)
const saving = ref(false)
const error = ref('')
const denied = ref(false)
const failure = ref('')
const uncertain = ref(false)
const checked = ref(false)
const leavePrompt = ref(false)
let resolveLeave: ((answer: boolean) => void) | undefined
let revision = 0
const granted = computed(() => auth.staff && auth.staffButtons.includes('CertificateCenter:View') && auth.staffButtons.includes('CertificateCenter:Add'))
const locked = computed(() => Boolean(saving.value || uncertain.value || renewal.value || !granted.value))
const { keyboardInset, adjustPosition, fieldKeyboard } = usePageFieldKeyboard(() => !locked.value)
const expiryError = computed(() => !isIsoCalendarDate(form.value.expires) ? '请填写有效的新证到期日期' : old.value && form.value.expires <= old.value.expiresOn ? '新证有效期必须晚于原证' : '')
const numberError = computed(() => form.value.number.trim() ? '' : '请填写新证件编号')
const ownerError = computed(() => owners.value.some(row => row.id === form.value.responsible) ? '' : '请选择有效的责任人')
const dateError = (value: string) => value && !isIsoCalendarDate(value) ? '请填写有效日期' : value && form.value.expires && value > form.value.expires ? '日期不能晚于新证有效期' : ''

function setTarget(query?: Record<string, unknown>) {
  const next = readCertificateTarget(query?.id, query?.subjectType, query?.subjectId)
  if (next && target.value?.id === next.id && target.value?.subjectId === next.subjectId && target.value?.subjectType === next.subjectType) return
  revision++
  target.value = next
  form.value = emptyForm()
  old.value = renewal.value = undefined
  initialOwner.value = ''; owners.value = []; failure.value = ''; checked.value = uncertain.value = false
  void load()
}
onLoad(setTarget)
watchMobilePageQuery('/pages/message/RenewCertificate', setTarget)
watch(() => auth.session?.user.id, () => {
  revision++; busy.value = false; saving.value = false; denied.value = true
  form.value = emptyForm(); old.value = renewal.value = undefined; owners.value = []
}, { flush: 'sync' })
onScopeDispose(() => { revision++; settleLeave(false) })

async function load() {
  if (!auth.guard()) return
  const seq = ++revision
  const subject = target.value
  busy.value = true; error.value = ''; denied.value = false
  try {
    if (auth.staff) await auth.loadStaffAccess(true)
    if (seq !== revision) return
    if (!subject || !granted.value) { denied.value = true; return }
    const records = await auth.authenticated(token => renewalRecords(token, subject))
    if (seq !== revision) return
    old.value = records.original
    renewal.value = records.renewal
    if (records.renewal || ['handled', 'revoked'].includes(records.original.status)) { uncertain.value = false; return }
    const choices = await auth.authenticated(token => renewalOwners(token, subject))
    if (seq !== revision) return
    owners.value = choices
    const preferred = records.original.responsibleUserId
    initialOwner.value = choices.find(row => row.id === preferred)?.id || ''
    if (!form.value.responsible) form.value.responsible = initialOwner.value
    uncertain.value = false; failure.value = ''
  } catch (cause) {
    if (seq === revision) error.value = userMessage(cause, '暂时无法核对原证件，请重试。')
  } finally { if (seq === revision) busy.value = false }
}
async function submit() {
  if (locked.value || !old.value || !target.value) return
  checked.value = true; failure.value = ''
  const invalid = [[numberError.value, 'renew-number'], [expiryError.value, 'renew-expires'], [dateError(form.value.issued), 'renew-issued'],
    [dateError(form.value.starts), 'renew-starts'], [ownerError.value, 'renew-owner']].find(([problem]) => problem)
  if (invalid) { void revealField(invalid[1]); return }
  const seq = revision
  const original = old.value
  saving.value = true
  let sent = false
  try {
    await auth.loadStaffAccess(true)
    if (seq !== revision) return
    if (!granted.value) { denied.value = true; return }
    const result = await auth.authenticated(token => {
      if (seq !== revision) throw new ApiError(401, '')
      sent = true
      return createRenewal(token, original, form.value)
    }, { retryUnauthorized: false })
    if (seq === revision) renewal.value = result
  } catch (cause) {
    if (seq !== revision) return
    uncertain.value = sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500 || cause.code === '23505')
    failure.value = uncertain.value ? '请核对续证登记结果。' : userMessage(cause, '登记失败，请检查证件编号、有效期和责任人。')
  } finally { if (seq === revision) saving.value = false }
}
async function refreshOwners() {
  if (!target.value || locked.value) return
  const seq = revision
  const subject = target.value
  const choices = await auth.authenticated(token => renewalOwners(token, subject))
  if (seq !== revision || !granted.value) return
  owners.value = choices
  if (!choices.some(row => row.id === form.value.responsible)) form.value.responsible = ''
}
function settleLeave(answer: boolean) {
  leavePrompt.value = false
  resolveLeave?.(answer); resolveLeave = undefined
}
function confirmBack() {
  if (saving.value || leavePrompt.value) return Promise.resolve(false)
  const draft = form.value
  if (renewal.value || uncertain.value || !(draft.number || draft.expires || draft.issued || draft.starts || draft.responsible !== initialOwner.value)) return Promise.resolve(true)
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leavePrompt.value = true })
}
function back() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else uni.redirectTo({ url: '/pages/message/index' })
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName]">
    <MobileTopBar title="登记续证" capsule="always" show-back guard-system-back back-fallback="/pages/message/index" :confirm-back="confirmBack" />
    <view class="shipper-content mobile-card-stack" role="main">
      <MobileEmptyState v-if="denied" icon="lock" title="暂无此项权限" />
      <MobilePageSkeleton v-else-if="busy || error" label="正在核对原证件…" :error="error" @retry="load" />
      <template v-else-if="old">
        <view class="card shipper-card mobile-form-stack">
          <text class="section-title" role="heading" aria-level="2">{{ old.subjectLabel }} · {{ certificateTypeName(old.certificateType) }}</text>
          <text class="shipper-copy mobile-stack-item">原证有效期至 {{ old.expiresOn }}</text>
        </view>
        <template v-if="renewal">
          <MobileEmptyState icon="check" title="新证已登记" :description="'新证有效期至 ' + renewal.expiresOn" action-label="返回提醒" @action="back" />
        </template>
        <MobileEmptyState v-else-if="old.status === 'handled' || old.status === 'revoked'" icon="info" :title="old.status === 'handled' ? '此证件已处理' : '此证件已作废'" action-label="返回提醒" @action="back" />
        <template v-else>
          <view class="card shipper-card mobile-form-stack">
            <MobileField v-model="form.number" field="renew-number" label="新证件编号" placeholder="填写新证件上的编号" required :maxlength="120" :disabled="locked"
              :error="checked ? numberError : ''" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'renew-number')" />
            <MobileDateField v-model="form.expires" field="renew-expires" label="新证有效期至" required :disabled="locked" :error="checked ? expiryError : ''" @keyboard="fieldKeyboard($event, 'renew-expires')" />
            <MobileDateField v-model="form.issued" field="renew-issued" label="签发日期" :disabled="locked" :max="form.expires || undefined" :error="checked ? dateError(form.issued) : ''" @keyboard="fieldKeyboard($event, 'renew-issued')" />
            <MobileDateField v-model="form.starts" field="renew-starts" label="有效期自" :disabled="locked" :max="form.expires || undefined" :error="checked ? dateError(form.starts) : ''" @keyboard="fieldKeyboard($event, 'renew-starts')" />
            <MobileField field="renew-owner" label="责任人" required no-bottom-space :error="checked && owners.length ? ownerError : ''"
              :hint="owners.length ? '' : '暂无可选责任人，请联系管理员配置后，打开责任人列表下拉刷新。'">
              <MobileSelect v-model="form.responsible" field="renew-owner" label="责任人" placeholder="选择责任人" :disabled="locked"
                :options="owners" :reload-options="refreshOwners" empty-label="没有匹配的责任人" />
            </MobileField>
          </view>
          <text v-if="failure" class="shipper-copy" role="alert">{{ failure }}</text>
          <MobileAction v-if="uncertain" tone="primary" block @click="load">核对登记结果</MobileAction>
          <MobileAction v-else tone="primary" block :loading="saving" :disabled="locked || !owners.length" @click="submit">登记新证</MobileAction>
        </template>
      </template>
      <!-- #ifdef APP-HARMONY && VUE3-VAPOR -->
      <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      <!-- #endif -->
    </view>
    <MobileConfirmDialog v-model="leavePrompt" title="放弃未登记的续证资料？" confirm-text="放弃" cancel-text="继续填写" @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
