<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fetchWorkbench, STAFF_PAGE_SIZE, type WorkbenchMode } from '@/api/staff'
import { useOffsetList } from '@mobile-core/offset-list'
import { userMessage } from '@/api/supabase'
import { useAuthStore } from '@/stores/auth'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileRoute from '@mobile-core/components/MobileRoute.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import TmsStatusTag from './TmsStatusTag.vue'

defineOptions({ options: { styleIsolation: 'shared' } })

const auth = useAuthStore()
const mode = ref<WorkbenchMode>('pending')
const options = computed(() => ([
  { value: 'pending', label: '待配载' },
  { value: 'loaded', label: '已配载' }
] as const).filter(({ value }) => auth.permits(value)))
const { records, total, busy, error, moreBusy, moreError, hasMore, autoKey, reload, append, reset } = useOffsetList(
  async (offset) => {
    await auth.loadStaffAccess()
    const fallback = options.value[0]?.value
    if (!fallback) return { records: [], total: 0 }
    if (!auth.permits(mode.value)) mode.value = fallback
    return auth.authenticated((token) => fetchWorkbench(token, mode.value, offset))
  },
  STAFF_PAGE_SIZE,
  (cause, more) => userMessage(cause, more ? '无法加载更多运单，请重试。' : '运单工作台加载失败，请重试。'),
)

function select(next: WorkbenchMode) {
  if (mode.value === next) return
  mode.value = next
  reset()
  void reload()
}

watch(() => auth.session?.user.id, reset, { flush: 'sync' })
const load = () => reload(true)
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
      <text v-if="!busy && !error" class="shipper-copy" role="status">共 {{ total }} 张运单</text>
    </view>
    <MobileLoadError v-if="error && records.length" inline title="刷新未完成" :message="error" @retry="load" />
    <TmsPageSkeleton v-if="!records.length && (busy || error)" compact label="正在加载运单…" :error="error" @retry="load" />
    <template v-else-if="records.length">
      <view v-for="row in records" :key="row.id" class="card shipper-card shipper-stack dispatch-row">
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
        <text class="shipper-copy dispatch-row__cargo">
          {{ row.cargo_name || row.cargo_items?.[0]?.cargo_name || '货物' }}
          <template v-if="row.execution_kind === 'merge'"> · 合单</template>
          <template v-else-if="row.execution_kind === 'split'"> · 拆单</template>
        </text>
      </view>
      <MobileListFooter
        :loading="moreBusy" :error="moreError" :count="records.length" :total="total"
        :can-load-more="hasMore && !busy && !error" :finished="!hasMore && !busy && !error"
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
.dispatch-row { gap: var(--mobile-space-2); }
.dispatch-row__number {
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  font-weight: var(--mobile-font-semibold);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.dispatch-row__cargo { font-size: var(--mobile-type-label); overflow-wrap: anywhere; padding-top: var(--mobile-space-2); border-top: 1px solid var(--mobile-workspace-line); }

/* #ifdef APP && VUE3-VAPOR */
.dispatch-list-heading { margin-top: 8px; margin-bottom: 8px; }
.dispatch-row { margin-bottom: 12px; }
.dispatch-row__number { margin-bottom: 8px; }
.dispatch-row__cargo { margin-top: 8px; }
/* #endif */
</style>
