<script setup lang="ts">
import { computed, ref } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import type { OrderFilters } from '@/api/business'
import { orderStatusFilters, type Choice } from '@/api/directory/dictionary'
import { useAuthStore } from '@/stores/auth'

defineOptions({ options: { styleIsolation: 'apply-shared' } })

const props = defineProps<{ filters?: OrderFilters }>()
const emit = defineEmits<{ apply: [filters?: OrderFilters] }>()
const auth = useAuthStore()
const expanded = ref(false)
const loading = ref(false)
const failed = ref(false)
const options = ref<Choice[]>([])
const draft = ref({ shipping: '', receiving: '', status: '' })
const toggleLabel = computed(() => {
  if (expanded.value) return '收起筛选'
  const count = props.filters ? Object.values(props.filters).filter(Boolean).length : 0
  return count ? '已筛选 ' + count + ' 项' : '发货方、收货方及状态筛选'
})
async function loadStatuses() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  try {
    options.value = await auth.authenticated(orderStatusFilters)
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
function toggle() {
  expanded.value = !expanded.value
  if (!expanded.value) return
  draft.value = props.filters ? { ...props.filters } : { shipping: '', receiving: '', status: '' }
  void loadStatuses()
}
function apply() {
  const { shipping, receiving, status } = draft.value
  const next = { shipping: shipping.trim(), receiving: receiving.trim(), status }
  expanded.value = false
  emit('apply', Object.values(next).some(Boolean) ? next : undefined)
}
function reset() {
  expanded.value = false
  emit('apply')
}
</script>

<template>
  <view class="shipper-stack mobile-form-stack">
    <MobileAction variant="link" :aria-expanded="expanded" @click="toggle">{{ toggleLabel }}</MobileAction>
    <template v-if="expanded">
      <MobileField v-model="draft.shipping" class="mobile-stack-item" field="order-shipping" label="发货方" placeholder="姓名、电话或地址" clearable />
      <MobileField v-model="draft.receiving" field="order-receiving" label="收货方" placeholder="姓名、电话或地址" clearable />
      <MobileLoadError v-if="failed" inline message="订单状态加载失败" @retry="loadStatuses" />
      <MobileSelect v-else v-model="draft.status" field="order-status" label="订单状态" :options="options"
        :disabled="loading" :placeholder="loading ? '正在读取状态…' : '全部状态'" />
      <MobileActionPair class="mobile-stack-item">
        <template #leading><MobileAction block variant="link" @click="reset">清空筛选</MobileAction></template>
        <template #trailing><MobileAction block tone="primary" @click="apply">应用筛选</MobileAction></template>
      </MobileActionPair>
    </template>
  </view>
</template>
