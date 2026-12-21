<script setup lang="ts">
import { menuDestination } from '@mobile-core/menu-destination'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { openOrders, openShipmentForm } from '@/utils/orders'
import type { OrderGroup } from '@/api/types'
import TmsBottomNav from '@/components/business/TmsBottomNav.vue'
import TmsAction from '@mobile-core/components/MobileAction.vue'
import MobileUsageGuide from '@mobile-core/components/MobileUsageGuide.vue'
import { shipperGuide } from '../../usage-guide'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileWorkspaceReturn from '@mobile-core/components/MobileWorkspaceReturn.vue'
import { leaveWorkspace, workspaceAccount } from '@mobile-core/workspace-account'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileInlineLabel from '@mobile-core/components/MobileInlineLabel.vue'
import MobileMetricGrid from '@mobile-core/components/MobileMetricGrid.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import TmsOrderCard from '@/components/business/TmsOrderCard.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'

const { theme, themeName } = usePageTheme()
const { auth, dashboard, demo } = useShipper()
const workspaceOrigin = import.meta.env.VITE_MOBILE_WORKSPACE_ORIGIN || ''
const workspaceReturnUrl = import.meta.env.VITE_MOBILE_WORKSPACE_RETURN_URL || undefined
const actionsOpen = ref(false)
const guideOpen = ref(false)
const guide = computed(() => shipperGuide(Boolean(data.value?.profile.canCreate)))
function openGuide() {
  actionsOpen.value = false
  guideOpen.value = true
}
const { data, busy, error, load } = usePageResource(dashboard, '工作台加载失败，请重新加载。')
const metrics = computed(() => {
  const counts = data.value?.counts
  if (!counts) return []
  return [
    { key: 'pending', label: '待发运', value: counts.pending, unit: '单' },
    { key: 'in_progress', label: '履约中', value: counts.in_progress, unit: '单' },
    { key: 'signed', label: '已签收', value: counts.signed, unit: '单' }
  ] satisfies { key: OrderGroup; label: string; value: number; unit: string }[]
})

function selectMetric(index: number) {
  const metric = metrics.value[index]
  if (metric) openOrders(metric.key)
}

function refresh() {
  if (!auth.guard()) return Promise.resolve()
  // Older homepage links must land on the employee's real task, not a transit screen.
  if (auth.staff) {
    openOrders()
    return Promise.resolve()
  }
  return load()
}
function refreshFromMenu() {
  actionsOpen.value = false
  void refresh()
}
const settings = menuDestination(actionsOpen, '/pages/settings/index')
onShow(refresh)
onPullDownRefresh(async () => { await refresh(); uni.stopPullDownRefresh() })
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" v-if="!auth.staff" :container-class="['mobile-compact', 'page shipper-page shipper-home-page', themeName]">
    <MobileTopBar
      capsule="always"
      title="发货工作台"
      :show-back="workspaceAccount()" :back-action="leaveWorkspace" back-label="返回工作台"
      :eyebrow="demo ? '演示模式' : undefined"
      :subtitle="data?.profile.customerName"
      show-menu menu-label="工作台操作" @menu="actionsOpen = true"
    />

    <view class="shipper-content shipper-content--tabbed home-content" role="main">
      <template v-if="data">
        <view class="mobile-group">
          <view class="home-next">
            <MobileSectionHeading v-if="!data.profile.canCreate" title="订单查询" description="可查订单、回单与对账。发货权限请联系服务商开通。" />
            <TmsAction v-if="data.profile.canCreate" class="tms-primary-action" @click="openShipmentForm">
              <MobileInlineLabel icon="add" icon-size="16px" label-tone="on-accent" label="我要发货" />
            </TmsAction>
            <TmsAction v-else class="tms-primary-action" @click="openOrders()">
              <MobileInlineLabel icon="waybill" icon-size="16px" label-tone="on-accent" label="查看我的订单" />
            </TmsAction>
          </view>
          <view class="home-overview home-secondary">
            <MobileSectionHeading title="订单概览" action-label="全部订单" @action="openOrders()" />
            <MobileMetricGrid :items="metrics" selectable @select="selectMetric" />
          </view>
        </view>

        <view class="home-section">
          <MobileSectionHeading title="最近订单" />
          <view v-if="data.recent.length" class="shipper-stack">
            <TmsOrderCard v-for="order in data.recent" :key="order.id" :order="order" />
          </view>
          <MobileEmptyState v-else class="shipper-card" icon="waybill" title="暂无订单"
            :description="data.profile.canCreate ? '提交发货委托后，可在这里查看运输进度。' : undefined" />
        </view>
      </template>
      <TmsPageSkeleton v-else label="正在加载工作台…" :error="error" @retry="refresh" />
    </view>

    <TmsBottomNav active="home" />
    <MobileBottomSheet v-model="actionsOpen" title="工作台操作" close-label="关闭工作台操作" compact-title material="glass">
      <view class="mobile-action-menu">
        <MobileWorkspaceReturn :workspace-origin="workspaceOrigin" :return-url="workspaceReturnUrl" />
        <TmsAction class="mobile-action-menu__row" :disabled="busy" @click="refreshFromMenu">
          <MobileInlineLabel icon="refresh" label="刷新工作台" icon-size="20px" />
        </TmsAction>
        <TmsAction class="mobile-action-menu__row" @click="settings">
          <MobileInlineLabel icon="settings" label="外观设置" icon-size="20px" />
        </TmsAction>
        <TmsAction class="mobile-action-menu__row" @click="openGuide">
          <MobileInlineLabel icon="message" label="AI 使用指南" icon-size="20px" />
        </TmsAction>
      </view>
    </MobileBottomSheet>
    <MobileUsageGuide v-model="guideOpen" :guide="guide" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.shipper-home-page { --mobile-header-subtitle-wrap: normal; }
.home-content { gap: var(--mobile-space-3); }
.home-section { display: grid; gap: var(--mobile-space-2); min-width: 0; }
.home-next {
  display: grid;
  gap: var(--mobile-space-3);
  padding: var(--mobile-workspace-card-padding);
}
.home-secondary { border-top: 1px solid var(--mobile-workspace-line); }
.home-overview {
  --mobile-metric-grid-border: 0;
  --mobile-metric-stroke: 0px;
  --mobile-metric-grid-background: transparent;
  --mobile-metric-grid-radius: 0;
  --mobile-metric-height: 64px;
  padding: var(--mobile-space-1) var(--mobile-workspace-card-padding) var(--mobile-space-2);
}

/* #ifdef APP && VUE3-VAPOR */
.home-section { margin-top: 12px; }
/* #endif */
</style>
