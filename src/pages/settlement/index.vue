<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import { isIsoCalendarDate, localIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { formatCnyAmount } from '@mobile-core/money'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import { usePageResource } from '@/composables/useShipper'
import { activeChoice, defaultChoice, dictionaryOptions, type Choice } from '@/api/directory/dictionary'
import { rpc } from '@/api/staff/staff'
import { ApiError } from '@/api/supabase'
import { object, rows, type Row } from '@/api/business'
import { option, settlementRecord, writeSettlement } from '@/api/finance/settlement'
import { expenseItems } from '@/api/finance/expense'
import { str } from '@/utils/order/business'
import { access, cents, decimal, invoiceError, isSettlement, taxAmount, type Option } from '@/utils/finance/settlement'
import RecordPicker from '@/components/business/records/RecordPicker/index.vue'
import CostForm from './modules/CostForm.vue'
import { useSettlement } from '../../composables/useSettlement'

const { auth, kind, tenant, themeName, theme, locked, dirty, saving, uploading, failure,
  leaveOpen, confirmBack, settleLeave, permitted, check, commit } = useSettlement()
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => !!tenant.value)
const today = localIsoCalendarDate(Date.now())
const id = ref('')
let validRoute = false
const title = computed(() => (id.value ? '编辑' : '新建') + {
  invoice: '发票', expenses: '运单费用', customerSettlement: '客户对账单', carrierSettlement: '承运商对账单'
}[kind.value])
const invoice = computed(() => kind.value === 'invoice')
const right = computed(() => id.value ? 'Edit' : 'Add')
const directions = ref<Choice[]>([])
const types = ref<Choice[]>([])
const classes = ref<Choice[]>([])
const channels = ref<Choice[]>([])
const form = reactive({
  start: today.slice(0, 8) + '01', end: today, direction: '', type: '', number: '', remark: '',
  invoiceTitle: '', taxNumber: '', invoiceCode: '', invoiceNo: '', date: today, rate: '9', net: '', tax: ''
})
const customer = computed(() => invoice.value ? form.direction === 'output' : kind.value === 'customerSettlement')
const partyLabel = computed(() => customer.value ? '客户' : '承运商')
const sourceLabel = computed(() => invoice.value ? '关联对账单' : customer.value ? '待对账订单' : '待对账费用')
const party = ref<Option[]>([])
const selected = ref<Option[]>([])
const amounts = ref<Record<string, string>>({})
const urls = ref<string[]>([])
const original = ref<Row>({})
const originalLinks = ref<Option[]>([])
const validPeriod = computed(() => isIsoCalendarDate(form.start) && isIsoCalendarDate(form.end) && form.end >= form.start)
const grand = computed(() => decimal(cents(form.net) + cents(form.tax)))
const linked = computed(() => decimal(selected.value.reduce((total, item) => total +
  cents(invoice.value ? amounts.value[item.id] : item.amount), 0)))
const accessEdit = (field: string) => !id.value || access(original.value, field) === 'edit'
const editAmounts = computed(() => accessEdit('invoiceAmounts') && !original.value.receivable_id)
const editParty = computed(() => !id.value || (editAmounts.value && !selected.value.length))
const source = computed(() => invoice.value ? 'statement' : customer.value ? 'order' : 'cost')
const { data, error, load } = usePageResource(async () => {
  if (!validRoute) throw new ApiError(403, '')
  const scope = await check(right.value)
  const target = kind.value
  const result = await auth.authenticated(async token => {
    if (target === 'expenses') {
      const items = await expenseItems(token, scope, target)
      if (id.value) {
        const existing = await settlementRecord(token, 'expenses', id.value)
        if (!['draft', 'rejected'].includes(str(existing.audit_status)) || existing.settlement_status !== 'unsettled'
          || existing.tenant_id !== scope) throw new ApiError(403, '')
        original.value = existing
      }
      const [categories, payments] = await Promise.all([
        dictionaryOptions(token, 'tmsExpenseClassification', str(original.value.expense_classification)),
        !id.value || access(original.value, 'paymentDetails') === 'edit'
          ? dictionaryOptions(token, 'tmsExpensePaymentChannel', str(original.value.payment_channel)) : []
      ])
      classes.value = categories
      channels.value = payments
      return items
    }
    if (id.value) {
      const existing = await settlementRecord(token, 'invoice', id.value)
      if (existing.status !== 'draft') throw new ApiError(403, '')
      const links = rows(await rpc(token, 'tms_list_invoice_statement_links_secure', { p_invoice_id: id.value }))
      original.value = existing
      Object.assign(form, {
        direction: str(existing.direction), type: str(existing.invoice_type), number: str(existing.invoice_record_no),
        invoiceTitle: str(existing.invoice_title), taxNumber: str(existing.tax_number), invoiceCode: str(existing.invoice_code),
        invoiceNo: str(existing.invoice_no), date: str(existing.issue_date), rate: str(existing.tax_rate),
        net: str(existing.amount_excluding_tax), tax: str(existing.tax_amount), remark: str(existing.remark)
      })
      party.value = [{ id: str(existing.customer_id || existing.carrier_id), name: str(existing.counterparty_name_snapshot), amount: '', detail: '', row: {} }]
      if (Array.isArray(existing.attachments)) urls.value = existing.attachments.map(a => str(object(a).url)).filter(Boolean)
      originalLinks.value = links.map(r => option('statement', r))
      selected.value = originalLinks.value
    }
    if (target === 'invoice') {
      const [direction, type] = await Promise.all([
        dictionaryOptions(token, 'tmsInvoiceDirection', str(original.value.direction)),
        dictionaryOptions(token, 'tmsInvoiceType', str(original.value.invoice_type))
      ])
      directions.value = direction
      types.value = type
      if (!id.value) {
        form.direction = defaultChoice(direction, 'output')
        form.type = defaultChoice(type, 'vat_special')
      }
    }
    return []
  })
  if (!auth.staff) throw new ApiError(403, '')
  tenant.value = scope
  return { items: result }
}, '暂时无法读取制单资料，请核对权限和单据状态。')

let itemRequest = 0
onUnload(() => { itemRequest++ })
async function reloadItems() {
  const page = data.value
  if (!page || kind.value !== 'expenses' || locked.value) return
  const request = ++itemRequest
  const scope = await check(right.value)
  if (request !== itemRequest || !scope || tenant.value !== scope) return
  const items = await auth.authenticated(token => expenseItems(token, scope, 'expenses'))
  if (request !== itemRequest || locked.value || data.value !== page || tenant.value !== scope) return
  if (!permitted(right.value)) throw new ApiError(403, '')
  data.value = { ...page, items }
}

onLoad(query => {
  if (!auth.guard()) return
  if (!query || query.demo || !isSettlement(query.key) || (query.id && !['expenses', 'invoice'].includes(query.key))) {
    error.value = '无法打开该单据，请从业务列表重新进入。'
    return
  }
  kind.value = query.key
  id.value = str(query.id)
  validRoute = true
  void load()
})
watch(() => form.direction, () => { party.value = [] }, { flush: 'sync' })
watch([() => party.value[0]?.id, () => form.start, () => form.end], () => {
  selected.value = []
  amounts.value = {}
}, { flush: 'sync' })
watch([() => form.net, () => form.rate], () => {
  if (data.value && editAmounts.value) form.tax = taxAmount(form.net, form.rate)
}, { flush: 'sync' })
watch(selected, items => {
  const next: Record<string, string> = {}
  for (const item of items) {
    const previous = originalLinks.value.find(link => link.id === item.id)
    if (previous && item !== previous && item.row.uninvoiced_amount != null) {
      item.amount = decimal(cents(item.row.uninvoiced_amount) + cents(previous.amount))
    }
    next[item.id] = amounts.value[item.id] ?? item.amount
  }
  amounts.value = next
}, { flush: 'sync' })
watch([form, party, selected, amounts, urls], () => {
  if (data.value) { dirty.value = true; failure.value = '' }
}, { deep: true, flush: 'sync' })

async function submit(name: string, payload: Row) {
  await commit(right.value, async token => {
    if (invoice.value) {
      const [direction, type] = await Promise.all([
        dictionaryOptions(token, 'tmsInvoiceDirection'),
        dictionaryOptions(token, 'tmsInvoiceType')
      ])
      if ((form.direction !== original.value.direction && !activeChoice(direction, form.direction)) ||
          (form.type !== original.value.invoice_type && !activeChoice(type, form.type))) throw new ApiError(409, '')
    } else if (kind.value === 'expenses') {
      const batch = Array.isArray(payload.p_lines)
      const entries = batch ? rows(payload.p_lines) : [object(payload.p_payload)]
      const channel = str(object(batch ? payload.p_base : payload.p_payload).payment_channel)
      const categories = await dictionaryOptions(token, 'tmsExpenseClassification')
      if (entries.some(row => (batch || row.expense_classification !== original.value.expense_classification) &&
          !activeChoice(categories, str(row.expense_classification)))) throw new ApiError(409, '')
      if (channel && channel !== original.value.payment_channel &&
          !activeChoice(await dictionaryOptions(token, 'tmsExpensePaymentChannel'), channel)) throw new ApiError(409, '')
    }
    if (id.value) {
      const latest = await settlementRecord(token, invoice.value ? 'invoice' : 'expenses', id.value)
      if (latest.update_time !== original.value.update_time || latest.status !== original.value.status ||
        latest.audit_status !== original.value.audit_status || latest.settlement_status !== original.value.settlement_status ||
        JSON.stringify(latest.field_access) !== JSON.stringify(original.value.field_access)) throw new ApiError(409, '')
    }
  }, token => writeSettlement(token, name, payload), '草稿已保存', '保存失败，请核对单号、关联记录和金额后重试。')
}

function removeLink(index: number) {
  if (!locked.value && editAmounts.value) selected.value = selected.value.filter((_, i) => i !== index)
}
function save() {
  if (locked.value) return
  const partyId = party.value[0]?.id
  if (!partyId) { failure.value = '请选择' + partyLabel.value + '。'; return }
  const remark = form.remark.trim() || null
  if (!invoice.value) {
    if (!validPeriod.value) { failure.value = '请核对对账期间。'; return }
    if (!selected.value.length) { failure.value = '请选择' + sourceLabel.value + '。'; return }
    const ids = selected.value.map(r => r.id)
    void submit(customer.value ? 'tms_create_customer_statement_by_orders_secure' : 'tms_create_carrier_statement_secure', {
      ...(customer.value ? { p_customer_id: partyId, p_order_ids: ids } : { p_carrier_id: partyId, p_cost_ids: ids }),
      p_period_start: form.start, p_period_end: form.end, p_statement_no: form.number.trim() || null, p_remark: remark
    })
    return
  }
  if ((!activeChoice(directions.value, form.direction) && form.direction !== original.value.direction) ||
      (!activeChoice(types.value, form.type) && form.type !== original.value.invoice_type)) {
    failure.value = '请核对发票方向和类型是否已启用。'
    return
  }
  if (!form.invoiceNo.trim() || !isIsoCalendarDate(form.date)) { failure.value = '请填写发票号码并核对开票日期。'; return }
  if (editAmounts.value) {
    failure.value = invoiceError(form.net, form.tax, form.rate, selected.value, amounts.value)
    if (failure.value) return
  }
  const prior = Array.isArray(original.value.attachments) ? original.value.attachments : []
  void submit('save_tms_invoice_secure', {
    p_invoice_id: id.value || null, p_direction: form.direction, p_invoice_type: form.type,
    p_customer_id: customer.value ? partyId : null, p_carrier_id: customer.value ? null : partyId,
    p_invoice_title: form.invoiceTitle.trim() || null, p_tax_number: form.taxNumber.trim() || null,
    p_invoice_code: form.invoiceCode.trim() || null, p_invoice_no: form.invoiceNo.trim(), p_issue_date: form.date,
    // Non-editable amounts and links are restored from the locked row by the secure RPC.
    p_tax_rate: accessEdit('invoiceAmounts') ? form.rate : null,
    p_amount_excluding_tax: accessEdit('invoiceAmounts') ? form.net : null,
    p_tax_amount: accessEdit('invoiceAmounts') ? form.tax : null,
    p_total_amount: accessEdit('invoiceAmounts') ? grand.value : null,
    p_remark: remark, p_invoice_record_no: form.number.trim() || null,
    p_attachments: urls.value.map(url => prior.find(a => object(a).url === url) ?? {
      url, name: url.split('?')[0].split('/').pop() || '发票附件', category: 'invoice_image'
    }),
    p_statement_links: accessEdit('invoiceAmounts')
      ? selected.value.map(o => ({ statementId: o.id, linkedAmount: amounts.value[o.id] || null })) : []
  })
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName]">
    <MobileTopBar :title="title" show-back capsule="always" guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <MobilePageSkeleton v-if="!data || !tenant" :error="error" @retry="load" />
      <CostForm v-else-if="kind === 'expenses'" :classes="classes" :channels="channels" :tenant="tenant" :items="data.items" :reload-items="reloadItems" :original="original" :disabled="locked"
        :failure="failure" :saving="saving" @dirty="dirty = true" @busy="uploading = $event" @submit="submit" />
      <template v-else>
        <MobileGlassCard>
          <view class="shipper-stack">
            <MobileField v-if="invoice" field="direction" label="发票方向" required>
              <MobileSelect v-model="form.direction" field="direction" label="发票方向" :options="directions" :clearable="false"
                placeholder="选择方向" :disabled="locked || !editParty" />
            </MobileField>
            <MobileField field="counterparty" :label="partyLabel" required>
              <RecordPicker v-model="party" :label="partyLabel" :scope="{ source: customer ? 'customer' : 'carrier', tenant }" :disabled="locked || !editParty" />
            </MobileField>
            <template v-if="invoice">
              <MobileField field="invoiceType" label="发票类型" required>
                <MobileSelect v-model="form.type" field="invoiceType" label="发票类型" :options="types" placeholder="选择类型" :disabled="locked" :clearable="false" />
              </MobileField>
              <MobileField v-model="form.invoiceNo" field="invoiceNo" label="发票号码" required placeholder="按票面填写" :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'invoiceNo')" />
              <MobileDateField v-model="form.date" field="issueDate" label="开票日期" required :disabled="locked" no-bottom-space />
            </template>
            <template v-else>
              <MobileDateField v-model="form.start" field="start" label="对账开始日期" required :disabled="locked" />
              <MobileDateField v-model="form.end" field="end" label="对账结束日期" :min="form.start" required :disabled="locked" no-bottom-space />
              <text v-if="!validPeriod" class="shipper-error">请核对对账起止日期。</text>
            </template>
          </view>
        </MobileGlassCard>
        <MobileGlassCard v-if="invoice && editAmounts">
          <view class="shipper-stack">
            <MobileField v-model="form.net" field="net" label="不含税金额（元）" required placeholder="0.00" inputmode="decimal"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'net')" />
            <MobileField v-model="form.rate" field="rate" label="税率（%）" required inputmode="decimal" placeholder="填写百分比" :disabled="locked"
              :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'rate')" />
            <MobileField v-model="form.tax" field="tax" label="税额（元）" required inputmode="decimal" placeholder="自动计算，可按票面修改"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'tax')" no-bottom-space />
            <text class="mobile-row__label">价税合计　{{ grand ? formatCnyAmount(grand) : '—' }}</text>
          </view>
        </MobileGlassCard>
        <text v-else-if="invoice" class="shipper-copy">当前发票金额已锁定{{ grand ? '，价税合计 ' + formatCnyAmount(grand) : '' }}。</text>
        <MobileGlassCard v-if="!invoice || editAmounts">
          <view class="shipper-stack">
            <MobileField field="source" :label="sourceLabel" :required="!invoice" no-bottom-space>
              <text v-if="!party.length" class="shipper-copy">请先选择{{ partyLabel }}。</text>
              <text v-else-if="!validPeriod" class="shipper-copy">请先核对对账起止日期。</text>
              <RecordPicker v-else v-model="selected" :label="sourceLabel" :scope="{ source, tenant, party: party[0]?.id, direction: form.direction, start: form.start, end: form.end }"
                multiple :disabled="locked" />
            </MobileField>
            <template v-for="(item, i) in selected" :key="item.id">
              <MobileField v-if="invoice" v-model="amounts[item.id]" :field="'allocation-' + item.id" :label="item.name"
                inputmode="decimal" :hint="'关联金额上限 ' + formatCnyAmount(item.amount)" required :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'allocation-' + item.id)" />
              <view v-else class="mobile-row mobile-row--static mobile-row--stack-amount">
                <text class="mobile-row__body mobile-row__label">{{ item.name }}</text>
                <text class="mobile-amount">{{ item.amount ? formatCnyAmount(item.amount) : '金额不可见' }}</text>
              </view>
              <MobileAction v-if="invoice" variant="link" :aria-label="'取消关联' + item.name" :disabled="locked"
                @click="removeLink(i)">取消关联</MobileAction>
            </template>
            <text v-if="selected.length" class="mobile-row__label">{{ invoice ? '关联' : '对账' }}合计　{{ linked ? formatCnyAmount(linked) : '—' }}</text>
          </view>
        </MobileGlassCard>
        <MobileGlassCard>
          <view class="shipper-stack">
            <template v-if="invoice">
              <MobileField v-model="form.invoiceTitle" field="invoiceTitle" label="发票抬头" placeholder="选填" :disabled="locked"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'invoiceTitle')" />
              <MobileField v-if="accessEdit('taxIdentity')" v-model="form.taxNumber" field="taxNumber" label="纳税人识别号" placeholder="选填"
                :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'taxNumber')" />
              <MobileField v-model="form.invoiceCode" field="invoiceCode" label="发票代码" placeholder="选填"
                :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'invoiceCode')" />
            </template>
            <MobileField v-if="!id" v-model="form.number" field="number" :label="invoice ? '登记单号' : '对账单号'" placeholder="自动编号时留空"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'number')" />
            <MobileField v-model="form.remark" field="remark" label="备注" placeholder="选填" :maxlength="500" :disabled="locked"
              :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'remark')" no-bottom-space />
            <BusinessAttachments v-if="invoice && accessEdit('invoiceAttachments')" v-model="urls" :tenant-id="tenant"
              :disabled="locked" @busy="uploading = $event" />
          </view>
        </MobileGlassCard>
        <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
        <MobileAction block tone="primary" :loading="saving" :disabled="locked" @click="save">保存草稿</MobileAction>
        <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      </template>
    </view>
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的单据？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
