<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { fetchStaffMessages, readStaffMessage, type StaffMessage } from '@/api/staff'
import { userMessage } from '@/api/supabase'
import type { OrderUpdate } from '@/api/types'
import { usePageResource, useShipmentRefresh, useShipper } from '@/composables/useShipper'
import { usePageTheme } from '@/composables/usePageTheme'
import { formatTime, openOrder, statusAppearance } from '@/utils/orders'
import { openBusiness, workspaceUrl, WORKSPACES } from '@/utils/workspace'
import TmsAction from '@mobile-core/components/MobileAction.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import TmsBottomNav from '@/components/business/TmsBottomNav.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { createLatestRequest } from '@mobile-core/latest-request'
// #ifdef APP && VUE3-VAPOR
import { openNativeWebsite } from '@mobile-core/external-links'
// #endif
// #ifdef H5
import { elementOf, type ElementTarget } from '@mobile-core/form-focus'
// #endif

type Message = { id: string; title: string; content: string; createdAt: string; isRead: boolean } &
  ({ order: OrderUpdate } | { staff: StaffMessage })

const { theme, themeName } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'message')
const { auth, demo, messages, readMessage, shipmentOwner } = useShipper()
const filter = ref<'all' | 'unread'>('all')
const unreadOnly = computed(() => filter.value === 'unread')
const selected = ref<Message>()
const marking = ref(new Set<string>())
const acknowledged = new Set<string>()
const markRequests = createLatestRequest()
const actionError = ref('')
const detailReadError = ref('')
// #ifdef H5
const backToList = ref<ElementTarget>()
// #endif


const { data, busy, error, load, reset } = usePageResource<Message[]>(async () => {
  const rows = auth.staff
    ? (await auth.authenticated(fetchStaffMessages)).map((row) => ({
      id: row.id, title: row.title, content: row.content || '', isRead: row.isRead,
      createdAt: row.createdAt, staff: row
    }))
    : (await messages()).map((row) => ({
      id: row.id, title: `运输动态 · ${statusAppearance(row.status, false).label}`,
      content: row.orderNo, isRead: row.isRead, createdAt: row.createdAt, order: row
    }))
  // A refresh started before a read acknowledgement can still return the older unread snapshot.
  return rows.map((row) => !row.isRead && acknowledged.has(messageKey(row)) ? { ...row, isRead: true } : row)
}, '消息加载失败，请重新加载。')
onScopeDispose(markRequests.invalidate)
watch(shipmentOwner, () => {
  markRequests.invalidate()
  acknowledged.clear()
  marking.value.clear()
  selected.value = undefined
  actionError.value = ''
  detailReadError.value = ''
  shipmentRefresh.invalidate()
  reset()
}, { flush: 'sync' })

function messageKey(item: Message) {
  return 'staff' in item ? `${item.staff.category}:${item.id}` : `${item.id}:${item.createdAt}`
}

function isTodo(item: Message) {
  return 'staff' in item && item.staff.category === 'todo'
}

function isUnread(item: Message) {
  return !isTodo(item) && !item.isRead
}

const visible = computed(() => unreadOnly.value ? (data.value || []).filter(isUnread) : (data.value || []))
const unread = computed(() => (data.value || []).filter(isUnread).length)
const messageOptions = computed(() => [
  { value: 'all', label: auth.staff ? '通知与待办' : '全部消息' },
  { value: 'unread', label: '仅未读（' + unread.value + '）' }
] as const)
const markingSelected = computed(() => selected.value && marking.value.has(messageKey(selected.value)))
const orderNotice = computed(() => selected.value && 'staff' in selected.value
  && selected.value.staff.routePath === WORKSPACES.open.path
  && !selected.value.staff.routeQuery?.id && !selected.value.staff.routeQuery?.orderId && auth.permits('open'))
const approvalNotice = computed(() => selected.value && 'staff' in selected.value && auth.permits('approval')
  && selected.value.staff.routePath === WORKSPACES.approval.path)
const staffLink = computed(() => !approvalNotice.value && selected.value && 'staff' in selected.value && selected.value.staff.routePath
  ? workspaceUrl(selected.value.staff.routePath, selected.value.staff.routeQuery) : '')

// #ifdef MP-WEIXIN
const viewingRelated = ref(false)
watch(staffLink, () => { viewingRelated.value = false })
function relatedFailed() {
  viewingRelated.value = false
  actionError.value = '暂时无法打开关联业务，请核对业务域名后重试。'
}
// #endif

// #ifndef H5
async function openRelated() {
  const target = staffLink.value
  if (!target || !auth.staff || !auth.guard()) return
  actionError.value = ''
  // #ifdef MP-WEIXIN
  viewingRelated.value = true
  // #endif
  // #ifdef APP && VUE3-VAPOR
  try {
    await openNativeWebsite(target)
  } catch {
    if (staffLink.value === target) actionError.value = '暂时无法打开关联业务，请检查设备浏览器后重试。'
  }
  // #endif
}
// #endif

function refresh() {
  if (!auth.guard()) return Promise.resolve()
  shipmentRefresh.markShown()
  return load()
}
const shipmentRefresh = useShipmentRefresh(refresh)
usePullDownRefresh(refresh, () => !selected.value && !busy.value && !marking.value.size)

function choose(item: Message) {
  if (marking.value.has(messageKey(item))) return
  actionError.value = ''
  detailReadError.value = ''
  if ('order' in item) openOrder(item.id)
  else selected.value = item
  void markRead(item)
}

async function markRead(item: Message) {
  const key = messageKey(item)
  if (!isUnread(item) || marking.value.has(key)) return
  const isCurrent = markRequests.snapshot()
  detailReadError.value = ''
  marking.value.add(key)
  try {
    if ('order' in item) await readMessage(item.id, item.createdAt)
    else await auth.authenticated((token) => readStaffMessage(token, item.staff))
    if (!isCurrent()) return
    acknowledged.add(key)
    data.value = data.value?.map((row) => messageKey(row) === key ? { ...row, isRead: true } : row) || null
    if (selected.value && messageKey(selected.value) === key) selected.value = { ...selected.value, isRead: true }
  } catch (cause) {
    if (!isCurrent()) return
    if ('order' in item) actionError.value = userMessage(cause, '暂时无法更新已读状态，消息内容仍可查看。')
    else if (selected.value && messageKey(selected.value) === key) {
      detailReadError.value = userMessage(cause, '消息内容仍可查看。')
    }
  } finally {
    if (isCurrent()) marking.value.delete(key)
  }
}

async function retrySelectedRead() {
  const item = selected.value
  if (!item) return
  await markRead(item)
  // #ifdef H5
  if (selected.value?.isRead && messageKey(selected.value) === messageKey(item)) {
    await nextTick()
    elementOf(backToList.value)?.focus({ preventScroll: true })
  }
  // #endif
}
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <web-view v-if="viewingRelated && staffLink" :src="staffLink" @error="relatedFailed" />
  <!-- #endif -->
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page', themeName]">
    <MobileTopBar capsule="always" title="消息" :eyebrow="demo ? '演示模式' : undefined" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <text v-if="actionError" class="shipper-error" role="alert">{{ actionError }}</text>
      <template v-if="selected">
        <view class="card shipper-card shipper-stack">
          <view class="shipper-heading message-detail-heading">
            <text class="section-title message-detail-title" role="heading" aria-level="2">{{ selected.title }}</text>
            <TmsAction ref="backToList" class="shipper-inline" @click="selected = undefined">返回列表</TmsAction>
          </view>
          <text class="message-time">{{ formatTime(selected.createdAt, true) }}</text>
          <text class="message-content">{{ selected.content || '暂无消息详情。' }}</text>
          <TmsAction v-if="approvalNotice" class="shipper-inline" @click="openBusiness('approval')">进入审批工作台</TmsAction>
          <text v-if="orderNotice" class="shipper-copy">需要开单时，请在移动 TMS 打开「发货开单」。</text>
          <!-- #ifdef H5 -->
          <a v-if="staffLink" :href="staffLink" target="_blank" rel="noopener noreferrer" class="message-link">查看关联业务</a>
          <!-- #endif -->
          <!-- #ifndef H5 -->
          <TmsAction v-if="staffLink" class="shipper-inline message-link" @click="openRelated">查看关联业务</TmsAction>
          <!-- #endif -->
        </view>
        <MobileLoadingStatus v-if="markingSelected" block label="正在标记已读…" />
        <MobileLoadError v-else-if="detailReadError" title="暂时无法更新已读状态"
          :message="detailReadError" retry-text="重试标记已读" @retry="retrySelectedRead" />
      </template>
      <template v-else>
        <MobileSegmented v-model="filter" class="message-filters" :options="messageOptions" label="消息筛选" single-row surface="hybrid" />
        <TmsPageSkeleton v-if="(busy && !data) || error" compact label="正在加载消息…" :error="error" @retry="refresh" />
        <view v-else-if="visible.length" class="mobile-group">
          <TmsAction
            v-for="item in visible" :key="messageKey(item)" class="mobile-row message-row"
            :disabled="marking.has(messageKey(item))" :aria-busy="marking.has(messageKey(item)) || undefined" @click="choose(item)"
          >
            <view class="mobile-row__icon"><MobileIcon name="message" size="18px" /></view>
            <view class="mobile-row__body">
              <text class="mobile-row__label">{{ item.title }}</text>
              <text v-if="item.content" class="mobile-row__detail message-row__content">{{ item.content }}</text>
            </view>
            <view class="message-row__meta">
              <text class="message-time">{{ formatTime(item.createdAt) }}</text>
              <text v-if="isTodo(item)" class="message-state message-state--todo">待处理</text>
              <text v-else-if="isUnread(item)" class="message-state">未读</text>
              <MobileIcon v-else class="mobile-row__chevron" name="chevron" size="14px" />
            </view>
          </TmsAction>
        </view>
        <MobileEmptyState
          v-else class="shipper-card" icon="message" :title="unreadOnly ? '暂无未读消息' : '暂无消息'"
          :description="!unreadOnly && !auth.staff ? '订单有新进展时，可在这里查看。' : undefined"
          :action-label="unreadOnly && data?.length ? '查看全部消息' : undefined" @action="filter = 'all'"
        />
      </template>
    </view>
    <TmsBottomNav active="message" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.message-detail-title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.message-detail-heading .shipper-inline { flex: none; }
.message-row { min-height: 68px; }
.message-row__content { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.message-row__meta { flex-shrink: 1; min-width: 0; display: grid; justify-items: end; gap: var(--mobile-space-1); }
/* #ifndef APP */
.message-row__meta { max-width: 42%; }
/* #endif */
.message-time { color: var(--mobile-workspace-muted); font-size: var(--mobile-type-caption); font-variant-numeric: tabular-nums; }
.message-state {
  color: var(--tms-primary-strong); background: var(--tms-primary-soft); padding: 2px 7px;
  border-radius: 999px; font-size: var(--mobile-type-caption); font-weight: var(--mobile-font-semibold); white-space: nowrap;
}
.message-state--todo { color: var(--mobile-workspace-ink); background: var(--tms-orange-soft); }
.message-content { font-size: var(--mobile-type-body); line-height: 1.45; color: var(--tms-text); white-space: pre-wrap; overflow-wrap: anywhere; }
.message-link { min-height: var(--mobile-touch-min); color: var(--tms-primary); font-weight: var(--mobile-font-semibold); display: flex; align-items: center; }

/* #ifdef H5 */
/* Keep both halves the same width with or without the sliding selection. */
.message-filters.mobile-segmented { gap: 0; }
/* #endif */

/* #ifdef APP && VUE3-VAPOR */
.message-filters { margin-bottom: 12px; }
.message-row__meta { align-items: flex-end; margin-left: 8px; }
.message-content { margin-top: 8px; }
.message-state { margin-top: 4px; }
/* #endif */
</style>
