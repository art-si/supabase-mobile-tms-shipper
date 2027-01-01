<script setup lang="ts">
import { BUSINESS_GROUPS, staffWorkspaceUrl, workspace } from '@/utils/workspace'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileActionGroup from '@mobile-core/components/MobileActionGroup.vue'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, ref } from 'vue'
import { onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { rpc, type WorkbenchMode } from '@/api/staff/staff'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { openOrders, openShipmentForm, orderMetrics } from '@/utils/orders'
import TmsBottomNav from '@/components/business/layout/TmsBottomNav/index.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import ShipperRootHeader from '@/components/business/layout/ShipperRootHeader/index.vue'
import MobileInlineLabel from '@mobile-core/components/MobileInlineLabel.vue'
import MobileMetricGrid from '@mobile-core/components/MobileMetricGrid.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import TmsOrderCard from '@/components/business/order/TmsOrderCard/index.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { name as shipperName } from '../../manifest.json'

const { theme, themeName } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'home')
const { auth, dashboard } = useShipper()
const { data, busy, error, load } = usePageResource(dashboard, '工作台加载失败，请重新加载。')
const metrics = computed(() => data.value ? orderMetrics(data.value.counts) : [])

function selectMetric(index: number) {
  const metric = metrics.value[index]
  if (metric) openOrders(metric.key)
}

const staffTab = ref('')
const staffDirectory = usePageResource(async () => {
  await auth.loadStaffAccess(true)
  if (auth.hasTransport) void counts.load()
  return true
}, '业务权限加载失败，请重新加载。')
const groups = computed(() => BUSINESS_GROUPS.filter(group => group.tab !== '经营' && !group.keys.some(key => key === 'approval')).map(group => ({
  ...group, keys: group.keys.filter(key => auth.permits(key))
})).filter(group => group.keys.length))
const tabs = computed(() => {
  const labels = groups.value.map(group => group.tab)
  if (auth.hasTransport && !labels.includes('业务')) labels.unshift('业务')
  return [...new Set(labels)].map(label => ({ label, value: label }))
})
const dispatchModes = computed(() => (['pending', 'loaded'] as const).filter(mode => auth.permits(mode)))
const counts = usePageResource(async () => {
  const result: Partial<Record<WorkbenchMode, number>> = {}
  await Promise.all(dispatchModes.value.map(async mode => {
    const { total } = await auth.authenticated(token => rpc<{ total: number }>(token, 'tms_list_dispatch_workbench_secure', {
      p_mode: mode, p_from: 0, p_to: 0, p_count_only: true, p_filters: {}
    }))
    if (Number.isSafeInteger(total) && total >= 0) result[mode] = total
  }))
  return result
}, '运单数量加载失败。')
const dispatchMetrics = computed(() => dispatchModes.value.map(mode => ({
  label: mode === 'pending' ? '待配载' : '已配载', value: counts.data.value?.[mode] ?? '—', unit: '单'
})))
function openStaffOrder(key: WorkbenchMode | 'open') {
  uni.navigateTo({ url: staffWorkspaceUrl(key) })
}
function selectDispatchMetric(index: number) {
  const mode = dispatchModes.value[index]
  if (mode) openStaffOrder(mode)
}
const currentTab = computed(() => tabs.value.find(tab => tab.value === staffTab.value)?.value || tabs.value[0]?.value)
const activeGroups = computed(() => groups.value.filter(group => group.tab === currentTab.value).map(group => ({
  title: group.title,
  actions: group.keys.map(key => ({
    key, label: workspace(key).title, icon: workspace(key).icon, open: () => uni.navigateTo({ url: staffWorkspaceUrl(key) })
  }))
})))

function refresh() {
  if (!auth.guard()) return Promise.resolve()
  return auth.staff ? staffDirectory.load() : load()
}
onShow(refresh)
onPullDownRefresh(async () => { await refresh(); uni.stopPullDownRefresh() })
</script>

<template>
  <MobileWorkspace v-if="auth.staff" :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <ShipperRootHeader tab="home" :title="shipperName" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed home-content" role="main">
      <MobilePageSkeleton v-if="!staffDirectory.data.value" :error="staffDirectory.error.value" @retry="refresh" />
      <template v-else-if="currentTab">
        <MobileSegmented v-if="tabs.length > 1" label="工作台分类" single-row surface="hybrid"
          :options="tabs" :model-value="currentTab" @update:model-value="staffTab = $event" />
        <view v-if="currentTab === '业务' && auth.hasTransport" class="home-section">
          <MobileSectionHeading title="发货与调度" />
          <view class="mobile-group">
            <view v-if="auth.permits('open')" class="home-next">
              <MobileAction class="tms-primary-action" block tone="primary" @click="openStaffOrder('open')">
                <MobileInlineLabel icon="add" label="发货开单" label-tone="on-accent" />
              </MobileAction>
            </view>
            <view v-if="dispatchMetrics.length" class="home-overview" :class="{ 'home-secondary': auth.permits('open') }">
              <MobileMetricGrid :items="dispatchMetrics" selectable @select="selectDispatchMetric" />
              <MobileAction v-if="counts.error.value" variant="link" @click="counts.load">重新获取运单数量</MobileAction>
            </view>
          </view>
        </view>
        <view v-for="group in activeGroups" :key="group.title" class="home-section">
          <MobileSectionHeading :title="group.title" />
          <MobileActionGroup :actions="group.actions" :label="group.title" />
        </view>
      </template>
      <MobileEmptyState v-else icon="document" title="暂无运输或财务业务"
        :description="auth.hasBusiness ? '请在底栏查看已开通的工作区。' : '请联系管理员开通菜单和查看权限。'" />
    </view>
    <TmsBottomNav active="home" />
  </MobileWorkspace>
  <MobileWorkspace v-else :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page shipper-home-page', themeName]">
    <ShipperRootHeader tab="home" :title="shipperName"
      :subtitle="data?.profile.customerName" refreshable :busy="busy" @refresh="refresh" />

    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed home-content" role="main">
      <template v-if="data">
        <view class="mobile-group">
          <view class="home-next">
            <MobileSectionHeading v-if="!data.profile.canCreate" title="订单查询" description="可查订单、回单与对账。发货权限请联系服务商开通。" />
            <MobileAction v-if="data.profile.canCreate" class="tms-primary-action" tone="primary" block @click="openShipmentForm">
              <MobileInlineLabel icon="add" icon-size="16px" label-tone="on-accent" label="我要发货" />
            </MobileAction>
            <MobileAction v-else class="tms-primary-action" tone="primary" block @click="openOrders()">
              <MobileInlineLabel icon="waybill" icon-size="16px" label-tone="on-accent" label="查看我的订单" />
            </MobileAction>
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
      <MobilePageSkeleton v-else label="正在加载工作台…" :error="error" @retry="refresh" />
    </view>

    <TmsBottomNav active="home" />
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
.home-content { --mobile-workspace-card-padding: 12px; }
.home-overview { --mobile-section-heading-gap: 0px; }
.home-section { margin-top: 12px; --mobile-action-group-top: 12px; }
/* #endif */
</style>
