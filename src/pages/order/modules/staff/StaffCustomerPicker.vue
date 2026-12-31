<script setup lang="ts">
import { ref, watch } from 'vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import { mergePageRows } from '@mobile-core/list-rows'
import { customers, orderSession, bookingMessage } from '@/api/orders/staff-booking'
import type { Customer, Side } from '@/utils/order/staff-booking'

defineOptions({ options: { styleIsolation: 'apply-shared' } })

const visible = defineModel<boolean>({ required: true })
const session = orderSession()
const props = defineProps<{ tenant: string; side: Side }>()
const emit = defineEmits<{ pick: [customer: Customer] }>()
const term = ref('')
const keyboard = ref(0)
let fitKeyboard = false
// #ifdef H5
fitKeyboard = true
// #endif
const list = ref<Customer[]>([])
const more = ref<number | null>(null)
const busy = ref(false)
const moreBusy = ref(false), moreError = ref('')
const message = ref('')
let request = 0
watch(visible, open => {
  ++request
  keyboard.value = 0
  term.value = ''
  list.value = []
  more.value = null
  message.value = ''
  moreError.value = ''; moreBusy.value = false
  if (open) void load()
})
watch(() => term.value.trim(), () => {
  ++request
  list.value = []
  more.value = null
  message.value = ''
  moreError.value = ''; moreBusy.value = false
  busy.value = true
}, { flush: 'sync' })
async function load(offset = 0) {
  if (!visible.value) return
  const version = ++request
  if (offset) moreBusy.value = true
  else busy.value = true
  message.value = moreError.value = ''
  try {
    const result = await customers(session, props.tenant, props.side, term.value, offset)
    if (version !== request) return
    list.value = mergePageRows(offset ? list.value : [], result.entries, row => row.id)
    more.value = result.next
  } catch (error) {
    if (version === request) (offset ? moreError : message).value = bookingMessage(error)
  } finally {
    if (version === request) busy.value = moreBusy.value = false
  }
}
function append(automatic = false) {
  if (!more.value || busy.value || moreBusy.value || message.value || (automatic && moreError.value)) return
  void load(more.value)
}
function pick(customer: Customer) {
  emit('pick', customer)
  visible.value = false
}
</script>

<template>
  <MobileBottomSheet v-model="visible" :title="side === 'shipping' ? '发货客户' : '收货客户'"
    :trigger-id="side + '-customer'" :keyboard-height="keyboard"
    close-label="关闭客户选择" compact-title material="glass" glass-controls
    :refreshable="!moreBusy" :refreshing="busy" @refresh="!busy && load()" @reach-bottom="append(true)">
    <template #toolbar>
      <MobileSearch v-if="visible" v-model="term" label="查找客户" name="order-customer" placeholder="客户名称、编码或联系人"
        liquid live :fit-keyboard="fitKeyboard" @keyboard="keyboard = $event" @search="load()" />
    </template>
    <view class="customers shipper-stack">
      <MobileLoadError v-if="message" inline title="无法加载客户资料" :message="message" @retry="load()" />
      <MobileLoadingStatus v-else-if="busy && !list.length" label="正在查找客户…" block />
      <view v-if="list.length" class="mobile-group">
        <MobileAction v-for="(row, index) in list" :key="row.id" variant="row" class="mobile-row" :aria-label="row.name" wrap @click="pick(row)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body">
            <text class="mobile-row__label">{{ row.name }}</text>
            <text v-if="row.code || row.contact" class="mobile-row__detail">{{ row.code }}{{ row.code && row.contact ? ' · ' : '' }}{{ row.contact }}</text>
          </view>
        </MobileAction>
      </view>
      <MobileListFooter v-if="!message && !busy && (more || moreError)" auto-load :auto-load-key="more ?? ''" :loading="moreBusy"
        :can-load-more="Boolean(more)" :error="moreError" more-text="加载更多客户" @more="append" />
      <text v-else-if="!message && !busy && !list.length" class="mobile-row__detail" role="status">未找到匹配客户</text>
    </view>
  </MobileBottomSheet>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.customers { @include native-layout.sheet-content-insets(12px, 12px); }
</style>
