<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, ref, watch } from 'vue'
import MobileUsageGuide from '@mobile-core/components/MobileUsageGuide.vue'
import { staffGuide } from '../../usage-guide'
import { onLoad, onUnload } from '@dcloudio/uni-app'
// #ifndef H5
import { onReachBottom } from '@dcloudio/uni-app'
// #endif
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import type { OrderCursor, OrderFilter, OrderSummary } from '@/api/types'
import { userMessage } from '@/api/supabase'
import { usePageTheme } from '@/composables/usePageTheme'
import { useShipmentRefresh, useShipper } from '@/composables/useShipper'
import { openShipmentForm, ORDER_FILTERS } from '@/utils/orders'
import TmsBottomNav from '@/components/business/TmsBottomNav.vue'
import TmsDispatchWorkbench from '@/components/business/TmsDispatchWorkbench.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import TmsOrderCard from '@/components/business/TmsOrderCard.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { leaveWorkspace, workspaceAccount } from '@mobile-core/workspace-account'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import { createLatestRequest } from '@mobile-core/latest-request'

const { theme, themeName } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'order')
const { auth, demo, list, showShipment, shipmentOwner } = useShipper()
const filter = ref<OrderFilter>('all')
const guideOpen = ref(false)
const guide = computed(() => staffGuide(auth.permits('pending'), auth.permits('loaded')))
const search = ref('')
const keyword = ref('')
const orders = ref<OrderSummary[]>([])
const cursor = ref<OrderCursor | null>(null)
const busy = ref(false)
const moreBusy = ref(false)
const error = ref('')
const moreError = ref('')
const staffList = ref<InstanceType<typeof TmsDispatchWorkbench>>()
const requests = createLatestRequest()


function readFilter(query?: Record<string, unknown>) {
  return ORDER_FILTERS.find(({ value }) => value === query?.filter)?.value || 'all'
}

onLoad((query) => { filter.value = readFilter(query) })
watchMobilePageQuery('/pages/order/index', (query) => {
  selectFilter(readFilter(query))
})
const shipmentRefresh = useShipmentRefresh(refresh)
onUnload(requests.invalidate)
usePullDownRefresh(() => refresh(true), () => !busy.value && !moreBusy.value)
// #ifndef H5
onReachBottom(() => {
  if (auth.staff) void staffList.value?.append(true)
  else void loadMore(true)
})
// #endif
watch(shipmentOwner, () => {
  requests.invalidate()
  busy.value = false
  clearResults()
  shipmentRefresh.invalidate()
}, { flush: 'sync' })

function clearResults() {
  moreBusy.value = false
  error.value = ''
  moreError.value = ''
  orders.value = []
  cursor.value = null
}

async function refresh(preserveRows = false) {
  if (!auth.guard()) return
  shipmentRefresh.markShown()
  if (auth.staff) {
    await staffList.value?.load()
    return
  }
  const isCurrent = requests.start()
  const term = keyword.value
  busy.value = true
  if (preserveRows) {
    error.value = ''
    moreError.value = ''
  } else {
    clearResults()
  }
  try {
    const result = await list({ filter: filter.value, keyword: term, cursor: null })
    if (!isCurrent() || search.value.trim() !== term) return
    orders.value = result.items
    cursor.value = result.nextCursor
  } catch (cause) {
    if (isCurrent() && search.value.trim() === term) error.value = userMessage(cause, '订单加载失败，请重新加载。')
  } finally {
    if (isCurrent()) busy.value = false
  }
}

function selectFilter(value: OrderFilter) {
  if (filter.value === value) return
  filter.value = value
  void refresh()
}

function applySearch(value: string) {
  keyword.value = value
  void refresh()
}

function resetFilters() {
  filter.value = 'all'
  // MobileSearch emits the empty live search when its model is cleared.
  if (search.value.trim()) search.value = ''
  else applySearch('')
}

async function loadMore(automatic = false) {
  if (!cursor.value || busy.value || moreBusy.value || (automatic && moreError.value)) return
  const isCurrent = requests.snapshot()
  const term = keyword.value
  if (search.value.trim() !== term) return
  moreBusy.value = true
  moreError.value = ''
  try {
    const result = await list({ filter: filter.value, keyword: term, cursor: cursor.value })
    if (!isCurrent() || search.value.trim() !== term) return
    const stitched = new Map(orders.value.map((row) => [row.id, row]))
    for (const row of result.items) stitched.set(row.id, row)
    orders.value = [...stitched.values()]
    cursor.value = result.nextCursor?.id === cursor.value?.id ? null : result.nextCursor
  } catch (cause) {
    if (isCurrent() && search.value.trim() === term) moreError.value = userMessage(cause, '加载更多失败，请重试。')
  } finally {
    if (isCurrent()) moreBusy.value = false
  }
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <MobileTopBar capsule="always" title="运单" :eyebrow="demo ? '演示模式' : undefined"
      :show-back="auth.staff && workspaceAccount()" :back-action="leaveWorkspace" back-label="返回工作台"
      :show-menu="auth.staff" menu-icon="message" menu-label="AI 使用指南" @menu="guideOpen = true" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <template v-if="!auth.staff">
        <view class="shipper-stack order-filters">
          <MobileSearch
            v-model="search" class="order-search" name="order-search" label="搜索订单号、站点或货名"
            placeholder="单号/站点/货名" live liquid @search="applySearch"
          />
          <MobileSegmented class="order-status-options" :model-value="filter" :options="ORDER_FILTERS" label="订单状态" @update:model-value="selectFilter" />
        </view>

        <MobileLoadError v-if="error && orders.length" inline title="订单刷新失败" message="仍显示上次加载的订单。" @retry="refresh(true)" />
        <TmsPageSkeleton v-if="!orders.length && (busy || error)" compact label="正在加载订单…" :error="error" @retry="refresh()" />
        <view v-else-if="orders.length" class="shipper-stack" :aria-busy="busy">
          <view class="shipper-heading order-list-heading">
            <text class="section-title" role="heading" aria-level="2">{{ filter === 'all' && !keyword ? '全部订单' : '筛选结果' }}</text>
            <text class="shipper-copy" role="status">{{ busy ? '正在更新…' : (cursor ? '已显示 ' : '共 ') + orders.length + ' 张' }}</text>
          </view>
          <TmsOrderCard v-for="order in orders" :key="order.id" :order="order" />
          <MobileListFooter
            :loading="moreBusy" :can-load-more="Boolean(cursor) && !busy" :error="moreError"
            auto-load :auto-load-key="cursor?.id || ''" :count="orders.length" :finished="!cursor && !busy"
            error-title="无法加载更多订单" retry-text="重试加载" @more="loadMore"
          />
        </view>
        <MobileEmptyState
          v-else class="shipper-card" icon="waybill"
          :title="keyword || filter !== 'all' ? '没有符合条件的订单' : '暂无订单'"
          :description="keyword || filter !== 'all' ? '可更换关键词或切换状态查看。' : showShipment ? '提交发货委托后，可在这里查单。' : undefined"
        >
          <MobileAction v-if="keyword || filter !== 'all'" variant="link" @click="resetFilters">清除筛选</MobileAction>
          <MobileAction
              v-else-if="showShipment" class="tms-primary-action" tone="primary" block @click="openShipmentForm"
          >我要发货</MobileAction>
        </MobileEmptyState>
      </template>

      <TmsDispatchWorkbench v-if="auth.staff" ref="staffList" />
    </view>
    <TmsBottomNav active="order" />
    <MobileUsageGuide v-if="auth.staff" v-model="guideOpen" :guide="guide" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.order-list-heading { margin-inline: 2px; }
.order-filters.shipper-stack { gap: var(--mobile-space-2); }

/* #ifdef APP && VUE3-VAPOR */
.order-filters { margin-bottom: 12px; }
.order-status-options { margin-top: 8px; }
.order-list-heading { margin-bottom: 8px; }
/* #endif */
</style>
