<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import { usePickerSearch } from '@mobile-core/picker-search'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import { orderSession, bookingContracts, bookingContractLines, bookingMessage } from '@/api/orders/staff-booking'
import type { ContractLine, OrderContract } from '@/utils/order/staff-booking'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ tenant: string; customer: string; contract: OrderContract | null; mode: 'contracts' | 'lines'; used: string[] }>()
const emit = defineEmits<{ apply: [contract: OrderContract, rows: ContractLine[]] }>()
const session = orderSession()
// A tap only previews another contract. Dismissing the sheet must leave the order untouched.
const preview = ref<OrderContract | null>(null)
const current = computed(() => preview.value ?? props.contract)
const showLines = computed(() => Boolean(preview.value) || props.mode === 'lines')
const changing = computed(() => !!preview.value && preview.value.id !== props.contract?.id)
const usedKeys = computed(() => new Set(changing.value ? [] : props.used))
const choice = ref<ContractLine[]>([])
const context = [() => props.tenant, () => props.mode, () => props.customer, () => props.contract?.id]
watch([open, ...context], () => { preview.value = null }, { flush: 'sync' })
const scope = [...context, () => preview.value?.id]
const {
  term: keyword, keyboard, records, next, busy, refreshing, moreBusy, error, moreError,
  autoKey, search, reload, append,
} = usePickerSearch<OrderContract | ContractLine>(open, {
  scope, explain: bookingMessage,
  async read(text, offset) {
    if (!showLines.value) return bookingContracts(session, props.tenant, props.customer, text, offset)
    if (!current.value) return { records: [], next: null }
    return bookingContractLines(session, props.tenant, current.value.id, text, offset)
  },
})
watch([open, ...scope], () => { choice.value = [] })
watch(error, message => {
  if (message && !records.value.length) choice.value = []
})
const options = computed(() => records.value.filter((row): row is OrderContract => 'customerId' in row))
const details = computed(() => records.value.filter((row): row is ContractLine => 'contractId' in row))
const blocked = computed(() => busy.value || refreshing.value || moreBusy.value || Boolean(error.value))
watch(details, rows => {
  if (!rows.length || !choice.value.length) return
  const fresh = new Map(rows.filter(row => row.contractId === current.value?.id).map(row => [row.id, row] as const))
  choice.value = choice.value.map(line => fresh.get(line.id) ?? line)
})
const selected = computed(() => new Set([...usedKeys.value, ...choice.value.map(line => line.id)]))
const available = computed(() => choice.value.filter(line =>
  line.contractId === current.value?.id && !usedKeys.value.has(line.id)))
const detailList = computed(() => details.value.map(row => ({ row, disabled: usedKeys.value.has(row.id), checked: selected.value.has(row.id) })))
const canApply = computed(() => showLines.value && !blocked.value && (changing.value || available.value.length > 0))
function pick(row: OrderContract) {
  if (open.value && !showLines.value && !blocked.value && options.value.includes(row) && row.customerId === props.customer) preview.value = row
}
function toggle(row: ContractLine) {
  if (!open.value || blocked.value || !details.value.includes(row) || row.contractId !== current.value?.id || usedKeys.value.has(row.id)) return
  choice.value = selected.value.has(row.id) ? choice.value.filter(line => line.id !== row.id) : [...choice.value, row]
}
function add() {
  if (!open.value || !canApply.value || !current.value || current.value.customerId !== props.customer) return
  emit('apply', current.value, available.value)
  open.value = false
}
</script>
<template>
  <MobileBottomSheet v-model="open" :title="showLines ? '选择合同货物' : '选择运输合同'"
    :trigger-id="mode === 'contracts' ? 'booking-contract' : 'booking-contract-lines'" :keyboard-height="keyboard"
    close-label="关闭合同选择" root-portal material="glass" glass-controls :initial-snap="0.75" :hide-footer="!showLines"
    :refreshable="!moreBusy" :refreshing="refreshing" @refresh="!refreshing && reload(true)" @reach-bottom="append(true)">
    <template #toolbar>
      <MobileSearch v-model="keyword" name="booking-contract-search" :label="showLines ? '搜索合同货物' : '搜索合同'"
        :placeholder="showLines ? '货物名称或编码' : '合同编号或名称'" liquid live fit-keyboard @keyboard="keyboard = $event" @search="search" />
    </template>
    <view class="contract-list shipper-stack">
      <text v-if="showLines && current" class="mobile-row__detail">{{ current.number || current.name }}</text>
      <MobileLoadError v-if="error" inline title="无法加载合同资料" :message="error" @retry="reload()" />
      <MobileLoadingStatus v-else-if="busy && !options.length && !details.length" block label="正在读取合同资料…" />
      <view v-if="!showLines && options.length" class="mobile-group">
        <MobileAction v-for="(row, index) in options" :key="row.id" variant="row" class="mobile-row" :disabled="blocked" :aria-pressed="contract?.id === row.id" @click="pick(row)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body"><text class="mobile-row__label">{{ row.name || row.number }}</text><text v-if="row.name && row.number && row.name !== row.number" class="mobile-row__detail">{{ row.number }}</text></view>
          <MobileSelectionMark :selected="contract?.id === row.id" />
        </MobileAction>
      </view>
      <view v-if="showLines && details.length" class="mobile-group">
        <MobileAction v-for="(item, index) in detailList" :key="item.row.id" variant="row" class="mobile-row" :disabled="blocked || item.disabled" :aria-pressed="item.checked" @click="toggle(item.row)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body"><text class="mobile-row__label">{{ item.row.name }}</text>
            <text class="mobile-row__detail">{{ item.row.unitPrice === null ? '单价未提供' : '合同单价 ¥' + item.row.unitPrice }}{{ item.row.unit ? ' / ' + item.row.unit : '' }}</text>
          </view><MobileSelectionMark multiple :selected="item.checked" />
        </MobileAction>
      </view>
      <MobileListFooter v-if="!error && !busy && (next !== null || moreError)" auto-load :auto-load-key="autoKey"
        :loading="moreBusy" :can-load-more="next !== null" :error="moreError" @more="append" />
      <text v-else-if="!error && !busy && !options.length && !details.length" class="mobile-row__detail" role="status">{{ showLines ? '未找到匹配的合同货物' : '未找到此客户的有效运输合同' }}</text>
    </view>
    <template #footer>
      <text v-if="changing && used.length" class="mobile-row__detail">确认后将移除原合同的 {{ used.length }} 项货物，并重算运费。</text>
      <MobileAction tone="primary" block :disabled="!canApply" @click="add">{{ changing && !available.length ? '仅关联合同' : '添加所选货物（' + available.length + '）' }}</MobileAction>
    </template>
  </MobileBottomSheet>
</template>
<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.contract-list { @include native-layout.sheet-content-insets(12px, 12px); }
</style>

