<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { onLoad, onShow, onHide, onUnload } from '@dcloudio/uni-app'
// #ifndef H5
import { onReachBottom } from '@dcloudio/uni-app'
// #endif
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { useOffsetList } from '@mobile-core/offset-list'
import { localIsoCalendarDate, isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileStatusTag from '@mobile-core/components/MobileStatusTag.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { isBusinessKey, workspace, workspaceUrl, openWorkspace, type BusinessKey } from '@/utils/workspace'
import { ApiError, userMessage } from '@/api/supabase'
import { STAFF_PAGE_SIZE } from '@/api/staff'
import { fetchBusiness, isReport, type Queue } from '@/api/business'
import { entry, reportFacts, type Entry, type Fact } from '@/domain/business'
import { canCreateExpense } from '@/api/expense'
import { financeActions, financeUrl } from '@/domain/finance'
import BusinessDetail from './BusinessDetail.vue'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const key = ref<BusinessKey>()
const report = computed(() => !!key.value && isReport(key.value))
const title = computed(() => key.value ? workspace(key.value).title : '业务查询')
const selected = shallowRef<Entry>()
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
    case 'delivery': return '搜索运输单号或货物'
    case 'driverQuery': return '搜索司机姓名'
    case 'travel': case 'loan': case 'repayment': return '搜索单号'
    default: return report.value ? '搜索报表关键词' : '搜索单号或关键词'
  }
})
const end = ref(localIsoCalendarDate(Date.now()))
const start = ref(end.value.slice(0, 8) + '01')
const dateError = computed(() => report.value && (!isIsoCalendarDate(start.value) || !isIsoCalendarDate(end.value) || start.value > end.value))
const { records, overview, total, busy, moreBusy, error, moreError, hasMore, autoKey, reload, reset, append } =
  useOffsetList<Entry, { facts: Fact[]; time: string; denied: boolean }>(async (offset, current) => {
    const target = key.value
    const uid = auth.session?.user.id
    if (!uid || !target || !auth.staff) throw new ApiError(403, '')
    const query = { key: target, queue: queue.value, start: start.value, end: end.value, keyword: keyword.value }
    if (!offset) await auth.loadStaffAccess(true)
    if (!current()) return
    if (!auth.permits(target)) {
      selected.value = undefined
      return { records: [], total: 0, overview: { facts: [], time: '', denied: true } }
    }
    const page = await auth.authenticated(token => fetchBusiness(token, uid, query, offset))
    return {
      records: page.records.map((row, i) => entry(query, row, offset + i)), total: page.total,
      overview: { facts: isReport(target) ? reportFacts(target, page.summary || {}, true) : [],
        denied: false, time: new Date().toTimeString().slice(0, 8) }
    }
  }, STAFF_PAGE_SIZE, cause => userMessage(cause, '读取失败，请检查网络或业务权限后重试。'))

function refresh(preserve = false) {
  if (auth.guard() && !dateError.value && !searching.value) return reload(preserve)
}
function restart() {
  reset()
  void refresh()
}
function search(value: string) {
  keyword.value = value.trim()
  restart()
}
watch(() => draft.value.trim(), () => reset(), { flush: 'sync' })
watch([queue, start, end], restart)
watch(() => auth.session?.user.id, () => { selected.value = undefined; reset() }, { flush: 'sync' })
function readKey(query?: Record<string, unknown>) {
  const value = query?.key
  key.value = isBusinessKey(value) && value !== 'driverSettlement' ? value : undefined
}
onLoad(readKey)
watchMobilePageQuery('/pages/business/index', query => {
  if (query.key === key.value) return
  selected.value = undefined
  readKey(query)
  draft.value = keyword.value = ''
  restart()
})
let timer: ReturnType<typeof setInterval> | undefined
function stop() { clearInterval(timer); timer = undefined }
onShow(() => {
  stop()
  if (!selected.value) restart()
  timer = setInterval(() => {
    if (selected.value || searching.value || moreBusy.value || records.value.length > STAFF_PAGE_SIZE || error.value) return
    if (report.value || key.value === 'delivery' || key.value === 'driverQuery' || key.value === 'approval') void refresh(true)
  }, 30000)
})
onHide(stop)
onUnload(stop)
usePullDownRefresh(() => refresh(true), () => !busy.value && !selected.value && !searching.value)
// #ifndef H5
onReachBottom(() => { if (!selected.value) void append(true) })
// #endif
const shortcuts = computed(() => {
  const k = key.value
  if (!k || !auth.staff || !auth.permits(k) || overview.value?.denied) return []
  const links = financeActions(k, auth.staffButtons).map(task => ({ label: task.label, url: financeUrl(k, task.action) }))
  if (canCreateExpense(k, auth.staffButtons)) links.push({ label: '新建' + title.value, url: '/pages/business/expense?key=' + k })
  if (['customerSettlement', 'carrierSettlement', 'invoice', 'expenses'].includes(k) && auth.staffButtons.includes(workspace(k).menu + ':Add')) {
    const labels = { invoice: '登记发票', expenses: '新增运单费用', customerSettlement: '新建客户对账单', carrierSettlement: '新建承运商对账单' }
    links.push({ label: labels[k as keyof typeof labels], url: '/pages/settlement/index?key=' + k })
  }
  if (k === 'expenses' && (auth.staffButtons.includes('FinanceWaybillCost:Convert') || auth.permits('reimbursement'))) {
    links.push({ label: '费用报销', url: '/pages/settlement/reimburse' })
  }
  return links
})
function navigate(url: string) {
  if (url) uni.navigateTo({ url })
}
function openWeb() { if (key.value) openWorkspace(key.value) }
function afterAction() { selected.value = undefined; restart() }
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <MobileTopBar capsule="always" :title="title" show-back back-fallback="/pages/home/index" />
    <view class="shipper-content" role="main">
      <MobileSegmented v-if="key === 'approval'" v-model="queue" :options="queues" single-row label="审批范围" surface="hybrid" />
      <view v-if="report" class="mobile-form-pair">
        <MobileDateField v-model="start" field="period-start" label="开始日期" class="mobile-form-pair__cell" :clearable="false" no-bottom-space />
        <MobileDateField v-model="end" field="period-end" label="结束日期" class="mobile-form-pair__cell" :clearable="false" no-bottom-space />
      </view>
      <MobileActionPair v-if="shortcuts.length" :single="shortcuts.length === 1">
        <template #leading>
          <MobileAction block tone="primary" :leading-icon="shortcuts[0].url.endsWith('/reimburse') ? 'receipt' : 'add'"
            icon-size="18px" :label="shortcuts[0].label" :aria-label="shortcuts[0].label" @click="navigate(shortcuts[0].url)" />
        </template>
        <template #trailing>
          <MobileAction v-if="shortcuts[1]" block glass-material="clear" leading-icon="receipt"
            icon-size="18px" :label="shortcuts[1].label" :aria-label="shortcuts[1].label" @click="navigate(shortcuts[1].url)" />
        </template>
      </MobileActionPair>
      <MobileSearch v-model="draft" name="business-search" :label="placeholder" :placeholder="placeholder" live liquid @search="search" />
      <text v-if="dateError" class="shipper-copy" role="alert">请填写完整日期，结束日期不能早于开始日期。</text>
      <MobileEmptyState v-else-if="overview?.denied" icon="lock" title="账号暂无此项权限" description="请联系管理员开通业务权限。" />
      <TmsPageSkeleton v-else-if="searching || (!records.length && (busy || error))" :error="error" @retry="restart" />
      <template v-else>
        <MobileLoadError v-if="error" inline title="刷新未完成" :message="error" @retry="restart" />
        <MobileSectionHeading :title="report ? '区间汇总' : '查询结果'" :description="overview ? '更新于 ' + overview.time : ''"
          :action-label="busy ? '刷新中…' : '刷新'" @action="refresh(true)" />
        <MobileGlassCard v-if="overview?.facts.length">
          <view v-for="item in overview.facts" :key="item.label" class="mobile-row mobile-row--static mobile-row--stack-amount">
            <text class="mobile-row__body mobile-row__detail">{{ item.label }}</text>
            <text class="mobile-row__trailing mobile-amount">{{ item.value }}</text>
          </view>
        </MobileGlassCard>
        <view v-if="records.length" class="mobile-group">
          <MobileAction v-for="row in records" :key="row.id" class="mobile-row" @click="selected = row">
            <view class="mobile-row__body">
              <text class="mobile-row__label business-title" translate="no">{{ row.title }}</text>
              <text v-for="item in row.facts.slice(0, 2)" :key="item.label" class="mobile-row__detail business-title"
                :class="{ 'business-sum': item.value.startsWith('¥') || item.value.startsWith('-¥') }">{{ item.label }}　{{ item.value }}</text>
            </view>
            <MobileStatusTag v-if="row.badge" tone="gray" hide-dot :label="row.badge" />
            <MobileIcon name="chevron" size="14px" class="mobile-row__chevron" />
          </MobileAction>
        </view>
        <MobileEmptyState v-else class="shipper-card" icon="document" :title="keyword ? '没有匹配的记录' : '暂无记录'"
          :description="keyword ? '试试其他关键词或清除搜索。' : undefined" />
        <MobileListFooter v-if="records.length" :loading="moreBusy" :error="moreError" :count="records.length" :total="total"
          :can-load-more="hasMore && !busy && !error" :finished="!hasMore && !busy && !error"
          auto-load :auto-load-key="autoKey" @more="append" />
        <MobileAction v-if="key && auth.staff && auth.permits(key) && workspaceUrl(workspace(key).path)" class="shipper-inline" @click="openWeb">打开 Web 版{{ title }}</MobileAction>
      </template>
    </view>
    <BusinessDetail v-if="key && selected" :entry="selected" :business="key" @close="selected = undefined" @processed="afterAction" />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/form';
.mobile-form-pair { @include form.field-grid($min-width: 155px); }
.business-title { overflow-wrap: anywhere; }
.business-sum { color:var(--mobile-workspace-accent); font-weight:600; font-variant-numeric:tabular-nums; }
</style>
