<script setup lang="ts">
import { isRecordId } from '@mobile-core/record-id'
import { computed, ref, shallowRef, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
// #ifndef H5
import { onReachBottom } from '@dcloudio/uni-app'
// #endif
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { useOffsetList } from '@mobile-core/offset-list'
import { localIsoCalendarDate, isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { readPageQueryText, watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { workspaceBackAction } from '@mobile-core/application-navigation'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileStatusTag from '@mobile-core/components/MobileStatusTag.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileMetricGrid from '@mobile-core/components/MobileMetricGrid.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { useInboxStore } from '@/stores/inbox'
import { isBusinessKey, workspace, type BusinessKey } from '@/utils/workspace'
import { ApiError, userMessage } from '@/api/supabase'
import { STAFF_PAGE_SIZE } from '@/api/staff/staff'
import { fetchBusiness, isReport, type OrderFilters, type Queue } from '@/api/business'
import { entry, reportFacts, type Entry, type Fact } from '@/utils/order/business'
import { canCreateExpense } from '@/api/finance/expense'
import { financeActions, financeUrl } from '@/utils/finance/finance'
import ShipperRootHeader from '@/components/business/layout/ShipperRootHeader/index.vue'
import TmsBottomNav from '@/components/business/layout/TmsBottomNav/index.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import BusinessDetail from './modules/BusinessDetail.vue'
import OrderQueryFilters from './modules/OrderQueryFilters.vue'

const auth = useAuthStore()
const inbox = useInboxStore()
const { theme, themeName } = usePageTheme()
const key = ref<BusinessKey>()
const report = computed(() => !!key.value && isReport(key.value))
const title = computed(() => key.value ? workspace(key.value).title : '业务查询')
const approvalRoot = ref(false)
const sceneMotion = useSceneMotion(() => approvalRoot.value ? 'approval' : '')
const selected = shallowRef<Entry>()
const linkedId = ref('')
const orderFilters = ref<OrderFilters>()
let routeSignature = ''
const queue = ref<Queue>('pending')
const queues = [
  { label: '待我审批', value: 'pending' }, { label: '我已处理', value: 'handled' }, { label: '我发起的', value: 'initiated' }
] as const
const draft = ref('')
const keyword = ref('')
const searching = computed(() => draft.value.trim() !== keyword.value)
const placeholder = computed(() => {
  switch (key.value) {
    case 'approval': return '搜索审批标题'
    case 'contract': return '搜索合同名称或编号'
    case 'delivery': return '搜索运输单号或货物'
    case 'driverQuery': case 'driverCertification': case 'blacklist': return '搜索司机姓名'
    case 'serviceCase': return '服务单号、标题或运单号'
    case 'exceptions': return '搜索异常关联的运输单号'
    case 'companyCertification': return '搜索所属企业'
    case 'pickupAppointment': case 'deliveryAppointment': case 'waybillList': case 'orderQuery': return '搜索运输单号或货物'
    case 'travel': case 'loan': case 'repayment': return '搜索单号'
    default: return report.value ? '搜索报表关键词' : '搜索单号或关键词'
  }
})
const end = ref(localIsoCalendarDate(Date.now()))
const start = ref(end.value.slice(0, 8) + '01')
const dateError = computed(() => {
  if (!report.value) return ''
  if (!isIsoCalendarDate(start.value) || !isIsoCalendarDate(end.value) || start.value > end.value)
    return '请填写完整日期，结束日期不能早于开始日期。'
  return Date.parse(end.value) - Date.parse(start.value) > 366 * 86400000 ? '报表起止日期间隔不能超过 366 天。' : ''
})
const { records, overview, total, busy, moreBusy, error, moreError, hasMore, autoKey, reload, resume, reset, append } =
  useOffsetList<Entry, { facts: Fact[]; time: string; denied: boolean }>(async (offset, current) => {
    const target = key.value
    const uid = auth.session?.user.id
    if (!uid || !target || !auth.staff) throw new ApiError(403, '')
    const query = {
      key: target, queue: queue.value, start: start.value, end: end.value,
      keyword: keyword.value, recordId: linkedId.value || undefined, orderFilters: orderFilters.value
    }
    if (!offset) await auth.loadStaffAccess(true)
    if (!current()) return
    if (!auth.permits(target)) {
      selected.value = undefined
      return { records: [], total: 0, overview: { facts: [], time: '', denied: true } }
    }
    const page = await auth.authenticated(token => fetchBusiness(token, uid, query, offset))
    if (!current()) return
    const entries = page.records.map((row, i) => entry(query, row, offset + i))
    if (!offset && linkedId.value) selected.value = entries.find(item => item.instanceId === linkedId.value)
    return {
      records: entries, total: page.total,
      overview: { facts: isReport(target) ? reportFacts(target, page.summary || {}, true) : [],
        denied: false, time: new Date().toTimeString().slice(0, 8) }
    }
  }, STAFF_PAGE_SIZE, cause => userMessage(cause, '读取失败，请检查网络或业务权限后重试。'))

const firstLoad = computed(() => !overview.value && !records.value.length && (busy.value || !!error.value))
// The native summary has two columns. Reserve a full row for long numbers and wide text.
const summaryItems = computed(() => (overview.value?.facts || []).map(item =>
  item.value.replace(/[^\x20-\x7e]/g, '00').length > 10 ? { ...item, emphasis: true } : item))

function refresh(preserve = false) {
  if (auth.guard() && !dateError.value && !searching.value) return reload(preserve)
}
function restart() {
  reset()
  void refresh()
}
function search(value: string) {
  linkedId.value = ''
  keyword.value = value.trim()
  restart()
}
function filterOrders(filters?: OrderFilters) {
  orderFilters.value = filters
  search(draft.value)
}
watch(() => draft.value.trim(), () => reset(), { flush: 'sync' })
let initializing = false
watch([start, end], () => { if (!initializing) restart() }, { flush: 'sync' })
function selectQueue(value: Queue) {
  if (value === queue.value) return
  queue.value = value
  linkedId.value = ''
  restart()
}
watch(() => auth.session?.user.id, () => { selected.value = undefined; reset() }, { flush: 'sync' })
function readKey(query?: Record<string, unknown>, fromLocation = false) {
  const value = query?.demo ? undefined : query?.key
  const nextKey = isBusinessKey(value) && value !== 'driverSettlement' ? value : undefined
  const rawId = query?.id
  const nextId = (nextKey === 'approval' || nextKey === 'contract' || nextKey === 'orderQuery' || nextKey === 'delivery') && typeof rawId === 'string' &&
    isRecordId(rawId) ? rawId : ''
  const tab = nextKey === 'approval' && (query?.tab === 'initiated' || query?.tab === 'handled') ? query.tab : 'pending'
  approvalRoot.value = nextKey === 'approval' && query?.root === '1' && auth.staff
  const filtered = !!nextKey && isReport(nextKey)
  const from = filtered && isIsoCalendarDate(query?.start) ? query.start : ''
  const to = filtered && isIsoCalendarDate(query?.end) ? query.end : ''
  const searchText = filtered || nextKey === 'exceptions' ? readPageQueryText(query?.keyword, fromLocation) : ''
  const signature = JSON.stringify([nextKey, nextId, tab, approvalRoot.value, from, to, searchText])
  if (signature === routeSignature) return false
  routeSignature = signature
  orderFilters.value = undefined
  selected.value = undefined
  draft.value = keyword.value = searchText
  if (nextKey !== key.value || filtered) {
    initializing = true
    const now = new Date()
    end.value = to || localIsoCalendarDate(now.getTime())
    start.value = from || localIsoCalendarDate(new Date(now.getFullYear(), now.getMonth() - (nextKey === 'monthly' ? 1 : 0), 1).getTime())
    initializing = false
  }
  key.value = nextKey
  linkedId.value = nextId
  queue.value = tab
  return true
}
onLoad(readKey)
const businessPath = '/pages/business/index'
const returnToSource = getCurrentPages().length <= 1 ? workspaceBackAction() : undefined
watchMobilePageQuery(businessPath, query => {
  if (readKey(query, true)) restart()
})
let timer: ReturnType<typeof setInterval> | undefined
function stop() { clearInterval(timer); timer = undefined }
function refreshIfIdle() {
  if (selected.value || searching.value || moreBusy.value || records.value.length > STAFF_PAGE_SIZE || error.value || moreError.value) return
  if (report.value || key.value === 'delivery' || key.value === 'driverQuery' || key.value === 'approval') void refresh(true)
}
onShow(() => {
  stop()
  const previousRoute = routeSignature
  // #ifdef H5
  // A cached page can resume with new hash parameters without another onLoad.
  const [path, search] = window.location.hash.slice(1).split('?')
  if (path === businessPath) {
    const params = new URLSearchParams(search)
    const field = (name: string) => params.getAll(name).length === 1 ? params.get(name) : undefined
    readKey({ key: field('key'), id: field('id'), root: field('root'), tab: field('tab'),
      start: field('start'), end: field('end'), keyword: field('keyword'), demo: params.has('demo') }, true)
  }
  // #endif
  if (!selected.value) {
    if (key.value && auth.permits(key.value) && previousRoute === routeSignature && overview.value) {
      if (auth.guard() && !dateError.value && !searching.value) void resume()
    } else restart()
  }
  timer = setInterval(refreshIfIdle, 30000)
})
onHide(() => {
  stop()
  if (busy.value && !overview.value) reset()
})
onUnload(stop)
usePullDownRefresh(() => refresh(true), () => !busy.value && !selected.value && !searching.value)
// #ifndef H5
onReachBottom(() => { if (!selected.value && !dateError.value && !searching.value) void append(true) })
// #endif
const createLabel = computed(() => {
  const k = key.value
  if (!k || !auth.permits(k) || overview.value?.denied) return ''
  const action = k === 'companyCertification' ? 'Submit' : 'Add'
  if (!auth.staffButtons.includes(workspace(k).menu + ':' + action)) return ''
  return k === 'companyCertification' ? '提交认证申请' : k === 'serviceCase' ? '新增投诉咨询' : k === 'blacklist' ? '列入黑名单' : ''
})
function createTransport() {
  if (!createLabel.value || selected.value) return
  selected.value = { id: '', title: createLabel.value, instanceId: '', status: '', badge: '', facts: [], raw: {} }
}
const shortcuts = computed(() => {
  const k = key.value
  if (!k || !auth.staff || !auth.permits(k) || overview.value?.denied) return []
  const links: { label: string; url: string; icon?: 'receipt' }[] = financeActions(k, auth.staffButtons)
    .map(task => ({ label: task.label, url: financeUrl(k, task.action) }))
  if (k === 'refund' && !auth.permits('receipt')) return []
  if (canCreateExpense(k, auth.staffButtons)) links.push({ label: '新建' + title.value, url: '/pages/business/Expense?key=' + k })
  if (['customerSettlement', 'carrierSettlement', 'invoice', 'expenses'].includes(k) && auth.staffButtons.includes(workspace(k).menu + ':Add')) {
    const labels = { invoice: '登记发票', expenses: '新增运单费用', customerSettlement: '新建客户对账单', carrierSettlement: '新建承运商对账单' }
    links.push({ label: labels[k as keyof typeof labels], url: '/pages/settlement/index?key=' + k })
  }
  if (k === 'expenses' && (auth.staffButtons.includes('FinanceWaybillCost:Convert') || auth.permits('reimbursement'))) {
    links.push({ label: '费用报销', url: '/pages/settlement/Reimburse', icon: 'receipt' })
  }
  return links
})
function navigate(url: string) {
  if (url) uni.navigateTo({ url })
}
function clearLink() {
  linkedId.value = ''
  restart()
}
function closeDetail() {
  selected.value = undefined
  if (linkedId.value) clearLink()
}
function afterAction() {
  if (key.value === 'approval') void inbox.refresh(true)
  selected.value = undefined
  clearLink()
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName, key === 'orderQuery' ? 'mobile-operation-form' : '']">
    <ShipperRootHeader v-if="approvalRoot" tab="approval" title="审批中心" />
    <MobileTopBar v-else capsule="always" :title="title" show-back :back-action="returnToSource" back-fallback="/pages/home/index" />
    <view class="shipper-content mobile-list-stack" :class="{ 'shipper-content--tabbed': approvalRoot }" :style="approvalRoot ? sceneMotion : undefined" role="main">
      <view v-if="key === 'approval'" class="mobile-group-section">
        <MobileSegmented :model-value="queue" :options="queues" single-row label="审批范围"
          surface="hybrid" @update:model-value="selectQueue" />
      </view>
      <view v-if="report" class="mobile-form-pair">
        <view class="mobile-form-pair__date">
          <MobileDateField v-model="start" field="period-start" label="开始日期" :clearable="false" no-bottom-space />
        </view>
        <view class="mobile-form-pair__date">
          <MobileDateField v-model="end" field="period-end" label="结束日期" :clearable="false" no-bottom-space />
        </view>
      </view>
      <text v-if="dateError" class="shipper-error" role="alert">{{ dateError }}</text>
      <view v-if="createLabel" class="mobile-group-section">
        <MobileAction block tone="primary" leading-icon="add" :label="createLabel" @click="createTransport" />
      </view>
      <view v-if="shortcuts.length" class="mobile-group-section">
        <MobileActionPair :single="shortcuts.length === 1">
          <template #leading>
            <MobileAction block tone="primary" :leading-icon="shortcuts[0].icon || 'add'"
              icon-size="18px" :label="shortcuts[0].label" :aria-label="shortcuts[0].label" @click="navigate(shortcuts[0].url)" />
          </template>
          <template #trailing>
            <MobileAction v-if="shortcuts[1]" block variant="link" :aria-label="shortcuts[1].label"
              @click="navigate(shortcuts[1].url)">{{ shortcuts[1].label }}</MobileAction>
          </template>
        </MobileActionPair>
      </view>
      <view class="mobile-group-section">
        <MobileSearch v-model="draft" name="business-search" :label="placeholder" :placeholder="placeholder" live liquid @search="search" />
      </view>
      <view v-if="key === 'orderQuery' && auth.permits(key)" class="mobile-group-section">
        <OrderQueryFilters :filters="orderFilters" @apply="filterOrders" />
      </view>
      <MobileEmptyState v-if="!dateError && overview?.denied" icon="lock" title="账号暂无此项权限" description="请联系管理员开通业务权限。" />
      <MobilePageSkeleton v-else-if="!dateError && (searching || firstLoad)" :error="error" @retry="restart" />
      <template v-else-if="!dateError">
        <MobileLoadError v-if="error" inline title="刷新未完成" :message="error" @retry="refresh(true)" />
        <MobileSectionHeading :title="report ? '区间汇总' : '查询结果'" :description="overview ? '更新于 ' + overview.time : ''"
          :action-label="busy ? '刷新中…' : '刷新'" @action="refresh(true)" />
        <view v-if="summaryItems.length" class="mobile-group mobile-group-section business-summary">
          <MobileMetricGrid :items="summaryItems" summary />
        </view>
        <view v-if="records.length" class="mobile-group">
          <MobileAction v-for="(row, index) in records" :key="row.id" class="mobile-row" @click="selected = row">
            <!-- #ifdef APP && VUE3-VAPOR -->
            <view v-if="index" class="mobile-row__divider" aria-hidden="true" />
            <!-- #endif -->
            <view class="mobile-row__body">
              <text class="mobile-row__label business-title" translate="no">{{ row.title }}</text>
              <template v-for="item in row.facts.slice(0, 2)" :key="item.label">
                <view v-if="item.value.startsWith('¥') || item.value.startsWith('-¥')" class="business-amount">
                  <text class="mobile-row__detail">{{ item.label }}　</text>
                  <text class="mobile-row__detail business-sum">{{ item.value }}</text>
                </view>
                <text v-else class="mobile-row__detail business-title">{{ item.label }}　{{ item.value }}</text>
              </template>
            </view>
            <MobileStatusTag v-if="row.badge" tone="gray" hide-dot :label="row.badge" />
            <MobileIcon name="chevron" size="14px" class="mobile-row__chevron" />
          </MobileAction>
        </view>
        <MobileEmptyState v-else-if="linkedId" class="shipper-card" icon="document" title="当前记录已变更或不可查看" show-actions>
          <MobileAction variant="link" @click="clearLink">查看列表</MobileAction>
        </MobileEmptyState>
        <MobileEmptyState v-else class="shipper-card" icon="document" :title="keyword || orderFilters ? '没有匹配的记录' : '暂无记录'"
          :description="orderFilters ? '请调整筛选条件或清空筛选。' : keyword ? '试试其他关键词或清除搜索。' : undefined" />
        <MobileListFooter v-if="records.length" :loading="moreBusy" :error="moreError" :count="records.length" :total="total"
          reserve-space :can-load-more="hasMore && !busy && !error" :finished="!hasMore && !error"
          auto-load :auto-load-key="autoKey" @more="append" />
      </template>
    </view>
    <TmsBottomNav v-if="approvalRoot" active="approval" />
    <BusinessDetail v-if="key && selected" :entry="selected" :business="key" @close="closeDetail" @processed="afterAction" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/form';
.mobile-form-pair { @include form.field-grid($min-width: 155px); }
/* #ifdef APP && VUE3-VAPOR */
.business-summary { --mobile-metric-stroke: 0px; --mobile-metric-grid-background: transparent; }
/* #endif */
.business-title { overflow-wrap: anywhere; }
.business-amount { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; }
.business-sum { color:var(--mobile-workspace-accent); font-weight:600; font-variant-numeric:tabular-nums; }
</style>
