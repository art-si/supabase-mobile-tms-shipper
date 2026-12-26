<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { localIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import { returnToModule } from '@mobile-core/module-route'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource } from '@/composables/useShipper'
import { ApiError, userMessage } from '@/api/supabase'
import { isSetupKey, workspace, type SetupKey } from '@/utils/workspace'
import { loadSetup, prepareSetup, saveSetup, validateSetup } from '@/api/finance-setup'
import FinanceChoice from './FinanceChoice.vue'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const key = ref<SetupKey>()
const title = computed(() => key.value === 'qaOpening' ? '零期初' : key.value ? '新增' + workspace(key.value).title : '财务基础资料')
const form = ref({ code: '', name: '', entity: '', date: localIsoCalendarDate(Date.now()), target: '', bank: '', account: '' })
const open = ref(false)
const leaveOpen = ref(false)
const saving = ref(false)
const uncertain = ref(false)
const failure = ref('')
const dirty = ref(false)
const locked = computed(() => open.value || saving.value || uncertain.value)
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => !locked.value)
let active = true
let owner = ''
let newBalanceId = ''
let resolveLeave: ((answer: boolean) => void) | undefined
function confirmBack() {
  if (saving.value || leaveOpen.value || open.value) return Promise.resolve(false)
  if (!dirty.value || uncertain.value) return Promise.resolve(true)
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
}
function settleLeave(answer: boolean) { resolveLeave?.(answer); resolveLeave = undefined }
onUnload(() => { active = false; settleLeave(false) })

function guard() {
  const kind = key.value
  if (!active || !owner || !auth.staff || auth.demo || auth.session?.user.id !== owner ||
    !kind || !auth.permits(kind)) throw new ApiError(403, '')
  return kind
}
async function context() {
  const scope = await auth.loadStaffAccess(true)
  const kind = guard()
  if (!scope || scope.owner !== owner) throw new ApiError(403, '')
  const applicant = auth.permits('loan') && auth.staffButtons.includes('FinanceLoanApplication:Add') ? 'travel_loan'
    : auth.permits('reimbursement') && auth.staffButtons.includes('FinanceExpenseReimbursement:Add') ? 'expense_reimbursement' : ''
  const result = await auth.authenticated(token => loadSetup(token, scope, kind, applicant, newBalanceId))
  guard()
  return result
}
const { data, error, load, reset } = usePageResource(context, '无法加载基础资料，请稍后重试。')
onLoad(query => {
  if (!auth.guard()) return
  owner = auth.session?.user.id || ''
  if (isSetupKey(query?.key)) key.value = query.key
  void load()
})
watch(() => auth.session?.user.id, () => {
  if (!owner) return
  reset()
  open.value = false
  if (active) returnToModule('/pages/home/index')
}, { flush: 'sync' })
watch(form, () => {
  if (!locked.value) { dirty.value = true; failure.value = '' }
}, { deep: true, flush: 'sync' })
const opening = computed(() => data.value?.opening)
const actionTitle = computed(() => {
  if (!opening.value) return title.value
  return { subject: '新增测试科目', balance: '录入零期初', confirm: '确认零期初' }[opening.value.step]
})
const note = computed(() => {
  if (key.value === 'qaCustomer') return '仅新增一条启用的测试客户档案，不填写真实联系信息。'
  if (opening.value) return {
    subject: '第 1 步，共 3 步。新增资产类借方科目，不启用辅助核算。下一步需单独确认。',
    balance: '第 2 步，共 3 步。仅录入这一条零余额，借方、贷方和本年累计均为 0 元。',
    confirm: '第 3 步，共 3 步。确认后将锁定该年度期初余额。请核对账套和年度。'
  }[opening.value.step]
  if (key.value === 'accountSet') return '启用人民币账套，系统生成会计期间。首个账套将设为默认。'
  if (key.value === 'fundAccount') return '启用人民币银行账户，期初余额为 0 元，不开通网银。'
  return '设为员工默认人民币收款账户，仅限本人使用。已有默认账户时无法新增。'
})
const target = computed(() => data.value?.options.find(item => item.id === form.value.target))
const confirmation = computed(() => {
  const d = form.value
  if (opening.value) return [data.value?.label, opening.value.accountSetName, opening.value.fiscalYear + ' 年',
    '9999 · 界面验收零期初', note.value].join('\n')
  if (key.value === 'qaCustomer') return [data.value?.label, data.value?.customerRule?.automatic
    ? '客户编码将在保存后自动生成' : d.code.trim().toUpperCase(), d.name.trim(), note.value].join('\n')
  return [data.value?.label, target.value?.name, d.code.trim().toUpperCase(), d.name.trim(),
    key.value === 'accountSet' ? d.entity.trim() + ' · ' + d.date : d.bank.trim() + ' · 尾号 ' + d.account.trim().slice(-4),
    note.value].filter(Boolean).join(' · ')
})
function prepare() {
  if (locked.value || !data.value) return
  failure.value = validateSetup(data.value, form.value)
  if (!failure.value) open.value = true
}
async function submit() {
  const initial = data.value
  if (!open.value || saving.value || uncertain.value || !initial) return
  saving.value = true
  let sent = false
  try {
    const draft = { ...form.value }
    const fresh = await context()
    const action = await auth.authenticated(token => prepareSetup(token, initial, fresh, draft))
    const result = await auth.authenticated(token => {
      guard()
      sent = true
      return saveSetup(token, action)
    }, { retryUnauthorized: false })
    if (!active) return
    dirty.value = false
    if (action.kind === 'qaOpening' && action.opening.step !== 'confirm') {
      newBalanceId = result || ''
      open.value = false
      showMobileNotice({ title: action.opening.step === 'subject' ? '测试科目已新增' : '已录入零期初', icon: 'success' })
      reset()
      await load()
      return
    }
    uncertain.value = true
    showMobileNotice({ title: key.value === 'qaOpening' ? '已确认零期初'
      : key.value === 'qaCustomer' ? '客户已新增 · ' + result : '已' + title.value, icon: 'success' })
    returnToModule('/pages/home/index')
  } catch (cause) {
    uncertain.value = sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500)
    failure.value = uncertain.value ? '结果暂未确认，请先在 Web 版核对，避免重复新增。'
      : cause instanceof ApiError && cause.code === '23505' ? '资料已存在，请核对编码、账号或员工默认账户。'
        : userMessage(cause, '新增失败，请核对资料和当前授权后重试。')
  } finally {
    saving.value = false
    open.value = false
  }
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <MobileTopBar capsule="always" :title="title" show-back guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <TmsPageSkeleton v-if="!data" :error="error" @retry="load" />
      <template v-else>
        <text class="section-title">{{ data.label }}</text>
        <text class="shipper-copy">仅用于测试租户联调。请填写模拟资料，不会发起转账。</text>
        <MobileEmptyState v-if="(key === 'fundAccount' || key === 'payee') && !data.options.length" icon="document"
          :title="key === 'fundAccount' ? '暂无启用的账套' : '暂无可选员工'"
          :description="key === 'fundAccount' ? '请先新增并启用账套。' : '请核对员工绑定、在职状态和申请权限。'" />
        <template v-else>
          <MobileGlassCard>
            <view v-if="opening" class="shipper-stack">
              <text class="mobile-row__label">{{ opening.accountSetName }} · {{ opening.fiscalYear }} 年</text>
              <text class="shipper-copy">科目 9999 · 界面验收零期初</text>
              <text v-if="opening.step !== 'subject'" class="mobile-row__label">借方 ¥0.00　贷方 ¥0.00</text>
            </view>
            <view v-else-if="key === 'qaCustomer'" class="shipper-stack">
              <text v-if="data.customerRule?.automatic" class="shipper-copy">客户编码将在保存后自动生成。</text>
              <MobileField v-else v-model="form.code" field="code" label="客户编码" required placeholder="以 QA_ 开头" :maxlength="30"
                :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'code')" />
              <MobileField v-model="form.name" field="name" label="客户名称" required placeholder="以「界面验收」开头" :maxlength="64"
                :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'name')" />
            </view>
            <view v-else class="shipper-stack">
              <FinanceChoice v-if="key !== 'accountSet'" v-model="form.target" field="target" :label="key === 'payee' ? '收款员工' : '所属账套'"
                :options="data.options" required :disabled="locked" />
              <template v-if="key !== 'payee'">
                <MobileField v-model="form.code" field="code" :label="key === 'accountSet' ? '账套编码' : '账户编码'" required
                  placeholder="2 至 30 位编码" hint="可使用字母、数字、下划线和短横线。" :maxlength="30" :disabled="locked"
                  :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'code')" />
                <MobileField v-model="form.name" field="name" :label="key === 'accountSet' ? '账套名称' : '账户名称'" required
                  :placeholder="key === 'accountSet' ? '输入测试账套名称' : '以「界面验收」开头'" :disabled="locked"
                  :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'name')" />
              </template>
              <template v-if="key === 'accountSet'">
                <MobileField v-model="form.entity" field="entity" label="法人主体" required placeholder="输入模拟企业名称" :disabled="locked"
                  :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'entity')" />
                <MobileDateField v-model="form.date" field="date" label="启用日期" required :disabled="locked"
                  @keyboard="fieldKeyboard($event, 'date')" />
              </template>
              <template v-else>
                <MobileField v-model="form.bank" field="bank" label="开户银行" required placeholder="填写模拟银行名称"
                  hint="名称须包含「不可用于实际付款」。" :disabled="locked"
                  :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'bank')" />
                <MobileField v-model="form.account" field="account" :label="key === 'payee' ? '收款账号' : '资金账号'" required
                  :placeholder="key === 'payee' ? '以 TEST-FMS- 开头' : '以 QA 或 TEST 开头'" :disabled="locked"
                  :maxlength="64" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'account')" />
              </template>
            </view>
          </MobileGlassCard>
          <text class="shipper-copy">{{ note }}</text>
          <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
          <MobileAction tone="primary" block :disabled="locked" :loading="saving" @click="prepare">{{ actionTitle }}</MobileAction>
        </template>
        <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      </template>
    </view>
    <MobileConfirmDialog v-model="open" :title="actionTitle + '？'" :message="confirmation" :confirm-text="opening ? '确认' : '确认新增'"
      :busy="saving" :destructive="false" keep-open-on-confirm @confirm="submit" />
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的内容？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
