<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { useOffsetList } from '@mobile-core/offset-list'
import { runNativePull } from '@mobile-core/pull-down-refresh'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { workspaceBackAction } from '@mobile-core/application-navigation'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { isMasterKind, masterNames, hasMasterButton, type MasterKind } from '@/utils/records/master-data'
import { listMaster } from '@/api/directory/master-data'
import { STAFF_PAGE_SIZE } from '@/api/staff/staff'
import { userMessage } from '@/api/supabase'
import { workspace } from '@/utils/workspace'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const kind = ref<MasterKind>()
const searchText = ref('')
const keyword = ref('')
const refreshing = ref(false)
const title = computed(() => kind.value ? workspace(kind.value).title : '基础资料')
const returnToSource = getCurrentPages().length <= 1 ? workspaceBackAction() : undefined
const createLabel = computed(() => '新增' + (kind.value ? masterNames[kind.value] : ''))
function permitted(action: 'View' | 'Add' | 'Invite') {
  if (!kind.value || !auth.staff || !auth.permits(kind.value)) return false
  return hasMasterButton(kind.value, action, auth.staffButtons)
}
const { records, overview, total, busy, moreBusy, error, moreError, hasMore, autoKey, reload, resume, reset, append } =
  useOffsetList<{ id: string; title: string; summary: string; state: string }, { denied: boolean }>(async (offset, current) => {
    if (!offset && auth.staff) await auth.loadStaffAccess(true)
    if (!current()) return
    const target = kind.value
    if (!target || !permitted('View')) return { records: [], total: 0, overview: { denied: true } }
    const page = await auth.authenticated(token => listMaster(token, target, keyword.value, offset))
    return { ...page, overview: { denied: false } }
  }, STAFF_PAGE_SIZE, cause => userMessage(cause, '资料读取失败，请稍后重试。'))
function refresh() { if (auth.guard()) { reset(); return reload() } }
function pullRefresh() {
  return runNativePull(refreshing, () => auth.guard() && reload(true))
}
function search(value: string) { keyword.value = value.trim(); void refresh() }
function setKind(value: unknown) {
  kind.value = isMasterKind(value) ? value : undefined
  keyword.value = searchText.value = ''
}
onLoad(query => setKind(query?.key))
watchMobilePageQuery('/pages/mine/Master', query => {
  if (query.key !== kind.value) { setKind(query.key); void refresh() }
})
onShow(() => {
  if (!auth.guard()) return
  // Recheck permissions and all visible pages, including edits whose result was uncertain.
  return records.value.length ? resume() : reload()
})
watch([() => auth.session?.user.id, () => auth.staff], () => {
  searchText.value = keyword.value = ''
  reset()
}, { flush: 'sync' })
function open(id?: string, invite = false) {
  if (kind.value && permitted(id ? 'View' : invite ? 'Invite' : 'Add')) uni.navigateTo({ url: '/pages/mine/MasterRecord?key=' + kind.value + (id ? '&id=' + encodeURIComponent(id) : invite ? '&invite=1' : '&create=1') })
}
</script>
<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact','page shipper-page mobile-page',themeName]"
    scroll-body-id="master-list-body" refreshable :refreshing="refreshing" @refresh="pullRefresh" @more="searchText.trim() === keyword && append(true)">
    <template #header><MobileTopBar capsule="always" :title="title" show-back :back-action="returnToSource" back-fallback="/pages/mine/index" /></template>
    <view class="shipper-content mobile-list-stack" role="main">
      <MobileEmptyState v-if="overview?.denied" icon="lock" title="暂无查看权限" description="请联系管理员开通这项基础资料权限。" />
      <template v-else>
        <view class="mobile-group-section">
          <MobileSearch v-model="searchText" name="master-search" :label="'搜索' + title" :placeholder="kind === 'vehicle' || kind === 'trailer' ? '搜索车牌号' : '输入名称或关键词'" live liquid @search="search" />
        </view>
        <view v-if="overview && permitted('Add')" class="mobile-group-section">
          <MobileAction block tone="primary" leading-icon="add" :label="createLabel" @click="open()" />
        </view>
        <view v-if="overview && kind === 'driver' && permitted('Invite')" class="mobile-group-section">
          <MobileAction block variant="link" @click="open(undefined, true)">邀请司机</MobileAction>
        </view>
        <MobilePageSkeleton v-if="!records.length && (busy || error)" :error="error" label="正在加载资料…" @retry="refresh" />
        <template v-else-if="overview">
          <MobileLoadError v-if="error" inline title="资料暂未更新" :message="error" @retry="pullRefresh" />
          <MobileSectionHeading v-if="records.length" :title="keyword ? '搜索结果' : '资料列表'" :description="kind === 'cargo' && hasMore ? '已显示 ' + records.length + ' 条' : '共 ' + total + ' 条'" />
          <view v-if="records.length" class="mobile-group">
            <MobileAction v-for="(item, index) in records" :key="item.id" class="mobile-row" variant="row" wrap @click="open(item.id)">
              <!-- #ifdef APP && VUE3-VAPOR -->
              <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
              <!-- #endif -->
              <view class="mobile-row__body">
                <text class="mobile-row__label master-name">{{ item.title }}</text>
                <text v-if="item.summary" class="mobile-row__detail master-name">{{ item.summary }}</text>
              </view>
              <text v-if="item.state" class="mobile-row__detail">{{ item.state }}</text>
              <MobileIcon name="chevron" size="14px" class="mobile-row__chevron" />
            </MobileAction>
          </view>
          <MobileEmptyState v-else :icon="kind ? workspace(kind).icon : 'document'" :title="keyword ? '没有匹配的资料' : '暂无' + title" :description="keyword ? '可以缩短关键词再试。' : undefined" />
      <MobileListFooter v-if="records.length && !error" reserve-space :loading="moreBusy" :error="moreError" :count="records.length" :can-load-more="hasMore && !busy" :finished="!hasMore" :auto-load="searchText.trim() === keyword" :auto-load-key="autoKey" @more="append" />
        </template>
      </template>
    </view>
  </MobileWorkspace>
</template>
<style scoped>
.master-name { white-space: normal; overflow-wrap: anywhere; }
</style>
