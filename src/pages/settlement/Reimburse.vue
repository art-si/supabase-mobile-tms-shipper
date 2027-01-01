<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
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
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import { usePageResource } from '@/composables/useShipper'
import { rpc } from '@/api/staff/staff'
import { ApiError } from '@/api/supabase'
import { actOnBusiness, object, type Row } from '@/api/business'
import { paymentAccounts, settlementRecord, writeSettlement } from '@/api/finance/settlement'
import { str } from '@/utils/order/business'
import { testPaymentRecord } from '@/utils/finance/expense'
import { access, cents, conversionError, decimal, paymentError, reimbursementAction, type Option } from '@/utils/finance/settlement'
import RecordPicker from '@/components/business/records/RecordPicker/index.vue'
import { activeChoice, defaultChoice, dictionaryOptions, type Choice } from '@/api/directory/dictionary'
import { useSettlement } from '../../composables/useSettlement'

const { auth, tenant, themeName, theme, locked, dirty, saving, uploading, failure, permitted,
  leaveOpen, confirmBack, settleLeave, check, commit } = useSettlement()
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => !!tenant.value)
const today = localIsoCalendarDate(Date.now())
const canRead = computed(() => auth.permits('reimbursement'))
const canConvert = computed(() => permitted('Convert'))
const converting = ref(false)
const selected = ref<Option[]>([])
const document = ref<Option[]>([])
const urls = ref<string[]>([])
const confirm = ref(false)
const form = reactive({ method: 'bank_transfer', source: 'manual', driver: '', payee: '', bank: '', account: '', amount: '',
  date: today, fund: '', reference: '', remark: '', number: '' })
const methods = ref<Choice[]>([])
const statusNames: Record<string, string> = {
  draft: '草稿', rejected: '已驳回', submitted: '待审批', pending: '审批中', approved: '已审核',
  paid: '已付款', partially_paid: '部分付款', voided: '已作废'
}
const total = computed(() => decimal(selected.value.reduce((sum, o) => sum + cents(o.amount), 0)))
const sources = computed(() => {
  const choices = [{ id: 'manual', name: '手工指定' }]
  if (!selected.value.length || selected.value.some(o => access(o.row, 'paymentDetails') === 'hidden')) return choices
  if (selected.value.every(o => o.row.payee_type === 'driver' && o.row.payee_driver_id &&
    o.row.payee_driver_id === selected.value[0].row.payee_driver_id)) choices.push({ id: 'cost_driver', name: '费用收款司机' })
  choices.push({ id: 'current_driver', name: '运单当前司机' })
  return choices
})
let validEntry = false
const { data, error, load } = usePageResource(async () => {
  if (!validEntry) throw new ApiError(403, '')
  const scope = await check('')
  if (!canConvert.value && !canRead.value) throw new ApiError(403, '')
  if (canConvert.value) {
    methods.value = await auth.authenticated(token => dictionaryOptions(token, 'tmsCashPaymentMethod'))
    form.method = defaultChoice(methods.value, form.method)
  }
  tenant.value = scope
  converting.value = !canRead.value
  return true
}, '暂时无法读取报销资料，请核对账号权限。')
onLoad(query => {
  validEntry = !query?.demo
  if (auth.guard()) void load()
})
const driver = usePageResource(async () => {
  const first = selected.value[0]
  const info = object(await auth.authenticated(token => rpc(token, 'fms_get_waybill_driver_default_account_secure',
    { p_waybill_id: first.row.waybill_id, p_cost_id: first.id })))
  if (form.source === 'current_driver' && selected.value[0] === first) {
    form.driver = str(info.driver_id)
    form.payee = str(info.invoice_name || info.driver_name)
    form.bank = str(info.bank_name)
    form.account = str(info.bank_account)
  }
  return info
}, '暂时无法读取司机信息，请重试。')
watch(selected, () => { form.source = 'manual' })
watch(() => form.source, source => {
  driver.reset()
  form.payee = form.bank = form.account = form.driver = ''
  if (source === 'current_driver') void driver.load()
  if (source === 'cost_driver') {
    const row = selected.value[0].row
    form.driver = str(row.payee_driver_id)
    form.payee = str(row.payee_name)
    form.bank = str(row.payee_bank)
    form.account = str(row.payee_account)
  }
})
const detail = usePageResource(async () => {
  const id = document.value[0].id
  const row = await auth.authenticated(token => settlementRecord(token, 'reimburse', id))
  if (!canRead.value || row.source_type !== 'waybill' || row.tenant_id !== tenant.value) throw new ApiError(403, '')
  return row
}, '无法读取该报销单，请核对单据状态或权限。')
const funds = usePageResource(() => auth.authenticated(token => paymentAccounts(token, tenant.value)), '资金账户加载失败，请重试。')
const current = detail.data
function refreshFunds() {
  const record = current.value
  const scope = tenant.value
  return funds.refresh(() => !!record && current.value === record && tenant.value === scope &&
    action.value === 'Pay' && !locked.value && !confirm.value)
}
const details = computed(() => {
  const list = current.value?.items
  if (!Array.isArray(list)) return []
  return list.map(item => {
    const row = object(item)
    const amount = decimal(cents(row.amount_snapshot))
    return {
      title: str(row.expense_item_name_snapshot) || '费用明细',
      cost: str(row.cost_no_snapshot),
      waybill: str(row.waybill_no_snapshot),
      amount: amount ? formatCnyAmount(amount) : '',
    }
  })
})
const evidence = computed(() => Array.isArray(current.value?.basis_urls) ? current.value.basis_urls.map(str).filter(Boolean) : [])
const action = computed(() => converting.value ? 'Convert' : current.value ? reimbursementAction(current.value, auth.staffButtons) : '')
const missingFunds = computed(() => action.value === 'Pay' && !funds.data.value?.length)
const label = computed(() => action.value === 'Convert' ? '生成报销单' : action.value === 'Pay' ? '登记付款' : '提交审批')
const recipient = computed(() => {
  const row = current.value || {}
  return [str(row.payee_name), str(row.payee_bank), str(row.payee_account) && '尾号 ' + str(row.payee_account).slice(-4)].filter(Boolean).join(' · ')
})
const confirmation = computed(() => {
  if (action.value === 'Convert') return selected.value.length + ' 笔费用合计 ' + formatCnyAmount(total.value) + '，收款人 ' + form.payee
  const title = str(current.value?.reimbursement_no) + ' · ' + recipient.value
  return action.value === 'Pay' ? title + '，从' + funds.data.value?.find(o => o.id === form.fund)?.name +
    '登记已付款 ' + formatCnyAmount(form.amount) + '。仅登记账务，请先确认实际转账已完成。' : title + '，报销金额 ' + formatCnyAmount(str(current.value?.total_amount))
})
watch(document, () => {
  detail.reset()
  funds.reset()
  form.amount = form.fund = form.number = form.reference = form.remark = ''
  form.date = today
  urls.value = []
  dirty.value = false
  if (document.value.length) void detail.load()
})
watch(current, row => {
  if (!row || action.value !== 'Pay') return
  form.amount = decimal(cents(row.remaining_amount))
  dirty.value = false
  void funds.load()
})
watch([form, selected, urls], () => { if (data.value) { dirty.value = true; failure.value = '' } }, { deep: true, flush: 'sync' })
function validate() {
  if (!action.value) return '请核对单据状态和操作权限。'
  if (action.value !== 'Submit' && !isIsoCalendarDate(form.date)) return '请填写正确的付款日期。'
  if (action.value === 'Convert') {
    const error = conversionError(selected.value.map(o => o.row), tenant.value)
    if (error) return error
    if (form.source !== 'manual' && !form.driver) return '请核对收款司机，或手工填写实际收款人。'
    if (!form.payee.trim()) return '请填写收款人。'
    if (!activeChoice(methods.value, form.method)) return '请选择启用的付款方式。'
    if (testPaymentRecord({ bank_name: form.bank, bank_account: form.account })) return '请填写实际收款账户。'
    if (form.method === 'bank_transfer' && (!form.bank.trim() || !form.account.trim())) return '银行转账请填写开户行和收款账号。'
  } else if (action.value === 'Pay') {
    if (!funds.data.value?.some(o => o.id === form.fund)) return '请选择付款账户。'
    return paymentError(current.value || {}, form.amount, form.reference)
  }
  return ''
}
function ask() {
  if (locked.value || missingFunds.value) return
  failure.value = validate()
  confirm.value = !failure.value
}
async function save() {
  if (locked.value) return
  failure.value = validate()
  const decision = action.value
  if (!decision || failure.value) return
  const record = current.value || {}
  const costs = selected.value.map(o => o.row)
  async function preflight(token: string) {
    if (decision === 'Convert') {
      if (!activeChoice(await dictionaryOptions(token, 'tmsCashPaymentMethod'), form.method)) throw new ApiError(409, '')
      const fresh: Row[] = []
      for (let i = 0; i < costs.length; i += 5) {
        const batch = await Promise.all(costs.slice(i, i + 5).map(c => settlementRecord(token, 'expenses', str(c.id))))
        fresh.push(...batch)
      }
      if (conversionError(fresh, tenant.value) || fresh.some((r, i) => r.update_time !== costs[i].update_time ||
        cents(r.amount) !== cents(costs[i].amount) || r.waybill_id !== costs[i].waybill_id)) throw new ApiError(409, '')
      return
    }
    const latest = await settlementRecord(token, 'reimburse', str(record.id))
    if (!canRead.value || latest.tenant_id !== tenant.value || decision !== reimbursementAction(latest, auth.staffButtons) ||
      ['status', 'update_time', 'payee_bank', 'payee_account', 'payee_name', 'payment_method', 'remaining_amount', 'total_amount']
        .some(field => latest[field] !== record[field])) throw new ApiError(409, '')
    if (decision === 'Pay' && !(await paymentAccounts(token, tenant.value)).some(o => o.id === form.fund &&
      o.name === funds.data.value?.find(old => old.id === o.id)?.name)) throw new ApiError(409, '')
  }
  const number = form.number.trim() || null
  const remark = form.remark.trim() || null
  await commit(decision, preflight, async token => {
    if (decision === 'Submit') {
      const result = await actOnBusiness(token, 'reimbursement', record, str(record.reimbursement_no), 'submit', '')
      if (!result) throw new ApiError(502, '')
    } else if (decision === 'Pay') {
      await writeSettlement(token, 'execute_fms_expense_reimbursement_secure', {
        p_reimbursement_id: record.id, p_fund_account_id: form.fund, p_payment_date: form.date, p_amount: decimal(cents(form.amount)),
        p_bank_reference: form.reference.trim() || null, p_voucher_urls: urls.value, p_remark: remark, p_payment_no: number
      })
    } else {
      await writeSettlement(token, 'create_tms_expense_reimbursement_with_driver_secure', {
        p_cost_ids: costs.map(c => c.id), p_payee_source: form.source, p_payee_driver_id: form.driver || null,
        p_payee_name: form.payee.trim(), p_payee_bank: form.bank.trim() || null, p_payee_account: form.account.trim() || null,
        p_planned_payment_date: form.date, p_payment_method: form.method, p_basis_urls: urls.value, p_remark: remark, p_reimbursement_no: number
      })
    }
  }, decision === 'Pay' ? '付款已登记' : decision === 'Submit' ? '已提交审批' : '报销草稿已生成', '操作失败，请核对单据、付款信息和权限。')
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName]">
    <MobileTopBar :title="converting ? '费用转报销' : '运单费用报销'" show-back capsule="always" guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <MobilePageSkeleton v-if="!data || !tenant" :error="error" @retry="load" />
      <template v-else>
        <MobileAction v-if="!converting && canConvert && !document.length" block variant="link"
          :disabled="locked" @click="converting = true">费用转报销</MobileAction>
        <template v-if="converting">
          <MobileGlassCard>
            <view class="shipper-stack">
              <MobileField field="costs" label="已审核费用" required no-bottom-space>
                <RecordPicker v-model="selected" :scope="{ source: 'convert', tenant }" label="运单费用" multiple :disabled="locked || driver.busy.value" />
              </MobileField>
              <text v-if="!selected.length" class="shipper-copy">可合并同一运单下已审核、未结算的费用。</text>
              <view v-for="item in selected" :key="item.id" class="mobile-row mobile-row--static mobile-row--stack-amount">
                <text class="mobile-row__body mobile-row__label">{{ item.name }}</text>
                <text class="mobile-amount">{{ formatCnyAmount(item.amount) }}</text>
              </view>
              <text v-if="selected.length" class="mobile-row__label">报销合计　{{ formatCnyAmount(total) }}</text>
            </view>
          </MobileGlassCard>
          <MobileGlassCard>
            <view class="shipper-stack">
              <MobileField field="method" label="付款方式" required>
                <MobileSelect v-model="form.method" field="method" label="付款方式" placeholder="选择付款方式" :options="methods" :clearable="false" :disabled="locked" />
              </MobileField>
              <MobileField v-if="sources.length > 1" field="source" label="收款对象" required>
                <MobileSelect v-model="form.source" field="source" label="收款对象" placeholder="选择收款对象" :options="sources" :clearable="false" :disabled="locked || driver.busy.value" />
              </MobileField>
              <MobileLoadError v-if="driver.error.value" title="读取失败" :message="driver.error.value" inline @retry="driver.load" />
              <MobileField v-model="form.payee" field="payee" label="收款人" placeholder="填写实际收款人" required
                :disabled="locked || driver.busy.value" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'payee')" />
              <MobileField v-model="form.bank" field="bank" label="开户行" placeholder="银行及支行" :required="form.method === 'bank_transfer'"
                :disabled="locked || driver.busy.value" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'bank')" />
              <MobileField v-model="form.account" field="account" label="收款账号" placeholder="填写收款账号" :required="form.method === 'bank_transfer'"
                :disabled="locked || driver.busy.value" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'account')" password allow-password-reveal no-bottom-space />
            </view>
          </MobileGlassCard>
        </template>
        <template v-else>
          <MobileGlassCard>
            <view class="shipper-stack">
              <MobileField field="reimbursement" label="运单报销单" required no-bottom-space>
                <RecordPicker v-model="document" :scope="{ source: 'reimburse', tenant }" label="报销单" :disabled="locked || dirty" />
              </MobileField>
              <text v-if="!document.length" class="shipper-copy">选择草稿提交审批，或选择已通过的报销单登记付款。</text>
              <MobilePageSkeleton v-else-if="!current" :error="detail.error.value" @retry="detail.load" />
              <template v-else>
                <text class="mobile-row__label">{{ statusNames[str(current.status)] || '处理中' }}</text>
                <text v-if="recipient" class="shipper-copy">收款人　{{ recipient }}</text>
                <view v-for="(line, i) in details" :key="i">
                  <view class="mobile-row mobile-row--static mobile-row--stack-amount">
                    <text class="mobile-row__body mobile-row__label">{{ line.title }}</text>
                    <text v-if="line.amount" class="mobile-amount">{{ line.amount }}</text>
                  </view>
                  <text v-if="line.cost" class="shipper-copy">费用单号　{{ line.cost }}</text>
                  <text v-if="line.waybill" class="shipper-copy">运单号　{{ line.waybill }}</text>
                </view>
                <BusinessAttachments v-if="evidence.length" :model-value="evidence" :tenant-id="tenant" readonly />
                <text v-if="decimal(cents(current.remaining_amount))" class="mobile-row__label">待付余额　{{ formatCnyAmount(str(current.remaining_amount)) }}</text>
                <text v-if="!action" class="shipper-copy">当前单据状态或权限下没有可执行的操作。</text>
              </template>
            </view>
          </MobileGlassCard>
          <MobileGlassCard v-if="action === 'Pay'">
            <view class="shipper-stack">
              <MobileLoadError v-if="funds.error.value" title="读取失败" :message="funds.error.value" inline @retry="funds.load" />
              <MobileField v-else field="fund" label="付款账户" required>
                <text v-if="funds.busy.value" class="shipper-copy" role="status">正在读取资金账户…</text>
                <MobileSelect v-else-if="funds.data.value?.length" v-model="form.fund" field="fund" label="付款账户" :options="funds.data.value"
                  placeholder="选择资金账户" :reload-options="refreshFunds" :disabled="locked" />
                <view v-else class="shipper-stack">
                  <text class="shipper-copy" role="status">没有可用的本位币资金账户，请联系财务。</text>
                  <MobileAction block variant="link" :disabled="locked" @click="funds.load">刷新付款账户</MobileAction>
                </view>
              </MobileField>
              <MobileField v-model="form.amount" field="amount" label="实际付款金额（元）" inputmode="decimal" placeholder="0.00"
                required :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'amount')" />
              <MobileField v-model="form.reference" field="reference" label="交易流水号" placeholder="填写银行或支付凭证流水"
                :required="current?.payment_method === 'bank_transfer'" :disabled="locked" :adjust-position="adjustPosition"
                @keyboard="fieldKeyboard($event, 'reference')" no-bottom-space />
            </view>
          </MobileGlassCard>
        </template>
        <MobileGlassCard v-if="converting || action === 'Pay'">
          <view class="shipper-stack">
            <MobileDateField v-model="form.date" field="date" :label="converting ? '计划付款日期' : '实际付款日期'" required :disabled="locked" />
            <MobileField v-model="form.number" field="number" :label="converting ? '报销单号' : '付款单号'" placeholder="自动编号时留空"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'number')" />
            <MobileField v-model="form.remark" field="remark" label="备注" placeholder="选填" :maxlength="500"
              :disabled="locked" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'remark')" no-bottom-space />
            <BusinessAttachments v-model="urls" :tenant-id="tenant" :disabled="saving" @busy="uploading = $event" />
          </view>
        </MobileGlassCard>
        <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
        <MobileAction v-if="action" block tone="primary" :loading="saving" :disabled="locked || driver.busy.value || funds.busy.value || missingFunds" @click="ask">{{ label }}</MobileAction>
        <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      </template>
    </view>
    <MobileConfirmDialog v-model="confirm" :title="'确认' + label + '？'" :message="confirmation" :confirm-text="label" :destructive="false" @confirm="save" />
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的单据？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
