<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { isIsoCalendarDate, localIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import { returnToModule } from '@mobile-core/module-route'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { createRecordId } from '@mobile-core/record-id'
import { formatCnyAmount } from '@mobile-core/money'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileGlassDisclosure from '@mobile-core/components/MobileGlassDisclosure.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource } from '@/composables/useShipper'
import { workspace } from '@/utils/workspace'
import { ApiError, userMessage } from '@/api/supabase'
import { object, rows, type Row } from '@/api/business'
import { canCreateExpense, isExpense, expenseAction, expenseOptions, expenseApplicants, expenseItems, expenseProjects, expenseAccounts, expenseDetail,
  expenseTenant, expenseSource, expensePush, expenseOwnership, saveDraft, str } from '@/api/finance/expense'
import { checkChanged, hydrateDraft, repaymentLines } from '@/api/finance/expense-draft'
import { paymentOptions, paymentProblem, recordPayment, type Payment } from '@/api/finance/expense-payment'
import { draftRequest, expenseProblem, newLine, newDraft, newRecipient, cents, totals, yuan,
  type Expense, type Choice, type Loan } from '@/utils/finance/expense'
import { activeChoice, defaultChoice } from '@/api/directory/dictionary'
import ExpenseLine from './modules/expense/ExpenseLine.vue'
import ExpensePayment from './modules/expense/ExpensePayment.vue'
import { place } from '../../utils/order/itinerary-places'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const kind = ref<Expense>()
const paying = ref(false)
const title = computed(() => kind.value ? workspace(kind.value).title : '费用单据')
const today = localIsoCalendarDate(Date.now())
const draft = ref(newDraft(today))
const fromSource = ref(false)
const payment = ref<Payment>({ amount: '', date: today, reference: '', note: '', urls: [], payee: '', fund: '' })
const paymentKey = createRecordId()
const lineIndex = ref(0)
const saving = ref(false)
const uploading = ref(false)
const failure = ref('')
const uncertain = ref(false)
const locked = computed(() => saving.value || uncertain.value)
let choiceRequest = 0
const leaveOpen = ref(false)
const confirmPayment = ref(false)
const removeLine = ref(false)
const dirty = ref(false)
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => !!kind.value)
let owner = ''
let id = ''
let sourceId = ''
let from: 'travel' | 'loan' | undefined
let original: Row | undefined
let active = true
let resolveLeave: ((answer: boolean) => void) | undefined
const sum = computed(() => totals(draft.value))
const money = (amount: number) => formatCnyAmount(yuan(amount))
const removePermission = computed(() => kind.value && workspace(kind.value).menu +
  (kind.value === 'repayment' || kind.value === 'loan' ? ':DeleteItem' : ':DeleteLine'))
const canRemove = computed(() => !draft.value.lines[lineIndex.value]?.id || !!removePermission.value && auth.staffButtons.includes(removePermission.value))
function canRemoveRecipient(i: number) {
  return !draft.value.recipients[i].id || !!kind.value && auth.staffButtons.includes(workspace(kind.value).menu + ':DeletePayee')
}

function confirmBack() {
  if (saving.value || uploading.value || leaveOpen.value || confirmPayment.value || removeLine.value) return Promise.resolve(false)
  if (!dirty.value || uncertain.value) return Promise.resolve(true)
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
}
function settleLeave(answer: boolean) { resolveLeave?.(answer); resolveLeave = undefined }
onUnload(() => { active = false; settleLeave(false) })

function ensureOwner() {
  if (!active || !auth.staff || !owner || owner !== auth.session?.user.id) throw new ApiError(403, '')
}
async function check() {
  ensureOwner()
  await auth.loadStaffAccess(true)
  ensureOwner()
  const target = kind.value
  if (!target || !auth.permits(target) || (!id && !canCreateExpense(target, auth.staffButtons))
    || (from && (!auth.permits(from) || (target !== 'repayment' && target !== 'reimbursement')))
    || (paying.value && !id)) throw new ApiError(403, '')
  const tenant = await auth.authenticated(token => expenseTenant(token, owner))
  ensureOwner()
  const record = id ? await auth.authenticated(token => expenseDetail(token, target, id, tenant)) : undefined
  const source = from
  const pushed = source ? await auth.authenticated(token => expenseSource(token, target, sourceId, tenant, source)) : undefined
  ensureOwner()
  const action = record ? expenseAction(target, record, auth.staffButtons) : ''
  if (record && (!action || (action === '编辑单据') === paying.value)) throw new ApiError(403, '')
  if (pushed && (target !== 'repayment' && target !== 'reimbursement' || !expensePush(source, pushed, auth.staffButtons, target))) throw new ApiError(403, '')
  return { tenant, target, record, action, pushed }
}
const { data, error, load, reset } = usePageResource(async () => {
  const { tenant, target, record, action, pushed } = await check()
  original = record
  if (paying.value && record) {
    const options = await auth.authenticated(token => paymentOptions(token, target, record))
    ensureOwner()
    const first = options.payees[0]
    payment.value.payee = first?.id || ''
    payment.value.amount = yuan(first?.maximum ?? options.balance)
    const number = str(record.loan_no || record.repayment_no || record.reimbursement_no)
    return { tenant, options, number, action, form: null }
  }
  const value = hydrateDraft(target, tenant, today, record || pushed, from)
  const form = await auth.authenticated(token => expenseOptions(token, tenant, target, value.lines.flatMap(line => line.modes)))
  ensureOwner()
  if (target === 'travel' && !record) value.lines[0].modes = initialModes(form.modes)
  if (!value.applicant && form.applicants.length === 1) value.applicant = form.applicants[0].id
  if (target === 'repayment' && !id && value.loan) {
    const selected = form.loans.find(l => l.id === value.loan)
    if (!selected) throw new ApiError(409, '')
    value.lines = repaymentLines(selected, today)
  }
  draft.value = value
  return { tenant, options: null, number: '', action, form }
}, '暂时无法读取单据或资料已变更，请返回列表核对。')
const refreshApplicants = () => refreshChoices('applicants')
const refreshItems = () => refreshChoices('items')
const refreshProjects = () => refreshChoices('projects')
async function refreshChoices(field: 'applicants' | 'items' | 'projects') {
  const page = data.value
  const target = kind.value
  if (!page?.form || !target || target === 'repayment' || locked.value) return
  ensureOwner()
  if (!auth.permits(target)) throw new ApiError(403, '')
  const request = ++choiceRequest
  const fetchOptions = field === 'applicants' ? expenseApplicants : field === 'projects' ? expenseProjects : expenseItems
  const choices = await auth.authenticated(token => fetchOptions(token, page.tenant, target))
  if (request !== choiceRequest || locked.value || data.value !== page || kind.value !== target) return
  ensureOwner()
  if (!auth.permits(target)) throw new ApiError(403, '')
  data.value = { ...page, form: { ...page.form, [field]: choices } }
}

const payees = usePageResource(async () => {
  const target = kind.value
  const d = draft.value
  if (!target || !d.applicant) return { accounts: [], loans: [] }
  return auth.authenticated(token => expenseAccounts(token, target, d.tenant, d.applicant, d.id))
}, '收款账户或可冲借款加载失败，请重试。')
function refreshPayees() {
  return payees.refresh(sameApplicant())
}
function sameApplicant() {
  const applicant = draft.value.applicant
  const target = kind.value
  return () => active && auth.session?.user.id === owner && !!target && auth.permits(target) &&
    kind.value === target && !!applicant && draft.value.applicant === applicant && !locked.value
}
function retryLoans() {
  if (locked.value || dirty.value || id || fromSource.value || kind.value !== 'repayment') return
  reset()
  void load()
}
const ownershipOpen = ref(false)
const ownership = usePageResource(() => auth.authenticated(token =>
  expenseOwnership(token, draft.value.tenant, draft.value.applicant)), '费用归属加载失败，请重试。')
const refreshOwnership = () => ownership.refresh(sameApplicant())
watch(ownershipOpen, open => {
  if (open && !ownership.data.value && !ownership.busy.value) void ownership.load()
})
watch(() => draft.value.applicant, (value, old) => {
  if (data.value && old) {
    const d = draft.value
    d.loan = d.offset = d.assignment = d.department = ''
    for (const r of d.recipients) r.account = ''
    for (const r of d.lines) { r.employee = ''; r.travelers = [] }
  }
  ownershipOpen.value = false
  ownership.reset()
  payees.reset()
  if (value && (kind.value === 'loan' || kind.value === 'reimbursement')) void payees.load()
}, { flush: 'sync' })
watch([draft, payment], () => {
  if (data.value) dirty.value = true
  if (!uncertain.value) failure.value = ''
}, { flush: 'sync', deep: true })
watch(() => auth.session?.user.id, () => {
  reset()
  ownership.reset()
  payees.reset()
  kind.value = undefined
  if (active) returnToModule('/pages/home/index')
}, { flush: 'sync' })
onLoad(query => {
  if (!auth.guard()) return
  owner = auth.session?.user.id || ''
  id = str(query?.id)
  paying.value = query?.action === 'pay'
  from = query?.loan ? 'loan' : query?.travel ? 'travel' : undefined
  sourceId = str(query?.loan || query?.travel)
  fromSource.value = !!from
  if (!query?.demo && isExpense(query?.key) && !(from && id) && !(query?.travel && query?.loan) && (!query?.action || paying.value)) kind.value = query.key
  void load()
})

const accountList = computed(() => payees.data.value?.accounts ?? [])
const loans = computed(() => kind.value === 'repayment' ? data.value?.form?.loans ?? [] : payees.data.value?.loans ?? [])
const selected = computed(() => loans.value.find(l => l.id === draft.value.loan))
const items = computed(() => kind.value === 'repayment' ? selected.value?.items ?? [] : data.value?.form?.items ?? [])
const dueRequired = computed(() => kind.value === 'loan' || kind.value === 'reimbursement')
const missingAccounts = computed(() => {
  if (!dueRequired.value) return false
  const options = data.value?.options
  if (options) return !options.funds.length || !options.payees.length
  if (kind.value === 'reimbursement' && sum.value.cash === 0 && sum.value.sum > 0) return false
  return !!payees.data.value && !accountList.value.length
})
const dateLabel = computed(() => kind.value === 'repayment' ? '还款日期' : kind.value === 'reimbursement' ? '报销日期' : '申请日期')
const lines = computed(() => draft.value.lines.map((r, i) => ({
  id: String(i), name: (i + 1) + ' · ' + (items.value.find(t => t.id === r.item)?.name || '待填写') +
    (cents(r.amount) ? '　' + formatCnyAmount(r.amount) : '')
})))
const allocated = computed(() => draft.value.recipients.reduce((amount, r) => amount + (cents(r.amount) || 0), 0))
function chooseLoan(value: string) {
  if (locked.value) return
  const d = draft.value
  if (value === d.loan) return
  d.loan = value
  if (kind.value === 'repayment') {
    d.lines = selected.value ? repaymentLines(selected.value, today) : [newLine(today)]
    lineIndex.value = 0
  } else d.offset = selected.value ? yuan(Math.min(sum.value.sum, selected.value.available)) : ''
}
function initialModes(modes: Choice[]) {
  const first = defaultChoice(modes, 'high_speed_rail')
  return first ? [first] : []
}
function addLine() {
  if (locked.value || draft.value.lines.length >= 100) return
  const line = newLine(today)
  if (kind.value === 'travel') line.modes = initialModes(data.value?.form?.modes ?? [])
  draft.value.lines.push(line)
  lineIndex.value = draft.value.lines.length - 1
}
function deleteLine() {
  if (locked.value || !canRemove.value || draft.value.lines.length <= 1) return
  draft.value.lines.splice(lineIndex.value, 1)
  lineIndex.value = Math.min(lineIndex.value, draft.value.lines.length - 1)
}
function addRecipient() {
  if (locked.value || !accountList.value.length || payees.busy.value) return
  const recipients = draft.value.recipients
  if (recipients.length === 1) recipients[0].amount = ''
  recipients.push(newRecipient())
}
function validate(loan: Loan | undefined = selected.value, accounts: Choice[] = accountList.value, modes: Choice[] = data.value?.form?.modes ?? []) {
  const target = kind.value
  if (!target || !data.value) return '请先重新加载单据。'
  if (paying.value && data.value.options) {
    if (!isIsoCalendarDate(payment.value.date)) return '请检查收付款日期。'
    return paymentProblem(target, payment.value, data.value.options)
  }
  const d = draft.value
  if (target !== 'repayment' && !data.value.form?.applicants.some(p => p.id === d.applicant)) return '请选择申请人。'
  if (!isIsoCalendarDate(d.date)) return '请填写正确的单据日期。'
  const issue = expenseProblem(target, d, loan, accounts)
  if (issue) {
    const index = /^第 (\d+) 条/.exec(issue)
    if (index) lineIndex.value = Number(index[1]) - 1
    return issue
  }
  for (const [i, line] of d.lines.entries()) {
    if (target === 'travel' && (!line.modes.length || line.modes.some(id => !activeChoice(modes, id)))) {
      lineIndex.value = i
      if (line.modes.length && activeChoice(modes, line.modes[0])) return '请取消第 ' + (i + 1) + ' 段行程已停用的换乘交通工具。'
      return '请为第 ' + (i + 1) + ' 段行程选择已启用的交通工具。'
    }
    if (target === 'travel' && (!place(line.from) || !place(line.to) ||
        !isIsoCalendarDate(line.start) || !isIsoCalendarDate(line.end) || line.start > line.end)) {
      lineIndex.value = i
      return '请检查第 ' + (i + 1) + ' 段行程的出发地、目的地和日期。'
    }
    if (target === 'reimbursement' && !isIsoCalendarDate(line.occurred)) return '请填写费用发生日期。'
  }
  if (dueRequired.value && !isIsoCalendarDate(d.due)) return kind.value === 'loan' ? '请选择有效的还款日期。' : '请选择有效的计划付款日期。'
  if (dueRequired.value && d.due < d.date) return '还款或付款日期不能早于单据日期。'
  return ''
}
const review = computed(() => {
  const opts = data.value?.options
  const p = payment.value
  const account = opts?.funds.find(x => x.id === p.fund)?.name
  const person = opts?.payees.find(x => x.id === p.payee)?.name
  return [data.value?.number, person, account, p.date, p.reference, '请核对实际银行流水，确认后将更新账务。'].filter(Boolean).join('\n')
})
function returnToList() {
  if (!kind.value || !active) return
  const url = '/pages/business/index?key=' + kind.value
  if (from) uni.redirectTo({ url })
  else returnToModule(url)
}
function submit() {
  if (locked.value || uploading.value || payees.busy.value || payees.error.value || missingAccounts.value) return
  failure.value = validate()
  if (failure.value) return
  if (paying.value) confirmPayment.value = true
  else void save()
}
async function save() {
  if (locked.value || uploading.value || !data.value) return
  choiceRequest++
  saving.value = true
  let sent = false
  try {
    const { tenant, target, record, action } = await check()
    if (tenant !== data.value.tenant || action !== data.value.action) throw new ApiError(403, '')
    if (record && original) checkChanged(original, record)
    let result: unknown
    if (record && paying.value) {
      const fresh = await auth.authenticated(token => paymentOptions(token, target, record))
      const p = payment.value
      const before = data.value.options
      if (!before || fresh.balance !== before.balance ||
        fresh.payees.find(r => r.id === p.payee)?.name !== before.payees.find(r => r.id === p.payee)?.name ||
        fresh.funds.find(r => r.id === p.fund)?.name !== before.funds.find(r => r.id === p.fund)?.name ||
        paymentProblem(target, p, fresh)) throw new ApiError(409, '')
      result = await auth.authenticated(token => {
        ensureOwner()
        sent = true
        return recordPayment(token, target, record, p, paymentKey, fresh, auth.staffButtons)
      }, { retryUnauthorized: false })
    } else {
      const d = draft.value
      if (record) {
        const removedLine = rows(record.itineraries ?? record.travel_lines ?? record.items ?? [])
          .some(r => !d.lines.some(line => line.id === r.id))
        const removedPayee = rows(record.payees ?? [])
          .some(r => sum.value.cash === 0 || !d.recipients.some(item => item.id === r.id))
        if ((removedLine && (!removePermission.value || !auth.staffButtons.includes(removePermission.value))) ||
          (removedPayee && !auth.staffButtons.includes(workspace(target).menu + ':DeletePayee'))) throw new ApiError(403, '')
      }
      const current = await auth.authenticated(token => expenseOptions(token, tenant, target, d.lines.flatMap(line => line.modes)))
      ensureOwner()
      if (target === 'travel' && data.value.form) data.value = { ...data.value, form: current }
      if (target !== 'repayment' && (!current.applicants.some(p => p.id === d.applicant)
          || d.lines.some(line => !current.items.some(p => p.id === line.item)))) throw new ApiError(409, '')
      const fresh = dueRequired.value ? await auth.authenticated(token => expenseAccounts(token, target, tenant, d.applicant, id)) : current
      const accounts = 'accounts' in fresh ? fresh.accounts : []
      const loan = fresh.loans.find(l => l.id === d.loan)
      if ((d.loan && !loan) || d.recipients.some(r => r.account && accounts.find(a => a.id === r.account)?.name !==
        accountList.value.find(a => a.id === r.account)?.name)) throw new ApiError(409, '')
      failure.value = validate(loan, accounts, current.modes)
      if (failure.value) return
      const request = draftRequest(target, d, place)
      result = await auth.authenticated(token => {
        ensureOwner()
        sent = true
        return saveDraft(token, target, request)
      }, { retryUnauthorized: false })
    }
    if (!object(result).id) throw new ApiError(502, '')
    if (!active) return
    dirty.value = false
    uncertain.value = true
    showMobileNotice({ title: paying.value ? '流水已登记' : '草稿已保存', icon: 'success' })
    returnToList()
  } catch (cause) {
    uncertain.value = sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500)
    failure.value = uncertain.value ? '处理结果未确认，请返回列表核对，避免重复录入。'
      : cause instanceof ApiError && cause.status === 409 ? '单据、账户或余额已变化，请返回列表重新核对。'
      : userMessage(cause, paying.value ? '登记失败，请核对金额、付款账户及银行流水号。' : '草稿未保存，请核对费用项目、申请人及单据资料。')
  } finally {
    saving.value = false
    confirmPayment.value = false
  }
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName]">
    <MobileTopBar capsule="always" :title="paying ? data?.action || title : (draft.id ? '编辑' : '新建') + title"
      show-back guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <MobilePageSkeleton v-if="!data || !kind" :error="error" @retry="load" />
      <MobileEmptyState v-else-if="kind === 'repayment' && data.form && !draft.id && !fromSource && !dirty && !loans.length"
        icon="document" title="暂无可还借款" description="借款有待还余额时，可在这里填写还款单。"
        action-label="刷新借款" @action="retryLoans" />
      <template v-else>
        <ExpensePayment v-if="data.options" v-model="payment" :tenant="data.tenant" :number="data.number"
          :collection="kind === 'repayment'" :options="data.options" :saving="locked" :adjust-position="adjustPosition"
          @busy="uploading = $event" @keyboard="fieldKeyboard" />
        <template v-else-if="data.form">
          <MobileGlassCard>
            <view class="shipper-stack">
              <MobileField v-if="kind === 'repayment'" field="loan" label="关联借款" required>
                <MobileSelect :model-value="draft.loan" field="loan" label="关联借款" :options="loans"
                  placeholder="选择待还借款" empty-label="暂无可还借款。" :disabled="locked || !!draft.id || fromSource"
                  @update:model-value="chooseLoan" />
              </MobileField>
              <MobileField v-else field="applicant" label="申请人" required>
                <MobileSelect v-model="draft.applicant" field="applicant" label="申请人" :options="data.form.applicants" :reload-options="refreshApplicants"
                  placeholder="选择申请人" empty-label="没有可用申请人，请核对员工绑定或填单委托。"
                  :disabled="locked || fromSource || !!draft.travel" />
              </MobileField>
              <MobileDateField v-model="draft.date" field="date" :label="dateLabel" required :disabled="locked" />
              <MobileField v-model="draft.reason" field="reason" label="事由" placeholder="填写用途或事由" :maxlength="300"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'reason')" required :disabled="locked" no-bottom-space />
            </view>
          </MobileGlassCard>
          <MobileGlassDisclosure v-if="kind !== 'repayment' && draft.applicant" v-model="ownershipOpen"
            :title="ownershipOpen ? '收起费用归属' : '费用归属'" :disabled="locked">
            <view class="shipper-stack">
              <MobileLoadError v-if="ownership.error.value" inline title="无法读取费用归属" :message="ownership.error.value" @retry="ownership.load" />
              <template v-else-if="ownership.data.value">
                <MobileField field="department" label="费用承担部门">
                  <MobileSelect v-model="draft.department" field="department" label="费用承担部门"
                    :reload-options="ownership.data.value.departments.length ? refreshOwnership : undefined" empty-label="默认使用申请人所在部门。"
                    :options="ownership.data.value.departments" :disabled="locked" :placeholder="draft.department ? '原部门' : '同申请人所在部门'" />
                </MobileField>
                <MobileField field="assignment" label="任职职位">
                  <MobileSelect v-model="draft.assignment" field="assignment" label="任职职位"
                    :reload-options="ownership.data.value.assignments.length ? refreshOwnership : undefined" empty-label="默认使用申请人的任职职位。"
                    :options="ownership.data.value.assignments" :disabled="locked" :placeholder="draft.assignment ? '原职位' : '使用默认职位'" />
                </MobileField>
                <MobileField v-if="kind === 'reimbursement'" field="major-project" label="报销项目" no-bottom-space>
                  <MobileSelect v-model="draft.project" field="major-project" label="报销项目"
                    :reload-options="data.form.projects.length ? refreshProjects : undefined"
                    :options="data.form.projects" :disabled="locked" placeholder="选择项目" empty-label="暂无可用项目" />
                </MobileField>
              </template>
              <MobileLoadingStatus v-else label="正在读取部门和职位…" />
            </view>
          </MobileGlassDisclosure>
          <MobileGlassCard>
            <view class="shipper-stack">
              <text class="mobile-group-title">{{ kind === 'travel' ? '出差行程' : '单据明细' }}　{{ lineIndex + 1 }} / {{ lines.length }}</text>
              <MobileSelect v-if="lines.length > 1" field="active-line" :model-value="String(lineIndex)"
                :label="kind === 'travel' ? '切换行程' : '切换明细'" placeholder="选择明细" :options="lines"
                :disabled="locked" :clearable="false" @select="lineIndex = Number($event)" />
              <ExpenseLine v-if="draft.lines[lineIndex]" :key="lineIndex" v-model="draft.lines[lineIndex]" :kind="kind"
                :items="items" :modes="data.form.modes" :applicants="data.form.applicants" :applicant="draft.applicant" :projects="data.form.projects"
                :reload-applicants="refreshApplicants" :reload-items="refreshItems" :reload-projects="refreshProjects"
                :saving="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard" />
              <MobileActionPair v-if="lines.length > 1 && canRemove" compact :single="lines.length >= 100">
                <template #leading>
                  <MobileAction block tone="danger" variant="link" :disabled="locked" @click="removeLine = true">移除此条</MobileAction>
                </template>
                <template #trailing>
                  <MobileAction block variant="link" :disabled="locked" @click="addLine">{{ kind === 'travel' ? '添加行程' : '添加明细' }}</MobileAction>
                </template>
              </MobileActionPair>
              <MobileAction v-else-if="lines.length < 100" block variant="link" :disabled="locked" @click="addLine">{{ kind === 'travel' ? '添加行程' : '添加明细' }}</MobileAction>
            </view>
          </MobileGlassCard>
          <MobileGlassCard v-if="kind === 'repayment'">
            <view class="shipper-stack">
              <MobileField v-model="draft.payer" field="payer" label="付款人" placeholder="选填" :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'payer')" />
              <MobileField v-model="draft.bank" field="bank" label="付款银行" placeholder="选填" :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'bank')" />
              <MobileField v-model="draft.bankAccount" field="payer-account" label="付款账号" placeholder="选填" :disabled="locked"
                password allow-password-reveal :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'payer-account')" no-bottom-space />
            </view>
          </MobileGlassCard>
          <MobileGlassCard v-else-if="dueRequired">
            <view class="shipper-stack">
              <MobileDateField v-model="draft.due" field="due" :label="kind === 'loan' ? '还款日期' : '计划付款日期'"
                :min="draft.date" required :disabled="locked" />
              <MobileLoadError v-if="payees.error.value" inline title="无法读取账户" :message="payees.error.value" @retry="payees.load" />
              <template v-else>
                <template v-if="kind === 'reimbursement'">
                  <MobileField field="offset-loan" label="冲借款">
                    <MobileSelect :model-value="draft.loan" field="offset-loan" label="冲借款" :options="loans"
                      :reload-options="loans.length ? refreshPayees : undefined"
                      placeholder="不冲借款" empty-label="该申请人暂无可冲借款。" :disabled="locked || !draft.applicant || payees.busy.value"
                      @update:model-value="chooseLoan" />
                  </MobileField>
                  <MobileField v-if="draft.loan" v-model="draft.offset" field="offset" label="本次冲抵（元）" inputmode="decimal" required
                    :hint="selected ? '可冲 ' + money(selected.available) : '借款余额待核对'"
                    :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'offset')" />
                </template>
                <text class="mobile-row__label">待付金额　{{ money(Math.max(sum.cash, 0)) }}</text>
                <text v-if="sum.cash < 0" class="shipper-error" role="alert">冲抵金额超过报销合计。</text>
                <text v-else-if="sum.cash === 0 && sum.sum > 0" class="shipper-copy">借款全额冲抵，无需另行付款。</text>
                <MobileLoadingStatus v-else-if="payees.busy.value" label="正在读取收款账户…" />
                <MobileField v-else-if="payees.data.value && !accountList.length" field="payee" label="收款账户" required no-bottom-space>
                  <text class="shipper-copy" role="status">暂无可用账户，请先维护收款信息。</text>
                  <MobileAction block variant="link" :disabled="locked" @click="payees.load">刷新收款账户</MobileAction>
                </MobileField>
                <template v-else>
                  <view v-for="(recipient, i) in draft.recipients" :key="i" class="shipper-stack">
                    <MobileField :field="'payee-' + i" label="收款账户" required no-bottom-space>
                      <MobileSelect v-model="recipient.account" :field="'payee-' + i" label="收款账户" :options="accountList"
                        :placeholder="draft.applicant ? '选择银行转账账户' : '请先选择申请人'" :reload-options="refreshPayees"
                        :disabled="locked || !draft.applicant || payees.busy.value" />
                    </MobileField>
                    <template v-if="draft.recipients.length > 1">
                      <MobileField v-model="recipient.amount" :field="'allocation-' + i" label="收款金额（元）" inputmode="decimal" required
                        placeholder="0.00" :adjust-position="adjustPosition" :disabled="locked" @keyboard="fieldKeyboard($event, 'allocation-' + i)" />
                      <MobileAction v-if="canRemoveRecipient(i)" block tone="danger" variant="link" :aria-label="'移除此账户，第 ' + (i + 1) + ' 个收款账户'"
                        :disabled="locked" @click="draft.recipients.splice(i, 1)">移除此账户</MobileAction>
                    </template>
                  </view>
                  <text v-if="draft.recipients.length > 1" class="shipper-copy">未分配　{{ money(sum.cash - allocated) }}</text>
                  <MobileAction v-if="accountList.length && draft.recipients.length < (kind === 'loan' ? 50 : 20)" block variant="link" :disabled="locked" @click="addRecipient">分给多个收款账户</MobileAction>
                </template>
              </template>
            </view>
          </MobileGlassCard>
          <view class="mobile-group-section">
            <BusinessAttachments v-model="draft.urls" :tenant-id="data.tenant" :disabled="locked" @busy="uploading = $event" />
          </view>
          <MobileField v-model="draft.remark" label="备注" field="remark" :disabled="locked" placeholder="选填" :maxlength="500"
            :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'remark')" />
          <view class="mobile-group-section expense-total">
            <text class="mobile-row__label">{{ lines.length }} 条明细　合计 {{ money(sum.sum) }}</text>
            <text v-if="kind === 'reimbursement'" class="shipper-copy expense-breakdown">含税额 {{ money(sum.tax) }}　冲借款 {{ money(sum.offset) }}</text>
          </view>
        </template>
        <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
        <MobileAction v-if="uncertain && failure" block variant="link" @click="returnToList">返回列表核对</MobileAction>
        <MobileAction v-else tone="primary" block :disabled="locked || uploading || payees.busy.value || !!payees.error.value || missingAccounts" :loading="saving" @click="submit">
          {{ uploading ? '附件上传中…' : paying ? data.action : '保存草稿' }}
        </MobileAction>
        <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      </template>
    </view>
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的内容？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
    <MobileConfirmDialog v-model="removeLine" :title="'移除第 ' + (lineIndex + 1) + ' 条明细？'" confirm-text="移除" @confirm="deleteLine" />
    <MobileConfirmDialog v-if="paying" v-model="confirmPayment" :title="(data?.action || '') + ' ' + formatCnyAmount(payment.amount) + '？'"
      :message="review" :busy="saving" :destructive="false" keep-open-on-confirm confirm-text="确认登记" @confirm="save" />
  </MobileWorkspace>
</template>

<style scoped>
.expense-total { display: flex; flex-direction: column; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.expense-breakdown { margin-top: 4px; }
</style>
