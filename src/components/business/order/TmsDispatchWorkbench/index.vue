<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fetchWorkbench, STAFF_PAGE_SIZE, type WorkbenchMode } from '@/api/staff/staff'
import { useOffsetList } from '@mobile-core/offset-list'
import { userMessage } from '@/api/supabase'
import { useAuthStore } from '@/stores/auth'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileRoute from '@mobile-core/components/MobileRoute.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import TmsStatusTag from '../../layout/TmsStatusTag/index.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSelectionMark from '@mobile-core/components/MobileSelectionMark.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import { canMerge, selectionError } from '@/utils/order/dispatch'
import type { WorkbenchRow } from '@/api/staff/staff'

defineOptions({ options: { styleIsolation: 'shared' }, name: 'TmsDispatchWorkbench' })

const auth = useAuthStore()
const props = defineProps<{ initialMode: WorkbenchMode }>()
const mode = ref<WorkbenchMode>(props.initialMode)
const keyword = ref('')
const term = ref('')
const selecting = ref(false)
const selected = ref<WorkbenchRow[]>([])
const checked = computed(() => new Set(selected.value.map(row => row.id)))
const options = computed(() => ([
  { value: 'pending', label: '待配载' },
  { value: 'loaded', label: '已配载' }
] as const).filter(({ value }) => auth.permits(value)))
const { records, total, busy, error, moreBusy, moreError, hasMore, autoKey, reload, resume, append, reset } = useOffsetList(
  async (offset, current) => {
    await auth.loadStaffAccess(!offset)
    if (!current()) return
    const fallback = options.value[0]?.value
    if (!fallback) return { records: [], total: 0 }
    if (!auth.permits(mode.value)) {
      if (offset) return { records: [], total: 0 }
      mode.value = fallback
    }
    return auth.authenticated((token) => fetchWorkbench(token, mode.value, offset, term.value ? { cargo_keyword: term.value } : {}))
  },
  STAFF_PAGE_SIZE,
  (cause, more) => userMessage(cause, more ? '无法加载更多运单，请重试。' : '运单工作台加载失败，请重试。'),
)

function select(next: WorkbenchMode) {
  if (mode.value === next) return
  mode.value = next
  selecting.value = false
  selected.value = []
  reset()
  void reload()
}

function search(value: string) {
  term.value = value.trim()
  reset()
  void reload()
}
function cargoLabel(row: WorkbenchRow) {
  const name = row.cargo_name || row.cargo_items?.[0]?.cargo_name || '货物'
  if (row.execution_kind === 'merge') return name + ' · 合单'
  if (row.execution_kind === 'split') return name + ' · 拆单'
  return name
}
function open(row: WorkbenchRow) {
  if (!selecting.value) {
    uni.navigateTo({ url: '/pages/order/Dispatch?mode=' + mode.value + '&id=' + encodeURIComponent(row.id) })
    return
  }
  if (!selectable(row)) return
  selected.value = checked.value.has(row.id) ? selected.value.filter(item => item.id !== row.id) : [...selected.value, row]
}
function toggleSelection() {
  selecting.value = !selecting.value
  selected.value = []
}
function selectable(row: WorkbenchRow) {
  return row.dispatch_status === 'pending' && (auth.permits('dispatch') || canMerge(row))
}
const mergeError = computed(() => selectionError(selected.value, 'merge', 'list'))
function plan(action: 'batch' | 'merge') {
  if (!selected.value.length || !auth.permits(action === 'batch' ? 'dispatch' : 'merge')) return
  if (action === 'batch' && selected.value.length > 12 || action === 'merge' && mergeError.value) return
  uni.navigateTo({ url: '/pages/order/Dispatch?mode=pending&action=' + action + '&ids=' + selected.value.map(row => encodeURIComponent(row.id)).join(',') })
}
function create() { uni.navigateTo({ url: '/pages/order/StaffCreate' }) }
watch(() => props.initialMode, select)
watch(() => auth.session?.user.id, () => { selected.value = []; selecting.value = false; reset() }, { flush: 'sync' })
const load = (returning = false) => {
  selecting.value = false
  selected.value = []
  return returning && records.value.length ? resume() : reload(true)
}
defineExpose({ load, append })
void load()
</script>

<template>
  <view class="shipper-stack" role="region" aria-label="运单列表">
    <MobileSegmented
      v-if="options.length"
      :model-value="mode" :options="options"
      label="配载状态" single-row surface="hybrid" @update:model-value="select"
    />
    <view v-if="options.length" class="dispatch-list-heading">
      <text class="section-title">{{ mode === 'pending' ? '待配载运输单' : '执行运单' }}</text>
      <view class="dispatch-tools">
        <MobileAction v-if="mode === 'pending' && (auth.permits('merge') || auth.permits('dispatch'))" variant="link" @click="toggleSelection">
          {{ selecting ? '取消选择' : '多选' }}
        </MobileAction>
        <MobileAction v-if="auth.permits('open')" variant="link" @click="create">发货开单</MobileAction>
      </view>
    </view>
    <MobileAction v-else-if="auth.permits('open')" tone="primary" block @click="create">发货开单</MobileAction>
    <MobileSearch v-if="options.length" v-model="keyword" name="dispatch-order-number" label="搜索运单号" placeholder="搜索运单号" live liquid @search="search" />
    <text v-if="options.length && (records.length || (!busy && !error))" class="shipper-copy dispatch-count" role="status">
      {{ selecting ? '已选 ' + selected.length + ' 张运输单' : '共 ' + total + ' 张运单' }}
    </text>
    <view v-if="selecting && selected.length" class="shipper-stack">
      <MobileAction v-if="auth.permits('dispatch')" tone="primary" block :disabled="selected.length > 12" @click="plan('batch')">批量配载（{{ selected.length }}）</MobileAction>
      <MobileAction v-if="auth.permits('merge')" block variant="link" :disabled="!!mergeError" @click="plan('merge')">合单配载（{{ selected.length }}）</MobileAction>
      <text v-if="selected.length > 12 && auth.permits('dispatch')" class="shipper-copy">一次最多批量配载 12 张运输单。</text>
      <text v-if="auth.permits('merge') && mergeError" class="shipper-copy" role="status">{{ mergeError }}</text>
    </view>
    <MobileLoadError v-if="error && records.length" inline title="刷新未完成" :message="error" @retry="load(true)" />
    <MobilePageSkeleton v-if="!records.length && (busy || error)" compact label="正在加载运单…" :error="error" @retry="load()" />
    <template v-else-if="records.length">
      <MobileAction v-for="row in records" :key="row.id" variant="card" class="card shipper-card shipper-stack dispatch-row"
        :aria-pressed="selecting ? checked.has(row.id) : undefined"
        :disabled="selecting && !selectable(row)" :aria-label="(selecting ? '选择 ' : '查看 ') + (row.waybill_no || row.order_no || '运单')"
        @click="open(row)">
        <view class="dispatch-row__content">
          <view class="mobile-card-identity">
            <text class="dispatch-row__number mobile-card-identity__main" translate="no">{{ row.waybill_no || row.order_no || '暂无单号' }}</text>
            <TmsStatusTag
              :status="mode === 'pending' ? row.order_status || 'pending_load' : row.waybill_status || row.status || ''"
              :batch="mode === 'loaded'"
            />
          </view>
          <MobileRoute
            emphasis="subtitle"
            :origin="row.origin_station || row.origin_city || '发货地待确认'"
            :destination="row.destination_station || row.destination_city || '收货地待确认'"
          />
          <view class="dispatch-row__footer">
            <text class="mobile-row__detail dispatch-row__cargo">{{ cargoLabel(row) }}</text>
            <view class="dispatch-row__indicator" aria-hidden="true">
              <MobileSelectionMark v-if="selecting" :selected="checked.has(row.id)" multiple />
              <MobileIcon v-else name="arrow-right" size="16px" tone="muted" />
            </view>
          </view>
        </view>
      </MobileAction>
      <MobileListFooter
        :loading="moreBusy" :error="moreError" :count="records.length" :total="total"
        reserve-space :can-load-more="hasMore && !busy && !error" :finished="!hasMore && !error"
        auto-load :auto-load-key="autoKey" error-title="无法加载更多运单" @more="append"
      />
    </template>
    <MobileEmptyState
      v-else class="shipper-card" icon="waybill"
      :title="auth.permits(mode) ? '当前暂无运单' : '账号暂无运单查看权限'"
      :description="auth.permits(mode) ? undefined : '如需查看运单，请联系管理员开通权限。'"
    />
  </view>
</template>

<style scoped lang="scss">
.dispatch-list-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  padding-inline-start: 2px;
}
.dispatch-tools, .dispatch-row__footer { display: flex; flex-direction: row; align-items: center; gap: var(--mobile-space-2); }
.dispatch-row.mobile-action { flex-direction: column; flex-wrap: nowrap; align-items: stretch; }
.dispatch-row__content { width: 100%; min-width: 0; display: flex; flex-direction: column; align-items: stretch; justify-content: flex-start; text-align: left; gap: var(--mobile-space-2); }
.dispatch-row__indicator { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 24px; height: 24px; }
.dispatch-row__footer { width: 100%; min-width: 0; justify-content: space-between; border-top: 1px solid var(--mobile-workspace-line); padding-top: var(--mobile-space-2); }
.dispatch-row__number {
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  font-weight: var(--mobile-font-semibold);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dispatch-row__cargo { flex: 1; min-width: 0; margin-right: 8px; overflow-wrap: anywhere; }

/* #ifdef APP && VUE3-VAPOR */
.dispatch-list-heading { margin-top: 8px; margin-bottom: 8px; }
.dispatch-row__number { margin-bottom: 8px; }
.dispatch-count { margin: 8px 2px; }
.dispatch-row__content, .dispatch-row__footer { flex-shrink: 0; }
.dispatch-row__footer { margin-top: 8px; }
/* #endif */
</style>
