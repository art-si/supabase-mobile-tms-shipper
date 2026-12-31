<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import { mergePageRows } from '@mobile-core/list-rows'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import { orderSession, bookingContracts, bookingContractLines, bookingMessage } from '@/api/orders/staff-booking'
import type { ContractLine, OrderContract } from '@/utils/order/staff-booking'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const open = defineModel<boolean>({ required: true })
const props = defineProps<{ tenant: string; customer: string; contract: OrderContract | null; mode: 'contracts' | 'lines'; used: string[] }>()
const emit = defineEmits<{ select: [contract: OrderContract]; add: [rows: ContractLine[]] }>()
const session = orderSession()
const keyword = ref(''), keyboard = ref(0), busy = ref(false), error = ref('')
const options = ref<OrderContract[]>([]), details = ref<ContractLine[]>([]), choice = ref<ContractLine[]>([])
const next = ref<number | null>(null)
const moreBusy = ref(false), moreError = ref('')
const selected = computed(() => new Set([...props.used, ...choice.value.map(line => line.id)]))
const detailList = computed(() => details.value.map(row => ({ row, disabled: props.used.includes(row.id), checked: selected.value.has(row.id) })))
let generation = 0, searched = ''
function reset() {
  generation++
  options.value = []; details.value = []; next.value = null; error.value = ''; moreError.value = ''; moreBusy.value = false
}
async function load(offset = 0, preserve = false) {
  if (!open.value) return
  if (!offset && !preserve) reset()
  const version = ++generation
  searched = keyword.value.trim()
  if (offset) moreBusy.value = true
  else busy.value = true
  error.value = moreError.value = ''
  try {
    if (props.mode === 'contracts') {
      const page = await bookingContracts(session, props.tenant, props.customer, searched, offset)
      if (generation !== version) return
      options.value = mergePageRows(offset ? options.value : [], page.records, row => row.id)
      next.value = page.next
    } else if (props.contract) {
      const page = await bookingContractLines(session, props.tenant, props.contract.id, searched, offset)
      if (generation !== version) return
      details.value = mergePageRows(offset ? details.value : [], page.records, row => row.id)
      next.value = page.next
    }
  } catch (cause) {
    if (generation === version) (offset ? moreError : error).value = bookingMessage(cause)
  } finally { if (generation === version) busy.value = moreBusy.value = false }
}
function append(automatic = false) {
  if (next.value === null || busy.value || moreBusy.value || error.value || (automatic && moreError.value)) return
  void load(next.value)
}
watch(() => [open.value, props.mode, props.customer, props.contract?.id] as const, () => {
  reset(); keyword.value = ''; keyboard.value = 0; choice.value = []
  if (open.value) void load()
})
watch(() => keyword.value.trim(), () => { reset(); busy.value = open.value }, { flush: 'sync' })
function pick(row: OrderContract) {
  if (keyword.value.trim() === searched && row.customerId === props.customer) emit('select', row)
}
function toggle(row: ContractLine) {
  if (keyword.value.trim() !== searched || !props.contract || row.contractId !== props.contract.id || props.used.includes(row.id)) return
  choice.value = selected.value.has(row.id) ? choice.value.filter(line => line.id !== row.id) : [...choice.value, row]
}
function add() {
  if (!choice.value.length || !props.contract) return
  emit('add', choice.value)
  open.value = false
}
</script>
<template>
  <MobileBottomSheet v-model="open" :title="mode === 'contracts' ? '选择运输合同' : '选择合同货物'"
    :trigger-id="mode === 'contracts' ? 'booking-contract' : 'booking-contract-lines'" :keyboard-height="keyboard"
    close-label="关闭合同选择" root-portal material="glass" glass-controls :initial-snap="0.75" :hide-footer="mode !== 'lines'"
    :refreshable="!moreBusy" :refreshing="busy" @refresh="!busy && load(0, true)" @reach-bottom="append(true)">
    <template #toolbar>
      <MobileSearch v-model="keyword" name="booking-contract-search" :label="mode === 'contracts' ? '搜索合同' : '搜索合同货物'"
        :placeholder="mode === 'contracts' ? '合同编号或名称' : '货物名称或编码'" liquid live fit-keyboard @keyboard="keyboard = $event" @search="load()" />
    </template>
    <view class="contract-list shipper-stack">
      <MobileLoadError v-if="error" inline title="无法加载合同资料" :message="error" @retry="load(0, true)" />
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
      <MobileListFooter v-if="!error && !busy && (next !== null || moreError)" auto-load :auto-load-key="next ?? ''"
        :loading="moreBusy" :can-load-more="next !== null" :error="moreError" @more="append" />
      <text v-else-if="!error && !busy && !options.length && !details.length" class="mobile-row__detail" role="status">{{ mode === 'contracts' ? '未找到此客户的有效运输合同' : '未找到匹配的合同货物' }}</text>
    </view>
    <template #footer>
      <MobileAction tone="primary" block :disabled="!choice.length" @click="add">添加所选货物（{{ choice.length }}）</MobileAction>
    </template>
  </MobileBottomSheet>
</template>
<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.contract-list { @include native-layout.sheet-content-insets(12px, 12px); }
</style>

