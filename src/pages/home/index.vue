<script setup lang="ts">
import { BUSINESS_GROUPS, openBusiness, workspace } from '@/utils/workspace'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileActionGroup from '@mobile-core/components/MobileActionGroup.vue'
import { menuDestination } from '@mobile-core/menu-destination'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { openOrders, openShipmentForm, orderMetrics } from '@/utils/orders'
import TmsBottomNav from '@/components/business/TmsBottomNav.vue'
import TmsAction from '@mobile-core/components/MobileAction.vue'
import MobileUsageGuide from '@mobile-core/components/MobileUsageGuide.vue'
import { shipperGuide } from '../../usage-guide'
import MobileGlassMenu from '@mobile-core/components/MobileGlassMenu.vue'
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
const sceneMotion = useSceneMotion(() => 'home')
const { auth, dashboard, demo } = useShipper()
const workspaceOrigin = import.meta.env.VITE_MOBILE_WORKSPACE_ORIGIN || ''
const workspaceReturnUrl = import.meta.env.VITE_MOBILE_WORKSPACE_RETURN_URL || undefined
const actionsOpen = ref(false)
const guideOpen = ref(false)
const guide = computed(() => shipperGuide(Boolean(data.value?.profile.canCreate)))
const { data, busy, error, load } = usePageResource(dashboard, '工作台加载失败，请重新加载。')
const metrics = computed(() => data.value ? orderMetrics(data.value.counts) : [])

function selectMetric(index: number) {
  const metric = metrics.value[index]
  if (metric) openOrders(metric.key)
}

const staffTab = ref('')
const staffDirectory = usePageResource(async () => {
  await auth.loadStaffAccess(true)
  if (!auth.hasBusiness && auth.hasTransport) openOrders()
  return true
}, '业务权限加载失败，请重新加载。')
const groups = computed(() => BUSINESS_GROUPS.map(group => ({
  ...group, keys: group.keys.filter(key => auth.permits(key))
})).filter(group => group.keys.length))
const tabs = computed(() => [...new Set(groups.value.map(group => group.tab))].map(label => ({ label, value: label })))
const currentTab = computed(() => tabs.value.find(tab => tab.value === staffTab.value)?.value || tabs.value[0]?.value)
const activeGroups = computed(() => groups.value.filter(group => group.tab === currentTab.value).map(group => ({
  title: group.title,
  actions: group.keys.map(key => ({
    key, label: workspace(key).title, icon: workspace(key).icon, open: () => openBusiness(key)
  }))
})))

function refresh() {
  if (!auth.guard()) return Promise.resolve()
  return auth.staff ? staffDirectory.load() : load()
}
const settings = menuDestination(actionsOpen, '/pages/settings/index')
const menuItems = computed(() => [
  { id: 'refresh', label: '刷新工作台', icon: 'refresh', disabled: busy.value },
  { id: 'appearance', label: '外观设置', icon: 'settings' },
  { id: 'guide', label: 'AI 使用指南', icon: 'message' }
] as const)
function selectMenu(id: string) {
  if (id === 'refresh') void refresh()
  if (id === 'appearance') settings()
  if (id === 'guide') guideOpen.value = true
}
onShow(refresh)
onPullDownRefresh(async () => { await refresh(); uni.stopPullDownRefresh() })
</script>

<template>
  <MobileWorkspace v-if="auth.staff" :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <MobileTopBar capsule="always" title="工作台" :show-back="workspaceAccount()" :back-action="leaveWorkspace" back-label="返回工作台" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <TmsPageSkeleton v-if="!staffDirectory.data.value" :error="staffDirectory.error.value" @retry="refresh" />
      <template v-else-if="currentTab">
        <MobileSegmented v-if="tabs.length > 1" label="工作台分类" single-row surface="hybrid"
          :options="tabs" :model-value="currentTab" @update:model-value="staffTab = $event" />
        <view v-for="group in activeGroups" :key="group.title" class="home-section">
          <MobileSectionHeading :title="group.title" />
          <MobileActionGroup :actions="group.actions" :label="group.title" />
        </view>
      </template>
      <MobileEmptyState v-else icon="document" title="暂无可用业务" description="请联系管理员开通菜单和查看权限。" />
    </view>
    <TmsBottomNav active="home" />
  </MobileWorkspace>
  <MobileWorkspace v-else :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page shipper-home-page', themeName]">
    <MobileTopBar
      capsule="always"
      title="发货工作台"
      :show-back="workspaceAccount()" :back-action="leaveWorkspace" back-label="返回工作台"
      :eyebrow="demo ? '演示模式' : undefined"
      :subtitle="data?.profile.customerName"
      show-menu menu-label="工作台操作" @menu="actionsOpen = true"
    />

    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed home-content" role="main">
      <template v-if="data">
        <view class="mobile-group">
          <view class="home-next">
            <MobileSectionHeading v-if="!data.profile.canCreate" title="订单查询" description="可查订单、回单与对账。发货权限请联系服务商开通。" />
            <TmsAction v-if="data.profile.canCreate" class="tms-primary-action" tone="primary" block @click="openShipmentForm">
              <MobileInlineLabel icon="add" icon-size="16px" label-tone="on-accent" label="我要发货" />
            </TmsAction>
            <TmsAction v-else class="tms-primary-action" tone="primary" block @click="openOrders()">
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
    <MobileGlassMenu v-model="actionsOpen" mode="sheet" trigger-id="shipper-actions" label="工作台操作"
      :items="menuItems" @select="selectMenu">
      <MobileWorkspaceReturn :workspace-origin="workspaceOrigin" :return-url="workspaceReturnUrl" />
    </MobileGlassMenu>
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
