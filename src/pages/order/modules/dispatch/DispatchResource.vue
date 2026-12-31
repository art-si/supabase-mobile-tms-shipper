<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobilePickerTrigger from '@mobile-core/components/MobilePickerTrigger.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import { useOffsetList } from '@mobile-core/offset-list'
import { useAuthStore } from '@/stores/auth'
import { userMessage } from '@/api/supabase'
import { candidates, type CandidateKind } from '@/api/orders/dispatch'
import type { Resource } from '@/utils/order/dispatch'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ kind: CandidateKind; tenant: string; label: string; field: string; required?: boolean }>()
const selected = defineModel<Resource | null>({ required: true })
const auth = useAuthStore()
const opened = ref(false), query = ref(''), term = ref(''), keyboard = ref(0)
const pending = computed(() => query.value.trim() !== term.value)
const { records, busy, error, moreBusy, moreError, hasMore, autoKey, reload, reset, append } = useOffsetList(
  offset => auth.authenticated(token => candidates(token, props.tenant, props.kind, term.value, offset)),
  undefined, cause => userMessage(cause, '无法读取调度资源，请重试。'))
function name(row: Resource) {
  if (props.kind === 'carrier') return row.company_name || '未命名承运商'
  return props.kind.endsWith('driver') ? row.driver_name || '未命名司机' : row.plate_no || '暂无车牌'
}
const visible = computed(() => records.value.map(row => ({ id: row.id, name: name(row),
  detail: props.kind.endsWith('driver') ? [row.plate_no, row.carrier?.company_name].filter(Boolean).join(' · ')
    : [row.primary_driver?.driver_name, row.carrier?.company_name].filter(Boolean).join(' · ') })))
function search(value: string) {
  term.value = value.trim()
  reset()
  if (opened.value) void reload()
}
function choose(id: string) {
  if (pending.value) return
  const record = records.value.find(row => row.id === id)
  if (record) { selected.value = record; opened.value = false }
}
watch(opened, active => {
  keyboard.value = 0
  query.value = ''
  search('')
})
</script>
<template>
  <MobileField :field="field" :label="label" :required="required">
    <MobilePickerTrigger :id="field" :label="label" :value="selected ? name(selected) : ''" :placeholder="'选择' + label"
      :expanded="opened" @click="opened = true" />
  </MobileField>
  <MobileBottomSheet v-model="opened" :title="'选择' + label" :close-label="'关闭' + label + '选择'" :trigger-id="field" :keyboard-height="keyboard"
    material="glass" glass-controls root-portal :initial-snap="0.75" hide-footer
    :refreshable="!pending && !moreBusy" :refreshing="busy" @refresh="!busy && reload(true)" @reach-bottom="!pending && append(true)">
    <template #toolbar>
      <MobileSearch v-model="query" :name="field + '-search'" :label="'搜索' + label" :placeholder="'搜索' + label"
        live liquid fit-keyboard @search="search" @keyboard="keyboard = $event" />
    </template>
    <view class="dispatch-picker shipper-stack">
      <MobileAction v-if="selected && !required" variant="link" :disabled="pending" @click="selected = null; opened = false">清除选择</MobileAction>
      <MobileLoadError v-if="error" inline :message="error" @retry="reload()" />
      <MobileLoadingStatus v-else-if="busy" block label="正在加载调度资源…" />
      <view v-else-if="visible.length" class="mobile-group">
        <MobileAction v-for="(item, index) in visible" :key="item.id" variant="row" class="mobile-row"
          :aria-pressed="selected?.id === item.id" :disabled="pending" @click="choose(item.id)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body"><text class="mobile-row__label">{{ item.name }}</text>
            <text v-if="item.detail" class="mobile-row__detail">{{ item.detail }}</text></view>
          <MobileSelectionMark :selected="selected?.id === item.id" />
        </MobileAction>
      </view>
      <MobileEmptyState v-else icon="search" density="compact" :title="'暂无匹配的' + label" />
      <MobileListFooter v-if="hasMore || moreError" :loading="moreBusy" :error="moreError"
        auto-load :auto-load-key="autoKey" :can-load-more="hasMore && !pending" :count="visible.length" @more="append" />
    </view>
  </MobileBottomSheet>
</template>
<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.dispatch-picker { @include native-layout.sheet-content-insets(12px, 12px); }
</style>

