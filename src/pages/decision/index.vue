<script setup lang="ts">
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileActionGroup from '@mobile-core/components/MobileActionGroup.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import ShipperRootHeader from '@/components/business/layout/ShipperRootHeader/index.vue'
import TmsBottomNav from '@/components/business/layout/TmsBottomNav/index.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { DECISIONS, openBusiness, workspace } from '@/utils/workspace'

const { auth } = useShipper()
const { theme, themeName } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'decision')
const { data, error, load } = usePageResource(async () => {
  await auth.loadStaffAccess(true)
  return true
}, '报表权限加载失败，请重新加载。')
const actions = computed(() => DECISIONS.filter(key => auth.permits(key)).map(key => ({
  key, label: workspace(key).title, icon: workspace(key).icon, open: () => openBusiness(key)
})))
function refresh() {
  if (!auth.guard()) return
  if (!auth.staff) return uni.reLaunch({ url: '/pages/home/index' })
  return load()
}
onShow(refresh)
usePullDownRefresh(refresh)
</script>

<template>
  <MobileWorkspace v-if="auth.staff" :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <ShipperRootHeader tab="decision" title="经营决策" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <MobilePageSkeleton v-if="!data || error" :error="error" @retry="refresh" />
      <MobileActionGroup v-else-if="actions.length" :actions="actions" label="经营决策" />
      <MobileEmptyState v-else icon="lock" title="暂无可用报表" description="请联系管理员开通报表权限。" />
    </view>
    <TmsBottomNav active="decision" />
  </MobileWorkspace>
</template>
