<script setup lang="ts">
import { computed, getCurrentInstance, ref, watch } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobilePickerTrigger from '@mobile-core/components/MobilePickerTrigger.vue'
import { formatCnyAmount } from '@mobile-core/money'
import { useAuthStore } from '@/stores/auth'
import { userMessage } from '@/api/supabase'
import { choices, type Scope } from '@/api/settlement'
import { conversionError, type Option } from '@/domain/settlement'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ label: string; scope: Scope; disabled?: boolean; multiple?: boolean }>()
const selected = defineModel<Option[]>({ required: true })
const triggerId = 'settlement-record-' + getCurrentInstance()?.uid
const auth = useAuthStore()
const opened = ref(false)
const draft = ref<Option[]>([])
const keyword = ref('')
const busy = ref(false)
const more = ref(false)
const error = ref('')
const validation = ref('')
const results = ref<Option[]>([])
const checked = computed(() => new Set(draft.value.map(r => r.id)))
const shown = computed(() => results.value.map(r => ({ id: r.id, name: r.name, detail: r.detail, amount: r.amount, checked: checked.value.has(r.id) })))
const title = computed(() => selected.value.length ? props.multiple ? '已选 ' + selected.value.length + ' 笔' : selected.value[0].name : '选择' + props.label)
const keyboard = ref(0)
let serial = 0
let offset = 0
let searched = ''

watch(opened, active => {
  serial++
  if (!active) { keyboard.value = 0; return }
  draft.value = [...selected.value]
  validation.value = keyword.value = ''
  void search('')
})
watch(() => props.disabled, disabled => { if (disabled) opened.value = false })
function search(value: string) {
  searched = value
  offset = 0
  results.value = []
  return load()
}
async function load() {
  const seq = ++serial
  busy.value = true
  error.value = ''
  try {
    const result = await auth.authenticated(token => choices(token, props.scope, searched, offset))
    if (serial !== seq) return
    results.value = [...new Map([...results.value, ...result.items].map(item => [item.id, item])).values()]
    more.value = result.more
    offset = result.next
  } catch (cause) {
    if (serial === seq) error.value = userMessage(cause, '加载失败，请检查网络后重试。')
  } finally {
    if (serial === seq) busy.value = false
  }
}
function choose(id: string) {
  const entry = results.value.find(r => r.id === id)
  if (!entry || props.disabled || keyword.value.trim() !== searched.trim()) return
  validation.value = ''
  if (!props.multiple) {
    selected.value = [entry]
    opened.value = false
    return
  }
  if (checked.value.has(id)) draft.value = draft.value.filter(r => r.id !== id)
  else {
    const next = [...draft.value, entry]
    if (props.scope.source === 'convert') validation.value = conversionError(next.map(r => r.row), props.scope.tenant)
    if (next.length > 500) validation.value = '一次最多选择 500 笔。'
    if (!validation.value) draft.value = next
  }
}
function finish() {
  if (!props.disabled) selected.value = draft.value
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
    material="glass" root-portal :trigger-id="triggerId" :initial-snap="0.75" :hide-footer="!multiple">
    <template #toolbar>
      <MobileSearch v-model="keyword" :name="scope.source + '-search'" :label="'搜索' + label" :placeholder="'搜索' + label"
        live liquid fit-keyboard @keyboard="keyboard = $event" @search="search" />
    </template>
    <view class="shipper-stack picker-content">
      <view v-if="shown.length" class="mobile-group">
        <MobileAction v-for="item in shown" :key="item.id" variant="row" class="mobile-row" :aria-pressed="item.checked" @click="choose(item.id)">
          <view class="mobile-row__body">
            <text class="mobile-row__label record-name">{{ item.name }}</text>
            <text v-if="item.detail" class="mobile-row__detail record-name">{{ item.detail }}</text>
            <text v-if="item.amount" class="mobile-row__detail">{{ formatCnyAmount(item.amount) }}</text>
          </view>
          <MobileSelectionMark :selected="item.checked" :multiple="multiple" />
        </MobileAction>
      </view>
      <MobileLoadError v-if="error" :message="error" title="无法读取记录" inline @retry="load" />
      <MobileLoadingStatus v-else-if="busy" block label="正在加载…" />
      <MobileAction v-else-if="more" block glass-material="clear" @click="load">加载更多</MobileAction>
      <text v-else-if="!shown.length" class="shipper-copy">没有符合条件的{{ label }}，请检查筛选条件或更换关键词。</text>
      <text v-else-if="scope.source === 'carrier' && shown.length >= 200" class="shipper-copy">结果较多，请输入名称或编码缩小范围。</text>
    </view>
    <template #footer>
      <text v-if="validation" class="shipper-error" role="alert">{{ validation }}</text>
      <MobileAction block tone="primary" :disabled="disabled" @click="finish">确定（{{ draft.length }}）</MobileAction>
    </template>
  </MobileBottomSheet>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.record-name { white-space: normal; overflow-wrap: anywhere; }
.picker-content { @include native-layout.sheet-content-insets(12px, 12px); }
</style>
