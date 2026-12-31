<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { customerWorkspaceUrl, staffWorkspaceUrl, isWorkspaceKey, type WorkspaceKey } from '@/utils/workspace'
import { userMessage } from '@/api/supabase'

const { theme, themeName } = usePageTheme()
const auth = useAuthStore()
const key = ref<WorkspaceKey>()
const denied = ref('')
const error = ref('')
let version = 0
// #ifdef APP-ANDROID || APP-HARMONY
import { onHide, onUnload } from '@dcloudio/uni-app'
import { claimStaffEntry } from '@/utils/staff-inbox'
let staffEntry: (() => boolean) | undefined
function cancelPendingEntry() { if (staffEntry) version++ }
onHide(cancelPendingEntry)
onUnload(cancelPendingEntry)
// #endif

function readKey(query?: Record<string, unknown>) {
  key.value = isWorkspaceKey(query?.key) ? query.key : undefined
  // #ifdef APP-ANDROID || APP-HARMONY
  if (query?.staff !== undefined) staffEntry = claimStaffEntry(query.staff === '1' ? key.value : undefined)
  // #endif
}
async function enter() {
  // #ifdef APP-ANDROID || APP-HARMONY
  if (staffEntry && !staffEntry()) { denied.value = '当前账号无法办理此业务'; return }
  // #endif
  if (!auth.guard()) return
  const request = ++version
  const target = key.value
  denied.value = error.value = ''
  if (!target) { denied.value = '找不到此业务入口'; return }
  try {
    const url = auth.staff
      ? await auth.checkWorkspaceAccess(target) ? staffWorkspaceUrl(target) : ''
      : customerWorkspaceUrl(target)
    if (request !== version) return
    // #ifdef APP-ANDROID || APP-HARMONY
    if (staffEntry && !staffEntry()) { denied.value = '当前账号无法办理此业务'; return }
    // #endif
    if (!url) { denied.value = '暂无此业务权限'; return }
    await uni.redirectTo({ url })
  } catch (cause) {
    if (request === version) error.value = userMessage(cause, '暂时无法打开业务，请重试。')
  }
}
onLoad(readKey)
onShow(enter)
watchMobilePageQuery('/pages/workspace/index', query => {
  if (key.value !== query.key) { readKey(query); void enter() }
})
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page', themeName]">
    <MobileTopBar title="业务办理" capsule="always" show-back back-fallback="/pages/mine/index" />
    <view class="shipper-content" role="main">
      <MobileEmptyState v-if="denied" icon="lock" :title="denied" description="请返回所属页面重新进入。" />
      <MobilePageSkeleton v-else label="正在打开业务…" :error="error" @retry="enter" />
    </view>
  </MobileWorkspace>
</template>
