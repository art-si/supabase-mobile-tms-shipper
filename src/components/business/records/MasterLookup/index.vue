<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useOffsetList } from '@mobile-core/offset-list'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobilePickerTrigger from '@mobile-core/components/MobilePickerTrigger.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import { useAuthStore } from '@/stores/auth'
import { masterLookup, type LookupScope } from '@/api/directory/master-data'
import { STAFF_PAGE_SIZE } from '@/api/staff/staff'
import { userMessage } from '@/api/supabase'
import type { Lookup, MasterOption } from '@/utils/records/master-data'

defineOptions({ options: { styleIsolation: 'apply-shared' }, name: 'MasterLookup' })
const props = defineProps<{ field: string; label: string; source: Lookup; scope: LookupScope; modelValue: string; selectedName?: string; selectedDetail?: string; added?: MasterOption[]; required?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ select: [option: MasterOption] }>()
const auth = useAuthStore()
const opened = ref(false)
const query = ref('')
const term = ref('')
const ime = ref(0)
const pending = computed(() => query.value.trim() !== term.value)
const refreshing = ref(false)
let lastOption: MasterOption | undefined
const { records, busy, error, hasMore, moreBusy, moreError, autoKey, reset, reload, append } = useOffsetList<MasterOption>(
  async (offset, current) => {
    const source = props.source, scope = props.scope, keyword = term.value
    const after = offset ? lastOption : undefined
    const page = await auth.authenticated(token => masterLookup(token, source, scope, keyword, offset, after))
    if (current()) lastOption = page.records[page.records.length - 1]
    return page
  },
  STAFF_PAGE_SIZE, cause => userMessage(cause, '选项读取失败，请重新加载。'))
watch(opened, value => { reset(); ime.value = 0; query.value = term.value = ''; if (value) void reload() })
function search(value: string) { term.value = value.trim(); reset(); void reload() }
async function refresh() {
  if (!opened.value || refreshing.value) return
  refreshing.value = true
  try { term.value = query.value.trim(); await reload() }
  finally { refreshing.value = false }
}
watch(() => [auth.session?.user.id, props.scope.tenant, props.scope.carrier, props.scope.ownership, props.scope.recordId, props.source],
  () => { if (opened.value) { reset(); void reload() } })
const addedIds = computed(() => new Set(props.added?.map(option => option.id)))
function select(option: MasterOption) {
  if (pending.value || props.disabled || addedIds.value.has(option.id)) return
  emit('select', option)
  opened.value = false
}
</script>
<template>
  <MobilePickerTrigger :id="field" :label="label" :value="modelValue ? selectedName || '已选' + label : ''"
    :secondary-label="modelValue ? selectedDetail : ''" :description="modelValue && selectedName && selectedDetail ? selectedName + '，' + selectedDetail : undefined"
    :placeholder="'选择' + label" :expanded="opened" :disabled="disabled" @click="opened = true" />
  <MobileBottomSheet v-model="opened" :title="'选择' + label" :close-label="'关闭' + label + '选择'" :trigger-id="field" :keyboard-height="ime" material="glass" glass-controls root-portal hide-footer
    :initial-snap="0.75" refreshable :refreshing="refreshing" @refresh="refresh" @reach-bottom="!pending && append(true)">
    <template #toolbar><MobileSearch v-model="query" :name="field + '-query'" :label="'搜索' + label" :placeholder="'搜索' + label" live liquid fit-keyboard @keyboard="ime = $event" @search="search" /></template>
    <view class="shipper-content">
      <MobileAction v-if="!required && modelValue" variant="link" :disabled="pending || disabled" @click="select({ id: '', name: '' })">清除选择</MobileAction>
      <MobileLoadError v-if="error" :message="error" inline @retry="search(query)" />
      <view v-else-if="records.length" class="mobile-group">
        <MobileAction v-for="option in records" :key="option.id" variant="row" class="mobile-row"
          :aria-pressed="modelValue === option.id || addedIds.has(option.id)" :disabled="pending || disabled || addedIds.has(option.id)" @click="select(option)">
          <view class="mobile-row__body">
            <text class="mobile-row__label lookup-label">{{ option.name }}</text>
            <text v-if="option.detail" class="mobile-row__detail lookup-label">{{ option.detail }}</text>
          </view>
          <MobileSelectionMark :selected="modelValue === option.id || addedIds.has(option.id)" />
        </MobileAction>
      </view>
      <text v-if="busy || pending" class="shipper-copy">正在查询…</text>
      <text v-else-if="!error && !records.length" class="shipper-copy">没有匹配的{{ label }}</text>
      <MobileListFooter v-if="records.length" :can-load-more="hasMore" :loading="moreBusy" :error="moreError" :finished="!hasMore"
        :count="records.length" :auto-load="opened && !pending" :auto-load-key="autoKey" @more="append" />
    </view>
  </MobileBottomSheet>
</template>
<style scoped>
.lookup-label {
  white-space: normal;
  /* #ifdef APP */
  word-break: break-all;
  /* #endif */
  /* #ifndef APP */
  overflow-wrap: anywhere;
  /* #endif */
}
</style>
