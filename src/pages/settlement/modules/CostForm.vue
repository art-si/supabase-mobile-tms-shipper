<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { isIsoCalendarDate, localIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { formatCnyAmount } from '@mobile-core/money'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileGlassDisclosure from '@mobile-core/components/MobileGlassDisclosure.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import { usePageResource } from '@/composables/useShipper'
import { useAuthStore } from '@/stores/auth'
import { object, rows, type Row } from '@/api/business'
import { activeChoice, defaultChoice, type Choice } from '@/api/directory/dictionary'
import { rpc } from '@/api/staff/staff'
import { option } from '@/api/finance/settlement'
import { str } from '@/utils/order/business'
import { access, cents, costLine, decimal, type Line, type Option } from '@/utils/finance/settlement'
import RecordPicker from '@/components/business/records/RecordPicker/index.vue'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{
  classes: Choice[]; channels: Choice[]; items: { id: string; name: string }[]; reloadItems: () => Promise<void>
  tenant: string; original: Row; failure: string; disabled: boolean; saving: boolean
}>()
const emit = defineEmits<{ dirty: []; busy: [value: boolean]; submit: [name: string, payload: Row] }>()
const auth = useAuthStore()
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => !props.disabled)
const record = props.original
const editing = !!record.id
const editable = (field: string) => !editing || access(record, field) === 'edit'
const editMoney = editable('costAmounts')
const editPayee = editable('paymentDetails')
const today = localIsoCalendarDate(Date.now())
let serial = 0
function newLine(row: Row = {}): Line {
  return { uid: ++serial, item: str(row.expense_item_id), amount: str(row.amount), date: str(row.occurred_on) || today,
    quantity: str(row.quantity), price: str(row.unit_price), remark: str(row.remark), number: str(row.cost_no),
    classification: str(row.expense_classification) || defaultChoice(props.classes, 'normal') }
}
const lines = ref<Line[]>([newLine(record)])
const total = computed(() => decimal(lines.value.reduce((sum, item) => sum + cents(item.amount), 0)))
const waybills = ref<Option[]>(editing ? [option('waybill', { ...record, id: record.waybill_id })] : [])
const waybill = computed(() => waybills.value[0])
const urls = ref<string[]>(Array.isArray(record.attachments) ? record.attachments.map(str).filter(Boolean) : [])
const form = reactive({ leg: str(record.leg_id) || 'main', provider: str(record.provider_name), payee: str(record.payee_name),
  payeeType: str(record.payee_type) || 'manual', driver: str(record.payee_driver_id), account: str(record.payee_account),
  bank: str(record.payee_bank), channel: str(record.payment_channel), fuel: str(record.fuel_card_id), invoice: str(record.invoice_no),
  meter: str(record.meter_no), location: str(record.expense_location) })
const advanced = ref(editing)
const validation = ref('')
const sources = [{ id: 'manual', name: '手工填写' }, { id: 'driver', name: '运单司机' }]
const legs = usePageResource(async () => {
  const result = await auth.authenticated(token => rpc(token, 'tms_list_waybill_cost_leg_options_secure', { p_waybill_id: waybill.value.id }))
  return rows(result).map(item => ({ id: str(item.id) || 'main', name: str(item.name) }))
}, '暂时无法加载费用归属。')
const cards = usePageResource(async () => {
  const id = waybill.value?.id
  if (!id || form.channel !== '油卡' || !editPayee) return []
  const result = await auth.authenticated(token => rpc(token, 'tms_list_waybill_fuel_card_options_secure', { p_waybill_id: id }))
  return rows(result).map(item => ({ id: str(item.id), name: [str(item.plateNo), str(item.cardNo)].filter(Boolean).join(' · ') }))
    .filter(item => item.id && item.name)
}, '暂时无法加载油卡。')
function reloadCards() {
  const id = waybill.value?.id
  return cards.refresh(() => !!id && waybill.value?.id === id && form.channel === '油卡' && !props.disabled && editPayee)
}
const driver = usePageResource(async () => {
  const waybillId = waybill.value.id
  const row = object(await auth.authenticated(token => rpc(token, 'fms_get_waybill_driver_default_account_secure', {
    p_waybill_id: waybillId, p_cost_id: record.id || null
  })))
  if (waybillId === waybill.value?.id && form.payeeType === 'driver') {
    form.driver = str(row.driver_id)
    form.payee = str(row.invoice_name || row.driver_name)
    form.bank = str(row.bank_name)
    form.account = str(row.bank_account)
  }
  return row
}, '暂时无法读取运单司机的收款信息。')
watch(() => waybill.value?.id, (id, oldId) => {
  legs.reset()
  if (id) void legs.load()
  if (!oldId) return
  form.leg = 'main'
  form.fuel = ''
  form.payeeType = 'manual'
}, { immediate: true })
watch([() => waybill.value?.id, () => form.channel], ([id, channel]) => {
  cards.reset()
  if (id && channel === '油卡' && editPayee) void cards.load()
  else if (editPayee) form.fuel = ''
}, { immediate: true })
watch(() => form.payeeType, type => {
  driver.reset()
  form.driver = form.payee = form.account = form.bank = ''
  if (type === 'driver' && waybill.value) void driver.load()
})
watch([lines, form, urls, waybills], () => {
  emit('dirty')
  validation.value = ''
}, { deep: true })

function validate() {
  if (!waybill.value || waybill.value.row.tenant_id !== props.tenant) return '请选择当前租户的运单。'
  if (!legs.data.value?.some(item => item.id === form.leg)) return '请核对费用归属。'
  if (editPayee && form.channel && form.channel !== record.payment_channel && !activeChoice(props.channels, form.channel)) return '请重新选择支付渠道。'
  if (editPayee && form.channel === '油卡' && !cards.data.value?.some(c => c.id === form.fuel)) return '请选择有效的运单油卡。'
  if (editPayee && form.payeeType === 'driver' && (!form.driver || !form.payee.trim())) return '请确认运单司机和收款人姓名。'
  for (const [index, item] of lines.value.entries()) {
    const label = '第 ' + (index + 1) + ' 笔'
    if (!activeChoice(props.classes, item.classification) && !(editing && index === 0 && item.classification === record.expense_classification)) {
      return label + '请选择启用的费用分类。'
    }
    if (!props.items.some(p => p.id === item.item)) return label + '请选择有效费用项目。'
    if (!isIsoCalendarDate(item.date)) return label + '请填写发生日期。'
    if (!editMoney) continue
    if (!(cents(item.amount) > 0)) return label + '金额须大于零，最多保留两位小数。'
    if ([item.quantity, item.price].some(s => s && !/^\d{1,10}(\.\d{1,4})?$/.test(s))) return label + '请核对数量和单价。'
  }
  return ''
}
function save() {
  if (props.disabled) return
  validation.value = validate()
  if (validation.value) return
  const selected = waybill.value.row
  const cost: Row = {
    waybill_id: waybill.value.id, leg_id: form.leg === 'main' ? null : form.leg,
    carrier_id: selected.carrier_id || null, driver_id: selected.driver_id || null,
    provider_name: form.provider.trim() || null, payee_name: form.payee.trim() || null, payee_type: form.payeeType,
    payee_driver_id: form.driver || null, payee_account: form.account.trim() || null, payee_bank: form.bank.trim() || null,
    payment_channel: form.channel || null, fuel_card_id: form.fuel || null, invoice_no: form.invoice.trim() || null,
    meter_no: form.meter.trim() || null, expense_location: form.location.trim() || null, attachments: urls.value,
    latest_ocr_run_id: record.latest_ocr_run_id, ocr_artifact_id: record.ocr_artifact_id, ocr_status: record.ocr_status
  }
  if (editing && form.location === str(record.expense_location)) {
    for (const key of ['region', 'region_adcode', 'longitude', 'latitude', 'coordinate_system', 'coordinate_source',
      'coordinate_status', 'geocode_provider', 'geocoded_at']) cost['expense_' + key] = record['expense_' + key]
  }
  const entries = lines.value.map(costLine)
  if (entries.length > 1) emit('submit', 'tms_save_waybill_cost_batch_secure', { p_base: cost, p_lines: entries })
  else emit('submit', 'tms_save_waybill_cost_classified_secure', {
    p_id: record.id || null, p_classification: entries[0].expense_classification, p_payload: { ...cost, ...entries[0] }
  })
}
</script>

<template>
  <MobileGlassCard>
    <view class="shipper-stack">
      <MobileField field="waybill" label="关联运单" required no-bottom-space>
        <RecordPicker v-model="waybills" label="运单" :scope="{ source: 'waybill', tenant }" :disabled="disabled || editing" />
      </MobileField>
      <text v-if="waybill?.detail" class="shipper-copy">{{ waybill.detail }}</text>
      <MobileLoadError v-if="legs.error.value" title="费用归属加载失败" :message="legs.error.value" inline @retry="legs.load" />
      <MobileField v-if="(legs.data.value?.length || 0) > 1" field="leg" label="费用归属" no-bottom-space>
        <MobileSelect v-model="form.leg" field="leg" label="费用归属" placeholder="选择归属" :options="legs.data.value || []" :clearable="false" :disabled="disabled" />
      </MobileField>
    </view>
  </MobileGlassCard>
  <MobileGlassCard v-for="(line, i) in lines" :key="line.uid">
    <view class="shipper-stack">
      <view v-if="lines.length > 1" class="mobile-row">
        <text class="mobile-row__body mobile-row__label">费用明细 {{ i + 1 }}</text>
        <MobileAction variant="link" tone="danger" :disabled="disabled" :aria-label="'移除第' + (i + 1) + '笔'" @click="lines.splice(i, 1)">移除</MobileAction>
      </view>
      <MobileField :field="'item-' + i" label="费用项目" required>
        <MobileSelect v-model="line.item" :field="'item-' + i" label="费用项目" :options="items" :disabled="disabled"
          :reload-options="reloadItems" placeholder="选择费用项目" empty-label="没有可选项目，请联系财务。" search-placeholder="搜索名称或编码" />
      </MobileField>
      <MobileField v-if="editMoney" v-model="line.amount" :field="'amount-' + i" label="金额（元）" inputmode="decimal" placeholder="0.00"
        required :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'amount-' + i)" />
      <MobileDateField v-model="line.date" :field="'date-' + i" label="发生日期" required :disabled="disabled" />
      <MobileField :field="'class-' + i" label="费用分类" required>
        <MobileSelect v-model="line.classification" :field="'class-' + i" label="费用分类" placeholder="选择分类"
          :options="classes" :clearable="false" :disabled="disabled" />
      </MobileField>
      <MobileField v-model="line.remark" :field="'remark-' + i" label="备注" placeholder="选填" :disabled="disabled"
        :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'remark-' + i)" no-bottom-space />
    </view>
  </MobileGlassCard>
  <MobileAction v-if="!editing && lines.length < 20" block variant="link"
    :disabled="disabled" @click="lines.push(newLine())">添加明细</MobileAction>
  <MobileGlassDisclosure v-if="editMoney || editPayee || editable('expenseLocation')" v-model="advanced" :disabled="disabled"
    :title="advanced ? '收起补充信息' : '补充支付信息、单价和地点'">
    <view class="shipper-stack">
      <template v-if="editMoney">
        <view v-for="(line, i) in lines" :key="line.uid">
          <text v-if="lines.length > 1" class="mobile-row__label">费用明细 {{ i + 1 }}</text>
          <MobileField v-model="line.quantity" :field="'qty-' + i" label="数量" inputmode="decimal" placeholder="选填"
            :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'qty-' + i)" />
          <MobileField v-model="line.price" :field="'price-' + i" label="单价（元）" inputmode="decimal" placeholder="选填"
            :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'price-' + i)" />
        </view>
      </template>
      <template v-if="editPayee">
        <MobileField field="channel" label="支付渠道">
          <MobileSelect v-model="form.channel" field="channel" label="支付渠道" :options="channels" placeholder="选填" :disabled="disabled" />
        </MobileField>
        <MobileField v-if="form.channel === '油卡'" field="fuel" label="运单油卡" required>
          <text v-if="!waybill" class="shipper-copy">请先选择关联运单。</text>
          <MobileLoadError v-else-if="cards.error.value" title="油卡加载失败" :message="cards.error.value" inline @retry="cards.load" />
          <MobileLoadingStatus v-else-if="cards.busy.value" label="正在读取油卡…" />
          <MobileSelect v-else-if="cards.data.value?.length" v-model="form.fuel" field="fuel" label="运单油卡"
            :options="cards.data.value" :reload-options="reloadCards" placeholder="选择油卡" :disabled="disabled" />
          <view v-else class="shipper-stack">
            <text class="shipper-copy" role="status">该运单没有可用油卡，请核对运单或选择其他支付渠道。</text>
            <MobileAction block variant="link" :disabled="disabled" @click="cards.load">刷新油卡</MobileAction>
          </view>
        </MobileField>
        <MobileField field="payeeType" label="收款对象">
          <MobileSelect v-model="form.payeeType" field="payeeType" label="收款对象" :options="sources" placeholder="选择收款对象"
            :clearable="false" :disabled="disabled || !waybill || driver.busy.value" />
        </MobileField>
        <MobileLoadError v-if="driver.error.value" title="司机收款信息加载失败" :message="driver.error.value" inline @retry="driver.load" />
        <text v-if="form.payeeType === 'driver' && !form.driver && !driver.busy.value" class="shipper-copy">未找到运单司机，请核对运单或手工填写。</text>
        <MobileField v-model="form.payee" field="payee" label="收款人" placeholder="选填" :disabled="disabled || driver.busy.value"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'payee')" />
        <MobileField v-model="form.bank" field="bank" label="开户行" placeholder="选填" :disabled="disabled || driver.busy.value"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'bank')" />
        <MobileField v-model="form.account" field="account" label="收款账号" placeholder="选填" password allow-password-reveal :disabled="disabled || driver.busy.value"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'account')" />
        <MobileField v-model="form.provider" field="provider" label="服务商" placeholder="选填" :disabled="disabled"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'provider')" />
        <MobileField v-model="form.invoice" field="invoice" label="发票号码" placeholder="选填" :disabled="disabled"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'invoice')" />
        <MobileField v-model="form.meter" field="meter" label="计量表号" placeholder="选填" :disabled="disabled"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'meter')" />
      </template>
      <MobileField v-if="editable('expenseLocation')" v-model="form.location" field="location" label="发生地点" placeholder="选填"
        :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'location')" no-bottom-space />
    </view>
  </MobileGlassDisclosure>
  <MobileGlassCard v-if="editable('expenseEvidence')">
    <BusinessAttachments v-model="urls" :tenant-id="tenant" :disabled="disabled" @busy="emit('busy', $event)" />
  </MobileGlassCard>
  <text v-if="editMoney" class="mobile-group-title">{{ lines.length }} 笔费用　合计 {{ total ? formatCnyAmount(total) : '—' }}</text>
  <text v-if="validation || failure" class="shipper-error" role="alert">{{ validation || failure }}</text>
  <MobileAction block tone="primary" :loading="saving" :disabled="disabled || driver.busy.value || legs.busy.value || cards.busy.value" @click="save">保存草稿</MobileAction>
  <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
</template>
