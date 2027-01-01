<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { useDisplaySettings } from '@mobile-core/display-settings'
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { onReachBottom, onShow, onHide } from '@dcloudio/uni-app'
import { storeToRefs } from 'pinia'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { userMessage } from '@/api/supabase'
import { useShipmentRefresh, useShipper } from '@/composables/useShipper'
import { useInboxStore, isTodo, isUnread, messageKey, messagePreview, type InboxMessage } from '@/stores/inbox'
import { usePageTheme } from '@/composables/usePageTheme'
import { formatTime, openOrder } from '@/utils/orders'
import { certificateTarget, relatedWorkspace } from '@/api/messages/message-links'
import CertificateReminder from './modules/CertificateReminder.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import TmsBottomNav from '@/components/business/layout/TmsBottomNav/index.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileGlassBadge from '@mobile-core/components/MobileGlassBadge.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import ShipperRootHeader from '@/components/business/layout/ShipperRootHeader/index.vue'
import { useDetailSheetHeight } from '@/composables/useDetailSheetHeight'
import { createLatestRequest } from '@mobile-core/latest-request'
// #ifdef H5
import { elementOf, type ElementTarget } from '@mobile-core/form-focus'
// #endif

const { theme, themeName } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'message')
const { auth } = useShipper()
const inbox = useInboxStore()
const { data, unread, unreadOnly, busy, loadingMore, cursor, error, moreError } = storeToRefs(inbox)
const filter = computed<'all' | 'unread'>({
  get: () => unreadOnly.value ? 'unread' : 'all',
  set: value => inbox.filter(value === 'unread')
})
const selected = ref<InboxMessage>()
const detailOpen = ref(false)
const confirmAll = ref(false)
const markingAll = ref(false)
let destination = ''
let reminderToResume: InboxMessage | undefined
const marking = ref(new Set<string>())
const markRequests = createLatestRequest()
const actionError = ref('')
const detailReadError = ref('')
// #ifdef H5
const content = ref<ElementTarget>()
let openedIndex = 0
// #endif


onScopeDispose(markRequests.invalidate)
watch(data, rows => {
  if (!rows) {
    destination = ''
    reminderToResume = undefined
    detailOpen.value = confirmAll.value = false
    selected.value = undefined
  }
}, { flush: 'sync' })
watch(() => inbox.owner, () => {
  markRequests.invalidate()
  marking.value.clear()
  markingAll.value = confirmAll.value = detailOpen.value = false
  destination = ''
  reminderToResume = undefined
  selected.value = undefined
  actionError.value = ''
  detailReadError.value = ''
  shipmentRefresh.invalidate()
}, { flush: 'sync' })

const categories = [
  { value: 'all', label: '全部' }, { value: 'notice', label: '通知' },
  { value: 'message', label: '消息' }, { value: 'todo', label: '待办' }
] as const
const category = ref<typeof categories[number]['value']>('all')
const visible = computed(() => (data.value || []).filter(row =>
  !auth.staff || category.value === 'all' || ('staff' in row && row.staff.category === category.value)))
const emptyTitle = computed(() => {
  if (unreadOnly.value) return '暂无未读消息'
  if (!auth.staff || category.value === 'all') return '暂无消息'
  return '暂无' + categories.find(item => item.value === category.value)?.label
})
watch(category, value => { if (value === 'todo') inbox.filter(false) })
let timer: ReturnType<typeof setInterval> | undefined
const pageShown = ref(false)
function pause() { pageShown.value = false; clearInterval(timer); timer = undefined }
onShow(() => {
  pause()
  pageShown.value = true
  if (!auth.staff) return
  void auth.loadStaffAccess().catch(() => { actionError.value = '关联业务权限加载失败，请重新进入。' })
  void inbox.refresh()
  timer = setInterval(() => { if (!detailOpen.value) void inbox.refresh() }, 60_000)
})
onHide(pause)
onScopeDispose(pause)
const messageOptions = computed(() => [
  { value: 'all', label: auth.staff ? '全部状态' : '运输动态' },
  { value: 'unread', label: '仅未读（' + unread.value + '）' }
] as const)
const markingSelected = computed(() => selected.value && marking.value.has(messageKey(selected.value)))
const related = computed(() => {
  if (!selected.value || !('staff' in selected.value) || !auth.staff) return
  return relatedWorkspace(selected.value.staff, auth.permits)
})
const certificate = computed(() => selected.value && 'staff' in selected.value && auth.staff && auth.staffButtons.includes('CertificateCenter:View')
  ? certificateTarget(selected.value.staff) : undefined)
const display = useDisplaySettings()
const detailScale = computed(() => Math.max(1, (display?.settings.scale || 100) / 100))
function detailLines(text: string, size: number) {
  const width = (uni.getWindowInfo().windowWidth || 350) - 48
  const columns = Math.max(1, Math.floor(width / (size * detailScale.value)))
  return text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(Array.from(line).length / columns)), 0)
}
const titleLines = computed(() => detailLines(selected.value?.title || '', 18))
const bodyLines = computed(() => detailLines(selected.value?.content || '', 15))
const expandedDetail = computed(() => {
  const text = selected.value?.content || ''
  return Boolean(certificate.value || related.value || text.length > 100 || text.split('\n').length > 4
    || titleLines.value + bodyLines.value > 6)
})
const { detailContent, fitHeight: shortDetailHeight } = useDetailSheetHeight(detailOpen, () => {
  if (expandedDetail.value || !selected.value) return undefined
  const status = detailReadError.value ? 150 : markingSelected.value ? 44 : 0
  const content = 28 * titleLines.value + 24 * bodyLines.value + status
  return 158 + Math.ceil(content * detailScale.value)
})
function openRelated() {
  if (!related.value || !auth.guard()) return
  destination = related.value.url
  detailOpen.value = false
}

function renewCertificate() {
  const target = certificate.value
  if (!target || !selected.value || !auth.staffButtons.includes('CertificateCenter:Add') || !auth.guard()) return
  reminderToResume = selected.value
  destination = '/pages/message/RenewCertificate?id=' + target.id + '&subjectType=' + target.subjectType + '&subjectId=' + target.subjectId
  detailOpen.value = false
}

function resumeReminder() {
  const reminder = reminderToResume
  if (!reminder || destination) return
  reminderToResume = undefined
  if (!auth.staff || !auth.staffButtons.includes('CertificateCenter:View') || !data.value) return
  // Marking a reminder read removes it from the unread list while the renewal page is open.
  const key = messageKey(reminder)
  const current = data.value.find(row => messageKey(row) === key)
  if (!current && !unreadOnly.value) return
  selected.value = current ?? reminder
  detailOpen.value = true
}
onShow(resumeReminder)

function refresh() {
  if (!auth.guard()) return Promise.resolve()
  shipmentRefresh.markShown()
  return inbox.refresh(true)
}
const shipmentRefresh = useShipmentRefresh(refresh)
usePullDownRefresh(refresh, () => !selected.value && !busy.value && !marking.value.size)
const canAppend = computed(() => !!cursor.value && pageShown.value && !busy.value && !loadingMore.value &&
  !error.value && !moreError.value && !selected.value && !confirmAll.value)
onReachBottom(() => { if (canAppend.value) void inbox.append() })
// #ifdef APP
// Categories share one server cursor. A short filtered page cannot fire onReachBottom.
watch(() => {
  const after = cursor.value
  if (!canAppend.value || !after || !auth.staff || category.value === 'all') return
  if (visible.value.length * 68 >= (uni.getWindowInfo().windowHeight || 800)) return
  return [category.value, after.createdAt, after.id].join(':')
}, key => { if (key) void inbox.append() }, { flush: 'post' })
// #endif

function choose(item: InboxMessage) {
  if (marking.value.has(messageKey(item))) return
  actionError.value = ''
  detailReadError.value = ''
  if ('order' in item) openOrder(item.id)
  else {
    selected.value = item
    detailOpen.value = true
    // #ifdef H5
    openedIndex = visible.value.findIndex(row => messageKey(row) === messageKey(item))
    // #endif
  }
  void markRead(item)
}

function showList() {
  if (detailOpen.value) return
  // #ifdef H5
  const previous = selected.value
  // #endif
  selected.value = undefined
  if (destination) {
    const url = destination
    destination = ''
    uni.navigateTo({ url, fail: () => {
      actionError.value = '暂时无法打开关联业务，请重试。'
      resumeReminder()
    } })
    return
  }
  // #ifdef H5
  void nextTick(() => {
    const root = elementOf(content.value)
    if (!root || selected.value || !previous) return
    // A message marked read may already have left the unread filter.
    const rows = root.querySelectorAll<HTMLElement>('.message-row')
    const index = visible.value.findIndex(item => messageKey(item) === messageKey(previous))
    const target = rows[index < 0 ? Math.min(openedIndex, rows.length - 1) : index]
    if (target && !target.matches(':disabled,[aria-disabled="true"]')) target.focus()
    else root.querySelector<HTMLElement>('.message-filters [aria-pressed="true"]')?.focus()
  })
  // #endif
}

async function markRead(item: InboxMessage) {
  const key = messageKey(item)
  if (!isUnread(item) || marking.value.has(key)) return
  const isCurrent = markRequests.snapshot()
  detailReadError.value = ''
  marking.value.add(key)
  try {
    await inbox.acknowledge(item)
    if (!isCurrent()) return
    if (reminderToResume && messageKey(reminderToResume) === key) reminderToResume = { ...reminderToResume, isRead: true }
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
  if (detailOpen.value && selected.value?.isRead && messageKey(selected.value) === messageKey(item)) {
    await nextTick()
    const panel = elementOf(detailContent.value)?.closest('[role="dialog"]')
    panel?.querySelector<HTMLElement>('[aria-label="返回消息列表"]')?.focus({ preventScroll: true })
  }
  // #endif
}

async function markAllRead() {
  if (!auth.staff || markingAll.value) return
  const isCurrent = markRequests.snapshot()
  markingAll.value = true
  actionError.value = ''
  try {
    await inbox.acknowledgeAll()
    if (isCurrent()) confirmAll.value = false
  } catch (cause) {
    if (isCurrent()) {
      confirmAll.value = false
      actionError.value = userMessage(cause, '暂时无法全部标记为已读，请重试。')
    }
  } finally {
    if (isCurrent()) markingAll.value = false
  }
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page', themeName]">
    <MobileTopBar v-if="auth.staff" capsule="always" title="通知中心" show-back back-fallback="/pages/home/index" />
    <ShipperRootHeader v-else tab="message" title="消息" />
    <view ref="content" :style="sceneMotion" class="shipper-content" :class="{ 'shipper-content--tabbed': !auth.staff }" role="main">
      <text v-if="actionError" class="shipper-error" role="alert">{{ actionError }}</text>
      <MobileSegmented v-if="auth.staff" v-model="category" class="message-filters" :options="categories" label="通知分类" single-row surface="hybrid" />
      <MobileSegmented v-if="!auth.staff || category !== 'todo'" v-model="filter" class="message-filters" :options="messageOptions" label="消息筛选" single-row surface="hybrid" />
      <view v-if="auth.staff && category !== 'todo' && unread > 0" class="message-tools">
        <MobileAction variant="link" class="shipper-inline" :disabled="markingAll || !!marking.size"
          @click="confirmAll = true">全部标为已读</MobileAction>
      </view>
      <MobileLoadError v-if="error && data" inline title="消息刷新失败" :message="error" @retry="refresh" />
      <MobilePageSkeleton v-if="!data && (busy || error)" compact label="正在加载消息…" :error="error" @retry="refresh" />
      <view v-else-if="visible.length" class="mobile-group">
        <MobileAction
          v-for="(item, index) in visible" :key="messageKey(item)" class="mobile-row message-row"
          :disabled="marking.has(messageKey(item))" :aria-busy="marking.has(messageKey(item)) || undefined" @click="choose(item)"
        >
          <!-- #ifdef APP && VUE3-VAPOR -->
          <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
          <!-- #endif -->
          <view class="mobile-row__icon" aria-hidden="true"><MobileIcon :name="isTodo(item) ? 'check' : 'message'" size="18px" tone="accent" /></view>
          <view class="mobile-row__body">
            <text class="mobile-row__label">{{ item.title }}</text>
            <text v-if="messagePreview(item)" class="mobile-row__detail message-row__content">{{ messagePreview(item) }}</text>
          </view>
          <view class="message-row__meta">
            <text class="message-time">{{ formatTime(item.createdAt) }}</text>
            <MobileGlassBadge v-if="isTodo(item)" class="message-state" label="待处理" compact warm />
            <MobileGlassBadge v-else-if="isUnread(item)" class="message-state" label="未读" compact />
            <MobileIcon v-else class="mobile-row__chevron" name="chevron" size="14px" tone="muted" />
          </view>
        </MobileAction>
      </view>
      <MobileEmptyState
        v-else-if="!cursor" class="shipper-card" icon="message" :title="emptyTitle"
        :description="!unreadOnly && !auth.staff ? '订单有新进展时，可在这里查看。' : undefined"
        :action-label="unreadOnly && data ? '查看全部消息' : undefined" @action="filter = 'all'"
      />
      <MobileListFooter v-if="data && (cursor || loadingMore || moreError || visible.length >= 30)" auto-load
        :auto-load-key="category + ':' + cursor?.createdAt + ':' + cursor?.id + ':' + visible.length"
        :count="visible.length" :loading="loadingMore" :error="moreError" :can-load-more="canAppend"
        reserve-space :finished="!cursor" more-text="加载更早消息" @more="inbox.append" />
    </view>
    <TmsBottomNav v-if="!auth.staff" active="message" />
    <MobileBottomSheet v-model="detailOpen" title="消息详情" close-label="返回消息列表" material="glass"
      :initial-snap="expandedDetail ? 0.9 : undefined" :fit-height="shortDetailHeight"
      :hide-footer="!related" glass-controls @after-leave="showList">
      <view v-if="selected" ref="detailContent" class="shipper-stack message-detail">
        <text class="section-title message-detail-title" role="heading" aria-level="2">{{ selected.title }}</text>
        <text class="message-time message-detail-time">{{ formatTime(selected.createdAt, true) }}</text>
        <text class="message-content" user-select>{{ selected.content || '暂无消息详情。' }}</text>
        <CertificateReminder v-if="certificate" :target="certificate" @renew="renewCertificate" />
        <MobileLoadingStatus v-if="markingSelected" block label="正在标记已读…" />
        <MobileLoadError v-else-if="detailReadError" title="暂时无法更新已读状态"
          :message="detailReadError" retry-text="重试标记已读" @retry="retrySelectedRead" />
      </view>
      <template #footer>
        <MobileAction v-if="related" class="tms-primary-action" tone="primary" block @click="openRelated">进入{{ related.title }}</MobileAction>
      </template>
    </MobileBottomSheet>
    <MobileConfirmDialog v-model="confirmAll" title="全部标为已读？" message="将当前账号的所有通知和消息标为已读，待办仍可继续处理。"
      confirm-text="全部标为已读" :destructive="false" :busy="markingAll" keep-open-on-confirm @confirm="markAllRead" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.message-detail-title { min-width: 0; overflow-wrap: anywhere; }
.message-detail { padding: var(--mobile-space-3) var(--mobile-workspace-card-padding); }
.message-tools { display:flex; flex-direction:row; justify-content:flex-end; }
/* #ifndef APP && VUE3-VAPOR */
.message-row { min-height: 68px; }
/* #endif */
.message-row__content { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.message-row__meta { flex-shrink: 1; min-width: 0; display: grid; justify-items: end; gap: var(--mobile-space-1); }
/* #ifndef APP */
.message-row__meta { max-width: 42%; }
/* #endif */
.message-time { color: var(--mobile-workspace-muted); font-size: var(--mobile-type-caption); line-height: 1.4; font-variant-numeric: tabular-nums; }
.message-content { font-size: var(--mobile-type-body); line-height: 1.45; color: var(--tms-text); white-space: pre-wrap; overflow-wrap: anywhere; }

/* #ifdef H5 */
.message-row__meta {
  --mobile-badge-fill: var(--tms-primary-soft);
  --mobile-badge-ink: var(--tms-primary-strong);
  --mobile-badge-warm-fill: var(--tms-orange-soft);
}
/* #endif */

/* #ifdef APP && VUE3-VAPOR */
.message-filters { margin-bottom: 12px; }
.message-row { min-height: native-layout.inset-minimum(68px, 20px); }
.message-row__meta { align-items: flex-end; margin-left: 8px; overflow: visible; }
.message-detail-title { font-size: var(--mobile-type-name, 18px); font-weight: 600; line-height: 1.4; }
.message-detail-time { margin-top: 6px; }
.message-content { margin-top: 12px; line-height: 1.6; }
.message-state { margin-top: 4px; }
/* #endif */
</style>
