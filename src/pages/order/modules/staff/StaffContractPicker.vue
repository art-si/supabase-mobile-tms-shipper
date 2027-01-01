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
const emit = defineEmits<{ select: [contract: OrderContract]; add: [rows: ContractLine[]] }>()
const session = orderSession()
const choice = ref<ContractLine[]>([])
const scope = [() => props.tenant, () => props.mode, () => props.customer, () => props.contract?.id]
const {
  term: keyword, keyboard, records, next, busy, refreshing, moreBusy, error, moreError,
  autoKey, search, reload, append,
} = usePickerSearch<OrderContract | ContractLine>(open, {
  scope, explain: bookingMessage,
  async read(text, offset) {
    if (props.mode === 'contracts') return bookingContracts(session, props.tenant, props.customer, text, offset)
    if (!props.contract) return { records: [], next: null }
    return bookingContractLines(session, props.tenant, props.contract.id, text, offset)
  },
})
watch([open, ...scope], () => { choice.value = [] })
watch(error, message => {
  if (message && !records.value.length) choice.value = []
})
const options = computed(() => records.value.filter((row): row is OrderContract => 'customerId' in row))
const details = computed(() => records.value.filter((row): row is ContractLine => 'contractId' in row))
const selected = computed(() => new Set([...props.used, ...choice.value.map(line => line.id)]))
const available = computed(() => choice.value.filter(line =>
  line.contractId === props.contract?.id && !props.used.includes(line.id)))
const detailList = computed(() => details.value.map(row => ({ row, disabled: props.used.includes(row.id), checked: selected.value.has(row.id) })))
function pick(row: OrderContract) {
  if (open.value && options.value.includes(row) && row.customerId === props.customer) emit('select', row)
}
function toggle(row: ContractLine) {
  if (!open.value || !details.value.includes(row) || !props.contract || row.contractId !== props.contract.id || props.used.includes(row.id)) return
  choice.value = selected.value.has(row.id) ? choice.value.filter(line => line.id !== row.id) : [...choice.value, row]
}
function add() {
  if (!open.value || error.value || props.mode !== 'lines' || !props.contract || !available.value.length) return
  emit('add', available.value)
  open.value = false
}
</script>
<template>
  <MobileBottomSheet v-model="open" :title="mode === 'contracts' ? '选择运输合同' : '选择合同货物'"
    :trigger-id="mode === 'contracts' ? 'booking-contract' : 'booking-contract-lines'" :keyboard-height="keyboard"
    close-label="关闭合同选择" root-portal material="glass" glass-controls :initial-snap="0.75" :hide-footer="mode !== 'lines'"
    :refreshable="!moreBusy" :refreshing="refreshing" @refresh="!refreshing && reload(true)" @reach-bottom="append(true)">
    <template #toolbar>
      <MobileSearch v-model="keyword" name="booking-contract-search" :label="mode === 'contracts' ? '搜索合同' : '搜索合同货物'"
        :placeholder="mode === 'contracts' ? '合同编号或名称' : '货物名称或编码'" liquid live fit-keyboard @keyboard="keyboard = $event" @search="search" />
    </template>
    <view class="contract-list shipper-stack">
      <MobileLoadError v-if="error" inline title="无法加载合同资料" :message="error" @retry="reload()" />
      <MobileLoadingStatus v-else-if="busy && !options.length && !details.length" block label="正在读取合同资料…" />
      <view v-if="mode === 'contracts' && options.length" class="mobile-group">
        <MobileAction v-for="(row, index) in options" :key="row.id" variant="row" class="mobile-row" :aria-pressed="contract?.id === row.id" @click="pick(row)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body"><text class="mobile-row__label">{{ row.name || row.number }}</text><text class="mobile-row__detail">{{ row.number }}</text></view>
          <MobileSelectionMark :selected="contract?.id === row.id" />
        </MobileAction>
      </view>
      <view v-if="mode === 'lines' && details.length" class="mobile-group">
        <MobileAction v-for="(item, index) in detailList" :key="item.row.id" variant="row" class="mobile-row" :disabled="item.disabled" :aria-pressed="item.checked" @click="toggle(item.row)">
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
      <text v-else-if="!error && !busy && !options.length && !details.length" class="mobile-row__detail" role="status">{{ mode === 'contracts' ? '未找到此客户的有效运输合同' : '未找到匹配的合同货物' }}</text>
    </view>
    <template #footer>
      <MobileAction tone="primary" block :disabled="Boolean(error) || !available.length" @click="add">添加所选货物（{{ available.length }}）</MobileAction>
    </template>
  </MobileBottomSheet>
</template>
<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.contract-list { @include native-layout.sheet-content-insets(12px, 12px); }
</style>

