<script setup lang="ts">
import { computed, getCurrentInstance, onScopeDispose, ref, watch } from 'vue'
import { createLatestRequest } from '@mobile-core/latest-request'
import { mergePageRows } from '@mobile-core/list-rows'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobilePickerTrigger from '@mobile-core/components/MobilePickerTrigger.vue'
import { formatCnyAmount } from '@mobile-core/money'
import { useAuthStore } from '@/stores/auth'
import { userMessage } from '@/api/supabase'
import { choices, type Scope } from '@/api/finance/settlement'
import { conversionError, type Option } from '@/utils/finance/settlement'

defineOptions({ options: { styleIsolation: 'apply-shared' }, name: 'RecordPicker' })
const props = defineProps<{ label: string; scope: Scope; disabled?: boolean; multiple?: boolean }>()
const selected = defineModel<Option[]>({ required: true })
const triggerId = 'settlement-record-' + getCurrentInstance()?.uid
const auth = useAuthStore()
const opened = ref(false)
const draft = ref<Option[]>([])
const keyword = ref('')
const busy = ref(false)
const more = ref(false)
const moreBusy = ref(false), moreError = ref('')
const error = ref('')
const validation = ref('')
const results = ref<Option[]>([])
const checked = computed(() => new Set(draft.value.map(r => r.id)))
const shown = computed(() => results.value.map(r => ({
  id: r.id, name: r.name, detail: r.detail, date: r.date, amount: r.amount, amountLabel: r.amountLabel,
  checked: checked.value.has(r.id)
})))
const title = computed(() => selected.value.length ? props.multiple ? '已选 ' + selected.value.length + ' 笔' : selected.value[0].name : '选择' + props.label)
const keyboard = ref(0)
const requests = createLatestRequest()
onScopeDispose(requests.invalidate)
const offset = ref(0)
const searched = ref('')
const emptyHint = computed(() => {
  if (searched.value) return '请更换或清空搜索关键词。'
  if (props.scope.source === 'order') return '请返回核对客户和对账日期。'
  if (props.scope.source === 'cost') return '请返回核对承运商和对账日期。'
  return ''
})
const pending = computed(() => keyword.value.trim() !== searched.value)
const selectionBusy = computed(() => !!props.disabled || pending.value || busy.value || moreBusy.value || !!error.value)
const hasSelection = computed(() => !!(draft.value.length || selected.value.length))
const showFooter = computed(() => props.multiple && (hasSelection.value || shown.value.length > 0))
const finishLabel = computed(() => draft.value.length ? '确定（' + draft.value.length + '）' : selected.value.length ? '清空已选' : '确定')
const manualMore = ref(false)
// Avoid a chain of automatic requests when a whole range is filtered out.
const maxPagesPerLoad = 5

function reset() {
  requests.invalidate()
  results.value = []
  offset.value = 0
  busy.value = more.value = moreBusy.value = manualMore.value = false
  error.value = moreError.value = ''
}

watch(opened, active => {
  if (!active) {
    requests.invalidate()
    busy.value = moreBusy.value = false
    keyboard.value = 0
    return
  }
  draft.value = [...selected.value]
  validation.value = keyword.value = ''
  void search('')
}, { flush: 'sync' })
watch(() => props.disabled, disabled => { if (disabled) opened.value = false }, { flush: 'sync' })
watch([() => auth.session?.user.id, () => props.scope.source, () => props.scope.tenant, () => props.scope.party,
  () => props.scope.start, () => props.scope.end, () => props.scope.direction],
  () => { opened.value = false; reset() }, { flush: 'sync' })
watch(() => keyword.value.trim(), reset, { flush: 'sync' })
function search(value: string) {
  if (!opened.value || value.trim() !== keyword.value.trim() || busy.value || moreBusy.value) return
  reset()
  searched.value = value.trim()
  return load()
}
function append(automatic = false) {
  if (!more.value || error.value || (automatic && (moreError.value || manualMore.value))) return
  return load(true)
}
async function load(appendPage = false) {
  if (!opened.value || props.disabled || pending.value || busy.value || moreBusy.value) return
  const current = requests.start()
  const scope = props.scope
  const term = searched.value
  if (appendPage) moreBusy.value = true
  else busy.value = true
  error.value = moreError.value = ''
  try {
    let from = appendPage ? offset.value : 0
    let list: Option[] = appendPage ? results.value : []
    // A native sheet with no scroll range cannot fire reach-bottom. On append
    // keep going past duplicates until at least one additional row is visible.
    const wanted = Math.max(list.length + 1, Math.ceil((uni.getWindowInfo().windowHeight || 800) * 0.75 / 44))
    for (let page = 1; page <= maxPagesPerLoad; page++) {
      const result = await auth.authenticated(token => choices(token, scope, term, from))
      if (!current()) return
      if (result.more && (!Number.isSafeInteger(result.next) || result.next <= from)) throw new Error('Invalid record offset')
      list = mergePageRows(list, result.items, item => item.id)
      from = result.next
      if (result.more && list.length < wanted && page < maxPagesPerLoad) continue
      results.value = list
      if (props.multiple && draft.value.length) {
        // Refresh matched rows without removing selections on other pages or outside this search.
        const refreshed = new Map(list.map(item => [item.id, item] as const))
        draft.value = draft.value.map(item => refreshed.get(item.id) ?? item)
        validation.value = selectionError(draft.value)
      }
      more.value = result.more
      offset.value = from
      manualMore.value = result.more && list.length < wanted
      return
    }
  } catch (cause) {
    if (current()) (appendPage ? moreError : error).value = userMessage(cause, '加载失败，请检查网络后重试。')
  } finally {
    if (current()) busy.value = moreBusy.value = false
  }
}
function selectionError(items: Option[]) {
  if (items.length > 500) return '一次最多选择 500 笔。'
  return props.scope.source === 'convert' && items.length
    ? conversionError(items.map(item => item.row), props.scope.tenant) : ''
}
function choose(id: string) {
  const entry = results.value.find(r => r.id === id)
  if (!entry || !opened.value || selectionBusy.value) return
  validation.value = ''
  if (!props.multiple) {
    selected.value = [entry]
    opened.value = false
    return
  }
  const removing = checked.value.has(id)
  const next = removing ? draft.value.filter(r => r.id !== id) : [...draft.value, entry]
  validation.value = selectionError(next)
  if (removing || !validation.value) draft.value = next
}
function finish() {
  if (!opened.value || selectionBusy.value || !hasSelection.value) return
  validation.value = selectionError(draft.value)
  if (validation.value) return
  selected.value = draft.value
  opened.value = false
}
</script>

<template>
  <view v-if="disabled" class="mobile-row mobile-row--static">
    <text class="mobile-row__body mobile-row__label record-name">{{ title }}</text>
  </view>
  <MobilePickerTrigger v-else :id="triggerId" :label="label" :expanded="opened" :value="selected.length ? title : ''"
    :placeholder="'选择' + label" @click="opened = true" />
  <MobileBottomSheet v-model="opened" :title="'选择' + label" close-label="关闭选择" :keyboard-height="keyboard"
    material="glass" glass-controls root-portal :trigger-id="triggerId" :initial-snap="0.75" :hide-footer="!showFooter"
    :refreshable="!moreBusy && !pending" :refreshing="busy" @refresh="load()" @reach-bottom="append(true)">
    <template #toolbar>
      <MobileSearch v-model="keyword" :name="scope.source + '-search'" :label="'搜索' + label" :placeholder="'搜索' + label"
        live liquid fit-keyboard @keyboard="keyboard = $event" @search="search" />
    </template>
    <view class="shipper-stack picker-content">
      <MobileLoadError v-if="error" :message="error" title="无法读取记录" inline @retry="load()" />
      <MobileLoadingStatus v-else-if="pending || (busy && !shown.length)" block label="正在加载…" />
      <view v-if="shown.length" class="mobile-group">
        <MobileAction v-for="(item, index) in shown" :key="item.id" variant="row" class="mobile-row" :aria-pressed="item.checked" @click="choose(item.id)">
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__body">
            <text class="mobile-row__label record-name">{{ item.name }}</text>
            <text v-if="item.detail" class="mobile-row__detail record-name">{{ item.detail }}</text>
            <view v-if="item.date || item.amount || item.amountLabel" class="record-values">
              <text v-if="item.date" class="mobile-row__detail">{{ item.date }}</text>
              <text v-if="item.amountLabel || item.amount" class="mobile-row__detail mobile-amount">{{ item.amountLabel || formatCnyAmount(item.amount) }}</text>
            </view>
          </view>
          <MobileSelectionMark :selected="item.checked" :multiple="multiple" />
        </MobileAction>
      </view>
      <MobileListFooter v-if="!error && !busy && (more || moreError)" :auto-load="!manualMore" :auto-load-key="offset" :loading="moreBusy"
        :can-load-more="more" :error="moreError" @more="append" />
      <MobileEmptyState v-else-if="!pending && !error && !busy && !shown.length" :icon="searched ? 'search' : 'document'"
        :title="searched ? '没有匹配的记录' : '暂无可选的' + label" :description="emptyHint" />
      <text v-else-if="!error && !busy && scope.source === 'carrier' && shown.length >= 200" class="shipper-copy">结果较多，请输入名称或编码缩小范围。</text>
    </view>
    <template #footer>
      <text v-if="validation" class="shipper-error" role="alert">{{ validation }}</text>
      <MobileAction v-if="!draft.length && selected.length" block variant="link" :disabled="selectionBusy" @click="finish">{{ finishLabel }}</MobileAction>
      <MobileAction v-else block tone="primary" :disabled="selectionBusy || !hasSelection" @click="finish">{{ finishLabel }}</MobileAction>
    </template>
  </MobileBottomSheet>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.record-name { white-space: normal; overflow-wrap: anywhere; }
.record-values { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between; }
.picker-content { @include native-layout.sheet-content-insets(12px, 12px); }
</style>
