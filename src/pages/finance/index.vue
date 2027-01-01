<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { localIsoCalendarDate, isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import { createRecordId } from '@mobile-core/record-id'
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
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource } from '@/composables/useShipper'
import { ApiError, userMessage } from '@/api/supabase'
import { object, rows } from '@/api/business'
import { cashRequest, checkArMatch, currentDocument, draftRequest, execute, financeOptions, financeTenant, matchesFor, matchRequest, receiptFunds } from '@/api/finance/finance'
import { cents, compatible, field, financeActions, initial, isAr, isFinance, isPayment, lineOptions, missingRequiredFunds,
  money, newDraft, newLine, option, refundable, validateMatch, value, type Allocation, type Choices, type FinanceKey, type FinanceRoute, type Matches } from '@/utils/finance/finance'
import { testPaymentRecord, testPaymentReference } from '@/utils/finance/expense'
import { validateDraft } from '@/utils/finance/finance-validation'
import FinanceDraft from './modules/FinanceDraft.vue'
import FinanceChoice from './modules/FinanceChoice.vue'
import RecordPicker from '@/components/business/records/RecordPicker/index.vue'
import { option as settlementOption } from '@/api/finance/settlement'
import type { Option } from '@/utils/finance/settlement'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const today = localIsoCalendarDate(Date.now())
const draft = ref(newDraft(today))
const original = ref<Option[]>([])
let receiptId = ''
watch(original, ([selected]) => {
  draft.value.lines[0].source = selected?.id || ''
  draft.value.lines[0].amount = ''
  draft.value.currency = value(selected?.row || {}, 'currency_code') || 'CNY'
}, { flush: 'sync' })
const allocation = ref<Allocation>({ source: '', target: '', amount: '', scheme: '', date: today, reason: '' })
const requestId = createRecordId()
const task = ref<FinanceRoute>()
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => task.value?.action === 'writeoff' || task.value?.key === 'refund')
const saving = ref(false)
const uncertain = ref(false)
const failure = ref('')
const open = ref(false)
const leaveOpen = ref(false)
const dirty = ref(false)
const locked = computed(() => saving.value || uncertain.value)
const creating = computed(() => task.value?.action === 'create')
const matching = computed(() => task.value?.action === 'writeoff')
const accountOnly = computed(() => task.value?.action === 'accounts')
const pushing = computed(() => task.value?.action === 'push')
const receiving = computed(() => !!task.value && isAr(task.value.key))
const submitLabel = computed(() => creating.value ? '保存草稿' : accountOnly.value ? '保存账户' : matching.value ? '确认核销' : task.value?.label || '')
let active = true
let owner = ''
let key: FinanceKey
let action = ''
let id = ''
let resolveLeave: ((answer: boolean) => void) | undefined
function confirmBack() {
  if (saving.value || leaveOpen.value || open.value) return Promise.resolve(false)
  if (!dirty.value || uncertain.value) return Promise.resolve(true)
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
}
function settleLeave(answer: boolean) { resolveLeave?.(answer); resolveLeave = undefined }
onUnload(() => { active = false; settleLeave(false) })

function guard() {
  if (!active || !owner || !auth.staff || auth.session?.user.id !== owner || !isFinance(key) || !auth.permits(key)) throw new ApiError(403, '')
}
async function context() {
  if (!active || !owner || !auth.staff || !isFinance(key) || auth.session?.user.id !== owner || (action === 'create') === !!id) throw new ApiError(403, '')
  await auth.loadStaffAccess(true)
  guard()
  const doc = id ? await auth.authenticated(token => currentDocument(token, key, id)) : undefined
  if (doc && (testPaymentRecord(doc) || (Array.isArray(doc.lines) && rows(doc.lines).some(testPaymentRecord)))) throw new ApiError(403, '')
  const permitted = financeActions(key, auth.staffButtons, doc).find(item => item.action === action)
  if (!permitted || (action === 'push' && !auth.permits('payment'))) throw new ApiError(403, '')
  if (key === 'refund' && action === 'create' && !auth.permits('receipt')) throw new ApiError(403, '')
  const tenant = doc ? value(doc, 'tenant_id') : await auth.authenticated(token => financeTenant(token, owner))
  guard()
  return { doc: doc || {}, tenant, permitted }
}

async function availableOptions(token: string, tenant: string, date: string) {
  const options = await financeOptions(token, tenant, key, date)
  for (const group of ['bank', 'fund', 'payable']) {
    if (options[group]) options[group] = options[group].filter(item => !testPaymentRecord(item))
  }
  return options
}

function maskOptions(options: Choices) {
  // Only masked bank details go through the mini-program's view bridge.
  return options.bank ? { ...options, bank: options.bank.map(bank => ({ id: bank.id,
    supplier_id: field(bank, 'supplier_id'), bank_account: value(bank, 'bank_account').slice(-4),
    account_name: field(bank, 'account_name'), bank_name: field(bank, 'bank_name'), currency_code: field(bank, 'currency_code') })) } : options
}

const { data, load, error, reset } = usePageResource(async () => {
  const { doc, tenant, permitted } = await context()
  let options: Choices = {}
  let matches: Matches | undefined
  const book = value(doc, 'account_set_id')
  const summary: string[] = []
  const currency = value(doc, 'currency_code')
  const lines = Array.isArray(doc.lines) ? rows(doc.lines) : []
  if (key === 'refund' && action === 'create') {
    if (receiptId) {
      const receipt = await auth.authenticated(token => currentDocument(token, 'receipt', receiptId))
      if (!refundable(receipt, tenant) || testPaymentRecord(receipt)) throw new ApiError(409, '')
      original.value = [settlementOption('receipt', receipt)]
    }
  } else if (action === 'create' || action === 'accounts') {
    options = await auth.authenticated(token => availableOptions(token, tenant, today))
    const model = newDraft(today)
    if (isAr(key) && !option(options.method, model.method)) model.method = initial(options.method)
    model.organization = initial(options.organization)
    model.type = initial(options.type || [])
    model.currency = currency || (option(options.currency, 'CNY') ? 'CNY' : initial(options.currency))
    if (isPayment(key)) {
      model.lines[0].method = initial(options.method)
      model.lines[0].purpose = initial(lineOptions(options, model.lines[0], model.currency).purposes)
    }
    if (action === 'accounts') {
      if (!lines.length) throw new ApiError(409, '')
      model.lines = lines.map(row => ({ ...newLine(), amount: value(row, 'amount'), method: value(row, 'settlement_method_id'),
        fund: value(row, 'fund_account_id'), reference: value(row, 'bank_reference') }))
    }
    draft.value = model
  } else if (action === 'writeoff') {
    matches = await auth.authenticated(token => matchesFor(token, key, doc))
    if (matches.source.length === 1) allocation.value.source = matches.source[0].id
    if (matches.schemes.length === 1) allocation.value.scheme = matches.schemes[0].id
  }
  if (key === 'refund' && id) {
    summary.push('原收款单　' + value(doc, 'source_no'), '退款原因　' + value(doc, 'remark'))
  }
  if (action === 'confirm' && key === 'receipt') {
    const funds = await auth.authenticated(token => receiptFunds(token, tenant, !!value(doc, 'supplier_id')))
    const fund = option(funds, value(doc, 'fund_account_id'))
    if (!fund || testPaymentRecord(fund) || !value(fund, 'name')) throw new ApiError(409, '', '该收款账户不可用，请核对账户及所属账套。')
    summary.push('收款账户　' + value(fund, 'name'))
    if (value(doc, 'bank_reference')) summary.push('银行流水号　' + value(doc, 'bank_reference'))
    if (lines.some(r => field(r, 'financial_line_id'))) summary.push('已关联的应收明细将随到账一并核销。')
  }
  if (isPayment(key) && id && action !== 'writeoff') {
    if (!lines.length || lines.some(r => !cents(r.amount))) throw new ApiError(409, '')
    for (const row of lines) {
      const amount = action === 'push' ? field(row, 'unassigned_amount') : row.amount
      const payee = value(row, 'payee_supplier_name') || value(row, 'supplier_name')
      const ownParty = value(doc, 'counterparty_name') || value(doc, 'supplier_name')
      const split = lines.length > 1 || action === 'accounts'
      const detail = [split || payee !== ownParty ? payee : '', split ? money(cents(amount), currency) : '',
        value(row, 'settlement_method_name'), value(row, 'fund_account_name'),
        value(row, 'bank_account') && '收款尾号 ' + value(row, 'bank_account').slice(-4)].filter(Boolean).join(' · ')
      if (detail) summary.push(detail)
    }
    if (action === 'confirm' && lines.some(row => field(row, 'payable_id'))) {
      summary.push('关联的应付单符合自动核销方案时，将随付款一并核销。')
    }
  }
  const actual = action === 'push' ? lines.reduce((sum, r) => sum + cents(field(r, 'unassigned_amount')), 0) : cents(doc.amount)
  guard()
  task.value = { ...permitted, key, id }
  const viewOptions = maskOptions(options)
  return { doc, tenant, book, options, viewOptions, matches, actual, currency, summary,
    number: value(doc, 'document_no') || value(doc, 'receipt_no') || value(doc, 'refund_no'), date: value(doc, 'business_date'),
    party: value(doc, 'counterparty_name') || value(doc, 'supplier_name') || value(doc, 'customer_name') }
}, '单据或财务资料暂不可用，请核对单据状态后重试。')

// A picker refresh must not reinitialise the draft or silently change a selected payment account.
let refreshVersion = 0
async function reloadFinanceOptions() {
  const current = data.value
  if (!current || locked.value || open.value) return
  const version = ++refreshVersion
  const date = draft.value.date
  const { doc, tenant } = await context()
  if (tenant !== current.tenant || JSON.stringify(doc) !== JSON.stringify(current.doc)) throw new ApiError(409, '')
  const fresh = current.matches
    ? { matches: await auth.authenticated(token => matchesFor(token, key, doc)) }
    : { options: await auth.authenticated(token => availableOptions(token, tenant, date)) }
  guard()
  if (version !== refreshVersion || current !== data.value || locked.value || open.value || date !== draft.value.date) return
  if (fresh.options) {
    if (creating.value && JSON.stringify(draftRequest(key, tenant, draft.value, fresh.options, requestId)) !==
        JSON.stringify(draftRequest(key, tenant, draft.value, current.options, requestId))) throw new ApiError(409, '')
    data.value = { ...current, options: fresh.options, viewOptions: maskOptions(fresh.options) }
  } else {
    data.value = { ...current, matches: fresh.matches }
  }
}
provide('reloadFinanceOptions', reloadFinanceOptions)
const refreshingMatches = ref(false)
const matchError = ref('')
async function refreshMatches() {
  if (!data.value?.matches || refreshingMatches.value || locked.value || open.value) return
  refreshingMatches.value = true
  matchError.value = ''
  try {
    await reloadFinanceOptions()
  } catch (cause) {
    matchError.value = userMessage(cause, '核销记录未更新，请重试或返回列表核对。')
  } finally {
    refreshingMatches.value = false
  }
}

const source = computed(() => data.value?.matches?.source.find(row => row.id === allocation.value.source))
const targets = computed(() => {
  const anchor = source.value
  return anchor ? data.value?.matches?.target.filter(row => compatible(anchor, row)) || [] : []
})
const target = computed(() => targets.value.find(row => row.id === allocation.value.target))
const maxAmount = computed(() => Math.min(source.value?.available || 0, target.value?.available || 0))
const canMatch = computed(() => !!data.value?.matches?.source.length && !!data.value.matches.target.length &&
  (receiving.value || !!data.value.matches.schemes.length))
const fee = computed(() => creating.value ? cents(draft.value.fee) : cents(object(data.value?.doc.details).fee))
const amount = computed(() => {
  const amount = creating.value ? draft.value.lines.reduce((sum, row) => sum + cents(row.amount), 0)
    : matching.value ? cents(allocation.value.amount) : data.value?.actual || 0
  return money(amount, creating.value ? draft.value.currency : data.value?.currency || '')
})
const note = computed(() => {
  if (task.value?.key === 'refund') {
    if (creating.value) return '退款草稿会占用可退余额。保存后请在退款单列表中提交审批。'
    if (task.value.action === 'pay') return '请在实际退款后登记，系统将冲回原收款流水，不会向银行发起转账。'
    return '退款付款申请需单独审核。审核通过后，回到退款单登记实际付款。'
  }
  if (matching.value) return '核销会减少双方的可用余额。请核对单据和金额。'
  if (pushing.value) return '按未下推的核准额度生成付款草稿，保存后在付款单列表中继续办理。'
  if (creating.value || accountOnly.value) return '草稿保存后，可在单据列表中核对并提交审批。'
  return receiving.value ? '确认前请核实款项已经到账。系统将登记收款流水。' : '请在实际付款后登记资金流水。此操作不会向银行发起转账。'
})
const confirmation = computed(() => [data.value?.number, data.value?.party, amount.value,
  fee.value ? '另计手续费 ' + money(fee.value, data.value?.currency || '') : '',
  matching.value ? '对方单据 ' + target.value?.name : '', note.value].filter(Boolean).join(' · '))
watch(() => allocation.value.source, () => { allocation.value.target = ''; allocation.value.amount = '' })
watch(() => allocation.value.target, () => { allocation.value.amount = maxAmount.value ? (maxAmount.value / 100).toFixed(2) : '' })
watch([draft, allocation], () => {
  if (data.value && !locked.value) { dirty.value = true; failure.value = '' }
}, { deep: true, flush: 'sync' })
watch(() => auth.session?.user.id, () => {
  reset()
  task.value = undefined
  if (active) returnToModule('/pages/home/index')
}, { flush: 'sync' })
onLoad(query => {
  if (!auth.guard()) return
  owner = auth.session?.user.id || ''
  if (!query?.demo && isFinance(query?.key)) key = query.key
  id = String(query?.id || '')
  receiptId = String(query?.receipt || '')
  action = String(query?.action || '')
  void load()
})

function validateEntry(route: FinanceRoute, options: Choices, book: string) {
  if (route.key === 'refund') {
    const receipt = original.value[0]
    if (!receipt || !refundable(receipt.row, data.value?.tenant || '')) return '请选择有可退余额的已确认收款单。'
    const amount = cents(draft.value.lines[0].amount)
    if (!amount || amount > cents(field(receipt.row, 'refundable_amount'))) return '退款金额须大于零且不超过可退余额，最多保留两位小数。'
    if (!isIsoCalendarDate(draft.value.date)) return '请核对退款日期。'
    return draft.value.reason.trim() ? '' : '请填写退款原因。'
  }
  if (testPaymentReference(draft.value.reference) || draft.value.lines.some(line => testPaymentReference(line.reference))) {
    return '请填写实际银行流水号。'
  }
  return validateDraft(route, draft.value, options, book)
}

function validate() {
  const current = data.value
  if (!current || !task.value) return '请先刷新资料。'
  if (current.matches) {
    if (!isIsoCalendarDate(allocation.value.date)) return '请选择核销日期。'
    return validateMatch(current.matches, allocation.value, receiving.value)
  }
  if (creating.value || accountOnly.value) {
    return validateEntry(task.value, current.options, current.book)
  }
  if (!current.actual) return '单据无可处理金额，请返回列表核对。'
  return ''
}
const missingFunds = computed(() => !!data.value && !!task.value &&
  missingRequiredFunds(task.value, data.value.viewOptions, draft.value, data.value.book))
function prepare() {
  if (locked.value || open.value || missingFunds.value) return
  failure.value = validate()
  if (failure.value) return
  if (creating.value || accountOnly.value) void submit()
  else open.value = true
}
async function submit() {
  const route = task.value
  const initialData = data.value
  if (locked.value || !initialData || !route) return
  saving.value = true
  let sent = false
  try {
    const { tenant, doc } = await context()
    if (tenant !== initialData.tenant || JSON.stringify(doc) !== JSON.stringify(initialData.doc)) throw new ApiError(409, '')
    const request = await auth.authenticated(async token => {
      if (key === 'refund' && route.action === 'create') {
        const selected = original.value[0]
        const fresh = await currentDocument(token, 'receipt', selected.id)
        if (!refundable(fresh, tenant) || testPaymentRecord(fresh) || ['customer_id', 'currency_code', 'refundable_amount', 'fund_account_id']
          .some(name => value(fresh, name) !== value(selected.row, name))) throw new ApiError(409, '')
        return draftRequest(key, tenant, draft.value, {}, requestId)
      }
      if (route.action === 'create' || route.action === 'accounts') {
        const options = await availableOptions(token, tenant, draft.value.date)
        const issue = validateEntry(route, options, initialData.book)
        if (issue) throw new ApiError(400, '', issue)
        if (route.action === 'create') {
          const fresh = draftRequest(key, tenant, draft.value, options, requestId)
          if (JSON.stringify(fresh) !== JSON.stringify(draftRequest(key, tenant, draft.value, initialData.options, requestId))) throw new ApiError(409, '')
          return fresh
        }
      }
      if (route.action === 'writeoff') {
        const matches = await matchesFor(token, key, doc)
        const issue = validateMatch(matches, allocation.value, isAr(key))
        if (issue || matches.source.find(r => r.id === allocation.value.source)?.available !== source.value?.available ||
            matches.target.find(r => r.id === allocation.value.target)?.available !== target.value?.available) throw new ApiError(409, '')
        const request = matchRequest(key, matches, allocation.value, requestId)
        if (isAr(key) && auth.staffButtons.includes('FinanceReceiptWriteoff:Check')) await checkArMatch(token, request.args)
        return request
      }
      return cashRequest(route, doc, draft.value)
    })
    guard()
    await auth.authenticated(token => {
      guard()
      sent = true
      return execute(token, route, request.fn, request.args)
    }, { retryUnauthorized: false })
    if (!active) return
    dirty.value = false
    uncertain.value = true
    showMobileNotice({ title: creating.value ? '已保存草稿' : pushing.value ? '已生成付款草稿' : '操作成功', icon: 'success' })
    returnToModule('/pages/business/index?key=' + key)
  } catch (cause) {
    uncertain.value = sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500 || cause.status === 401 || cause.status === 403)
    failure.value = uncertain.value ? '结果暂未确认，请返回列表核对，避免重复操作。'
      : cause instanceof ApiError && cause.status === 409 ? '单据或可用余额已变化，请返回列表重新核对。'
        : userMessage(cause, '操作未完成，请核对金额、单据状态及财务配置。')
  } finally {
    open.value = false
    saving.value = false
  }
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName]">
    <MobileTopBar capsule="always" :title="task?.label || '财务单据'" show-back guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <MobilePageSkeleton v-if="!data || !task" :error="error" @retry="load" />
      <template v-else>
        <MobileGlassCard v-if="!creating">
          <view class="shipper-stack">
            <text class="mobile-row__label finance-number">{{ data.number }}</text>
            <text v-if="data.party" class="shipper-copy finance-number">{{ data.party }}</text>
            <text v-if="data.date" class="shipper-copy">{{ data.date }}</text>
            <text v-if="!matching" class="finance-amount mobile-amount">{{ amount }}</text>
            <template v-if="!accountOnly">
              <text v-for="(item, i) in data.summary" :key="i" class="shipper-copy finance-number">{{ item }}</text>
            </template>
          </view>
        </MobileGlassCard>
        <MobileGlassCard v-if="creating && task.key === 'refund'">
          <view class="shipper-stack">
            <MobileField field="refund-source" label="原收款单" required>
              <RecordPicker v-model="original" label="原收款单" :scope="{ source: 'receipt', tenant: data.tenant }" :disabled="locked" />
              <view v-if="original.length" class="finance-receipt">
                <text v-if="original[0].detail" class="shipper-copy finance-number">{{ original[0].detail }}</text>
                <view class="finance-balance">
                  <text v-if="original[0].date" class="shipper-copy">{{ original[0].date }}</text>
                  <text class="mobile-amount">{{ original[0].amountLabel }}</text>
                </view>
              </view>
            </MobileField>
            <MobileDateField v-model="draft.date" field="refund-date" label="退款日期" required :clearable="false" :disabled="locked" />
            <MobileField v-model="draft.lines[0].amount" field="refund-amount" label="退款金额" inputmode="decimal" placeholder="0.00"
              :maxlength="15" required :disabled="locked || !original.length" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'refund-amount')" />
            <MobileField v-model="draft.reason" field="refund-reason" label="退款原因" placeholder="说明退款事由" required :maxlength="300"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'refund-reason')" no-bottom-space />
          </view>
        </MobileGlassCard>
        <FinanceDraft v-else-if="creating || accountOnly" v-model="draft" :task="task" :data="data.viewOptions"
          :disabled="locked" :book="data.book" :account-labels="data.summary" />
        <template v-if="data.matches">
          <MobileEmptyState v-if="!canMatch" icon="document" title="暂无可核销的记录"
            :description="matchError || '请检查单据状态、余额、对应的资金单据和核销方案。'" show-actions>
            <MobileAction variant="link" :disabled="locked || refreshingMatches" @click="refreshMatches">
              {{ refreshingMatches ? '正在刷新…' : '刷新核销记录' }}
            </MobileAction>
          </MobileEmptyState>
          <MobileGlassCard v-else>
            <view class="shipper-stack">
              <FinanceChoice v-model="allocation.source" field="source" label="本单可核销记录" :options="data.matches.source" :disabled="locked" required />
              <FinanceChoice v-model="allocation.target" field="target" label="对方单据" :options="targets" :disabled="locked || !source" required
                empty="没有同一往来单位、币种和账套下的匹配记录。" />
              <FinanceChoice v-if="data.matches.schemes.length" v-model="allocation.scheme" field="scheme" label="核销方案"
                :options="data.matches.schemes" :disabled="locked" :required="!receiving" />
              <MobileDateField v-model="allocation.date" field="date" label="核销日期" required :disabled="locked" />
              <MobileField v-model="allocation.amount" field="amount" label="本次核销金额" inputmode="decimal" :maxlength="15" required
                :disabled="locked || !target" :hint="maxAmount ? '最多可核销 ' + money(maxAmount, data.currency) : ''" placeholder="0.00"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'amount')" />
              <MobileField v-model="allocation.reason" field="remark" label="备注" placeholder="选填" :maxlength="300" :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'remark')" no-bottom-space />
            </view>
          </MobileGlassCard>
        </template>
        <template v-if="!matching || canMatch">
          <view v-if="creating || fee" class="mobile-row mobile-row--static mobile-row--stack-amount">
            <text class="mobile-row__body mobile-row__label">{{ creating ? '单据合计' : '另计手续费' }}</text>
            <text class="mobile-amount">{{ creating ? amount : money(fee, data.currency) }}</text>
          </view>
          <text class="shipper-copy">{{ note }}</text>
          <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
          <MobileAction tone="primary" block :disabled="locked || missingFunds" :loading="saving" @click="prepare">{{ submitLabel }}</MobileAction>
        </template>
        <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      </template>
    </view>
    <MobileConfirmDialog v-model="open" :title="submitLabel + '？'" :message="confirmation" :confirm-text="submitLabel" :busy="saving"
      :destructive="false" keep-open-on-confirm @confirm="submit" />
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的内容？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>

<style scoped>
.finance-number { overflow-wrap: anywhere; }
.finance-receipt { display: flex; flex-direction: column; margin-top: var(--mobile-space-2, 8px); }
.finance-balance { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; }
.finance-amount { font-size: 1.625rem; line-height: 1.3; overflow-wrap: anywhere; }
</style>
