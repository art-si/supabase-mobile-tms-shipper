<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { computed, ref, watch } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
// #ifndef H5
import { onReachBottom } from '@dcloudio/uni-app'
// #endif
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { rpc, fetchDriverLedger, fetchReconciliationDrivers, STAFF_PAGE_SIZE, type DriverLedgerKind, type ReconciliationDriver } from '@/api/staff/staff'
import { useOffsetList } from '@mobile-core/offset-list'
import { userMessage } from '@/api/supabase'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { openBusiness } from '@/utils/workspace'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileSearch from '@mobile-core/components/MobileSearch.vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import { formatCnyAmount } from '@mobile-core/money'
import { revealControl } from '@mobile-core/form-focus'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'

const categories: Array<{ key: DriverLedgerKind; label: string; permission: string }> = [
  { key: 'waybill', label: '运单费用', permission: 'FinanceWaybillCost:View' },
  { key: 'loan', label: '借款', permission: 'FinanceLoanApplication:View' },
  { key: 'repayment', label: '还款', permission: 'FinanceRepayment:View' },
  { key: 'reimbursement', label: '报销', permission: 'FinanceExpenseReimbursement:View' }
]
const { theme, themeName } = usePageTheme()
const auth = useAuthStore()
const searchDraft = ref('')
const keyword = ref('')
const driver = ref<ReconciliationDriver>()
const category = ref<DriverLedgerKind>('waybill')
const visibleCategories = computed(() => categories.filter((item) => auth.staffButtons.includes(item.permission)))
const categoryOptions = computed(() => visibleCategories.value.map(({ key, label }) => ({ value: key, label })))

let initialDriver = ''
onLoad(query => { if (typeof query?.driver === 'string') initialDriver = query.driver })
const drivers = useOffsetList<ReconciliationDriver>(async (offset, current) => {
  const query = keyword.value
  await auth.loadStaffAccess(offset === 0)
  if (!current()) return
  if (!auth.permits('driverSettlement')) return { records: [], total: 0 }
  if (initialDriver && !offset) {
    const record = await auth.authenticated(token => rpc<ReconciliationDriver>(token, 'tms_get_driver_secure', { p_id: initialDriver }))
    if (!current()) return
    if (!record || record.id !== initialDriver) throw new Error('Driver unavailable')
    initialDriver = ''
    choose(record)
  }
  return auth.authenticated((token) => fetchReconciliationDrivers(token, query, offset))
}, STAFF_PAGE_SIZE, (cause, more) => userMessage(cause, more ? '无法加载更多司机。' : '司机资料加载失败。'))
const searchPending = computed(() => searchDraft.value.trim() !== keyword.value)
watch(() => searchDraft.value.trim(), () => drivers.reset(), { flush: 'sync' })
const ledger = useOffsetList(async (offset, current) => {
  const id = driver.value?.id
  if (!id) return { records: [], total: 0 }
  const kind = category.value
  if (!offset) await auth.loadStaffAccess(true)
  if (!current()) return
  if (!auth.permits('driverSettlement') || !visibleCategories.value.some(item => item.key === kind)) return { records: [], total: 0 }
  return auth.authenticated((token) => fetchDriverLedger(token, id, kind, offset))
}, STAFF_PAGE_SIZE, (cause, more) => userMessage(cause, more ? '无法加载更多费用记录。' : '费用流水加载失败。'))
const activeResource = computed(() => driver.value ? ledger : drivers)
onShow(() => {
  if (!auth.guard() || searchPending.value) return
  const list = activeResource.value
  return list.records.value.length ? list.resume() : list.reload()
})
usePullDownRefresh(() => auth.guard() ? activeResource.value.reload(true) : undefined,
  () => !searchPending.value && !activeResource.value.busy.value)
watch([() => auth.session?.user.id, () => auth.permits('driverSettlement')], ([uid, allowed], [previousUid]) => {
  if (uid === previousUid && allowed) return
  if (previousUid) initialDriver = ''
  searchDraft.value = keyword.value = ''
  driver.value = undefined
  drivers.reset()
  ledger.reset()
}, { flush: 'sync' })
watch(visibleCategories, options => {
  if (!driver.value || options.some(item => item.key === category.value)) return
  if (options.length) loadCategory(options[0].key)
  else ledger.reset()
}, { flush: 'sync' })
// #ifndef H5
onReachBottom(() => { if (!searchPending.value) void activeResource.value.append(true) })
// #endif

function search(next: string) {
  if (drivers.busy.value && keyword.value === next) return
  initialDriver = ''
  keyword.value = next
  drivers.reset()
  void drivers.reload()
}

function choose(row: ReconciliationDriver) {
  driver.value = row
  const first = visibleCategories.value[0]
  if (first) loadCategory(first.key)
  void revealControl('ledger-current-driver')
}

function clearDriver() {
  const id = driver.value?.id
  driver.value = undefined
  ledger.reset()
  if (id) void revealControl(driverRowId(id))
}

function driverRowId(id: string) { return `ledger-driver-${id}` }

async function confirmBack() {
  if (!driver.value) return true
  clearDriver()
  return false
}

function loadCategory(key: DriverLedgerKind) {
  category.value = key
  ledger.reset()
  void ledger.reload()
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page', themeName]">
    <MobileTopBar
      capsule="always" :title="driver ? '司机费用流水' : '司机对账'"
      show-back guard-system-back back-fallback="/pages/mine/index" :confirm-back="confirmBack"
    />
    <view class="shipper-content" role="main">
      <template v-if="!driver">
        <view class="ledger-filter">
          <text class="mobile-group-title" role="heading" aria-level="2">选择司机</text>
          <MobileSearch
            v-model="searchDraft" name="driver-name" label="搜索司机姓名" placeholder="搜索司机姓名…"
            live liquid @search="search"
          />
        </view>
        <MobileLoadError v-if="drivers.error.value && drivers.records.value.length" inline title="刷新未完成" :message="drivers.error.value" @retry="drivers.reload(true)" />
        <MobilePageSkeleton v-if="searchPending || (!drivers.records.value.length && (drivers.busy.value || drivers.error.value))" :error="drivers.error.value" @retry="drivers.reload(true)" />
        <view v-else-if="drivers.records.value.length" class="mobile-group">
          <MobileAction v-for="(row, index) in drivers.records.value" variant="row" :id="driverRowId(row.id)" :key="row.id" class="mobile-row" @click="choose(row)">
            <!-- #ifdef APP && VUE3-VAPOR -->
            <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
            <!-- #endif -->
            <view class="mobile-row__icon"><MobileIcon name="user" size="17px" /></view>
            <text class="mobile-row__body mobile-row__label">{{ row.driver_name || '未命名司机' }}</text>
            <MobileIcon class="mobile-row__chevron" name="chevron" size="14px" />
          </MobileAction>
        </view>
        <MobileEmptyState
          v-else class="shipper-card ledger-empty" icon="user"
          :title="auth.permits('driverSettlement') ? '没有符合条件的司机' : '当前账号没有查询权限'"
          :description="auth.permits('driverSettlement') ? '试试其他姓名或清除筛选。' : '请联系管理员开通司机综合查询权限。'"
        />
      </template>
      <template v-else>
        <view class="mobile-group ledger-filter">
          <view
            id="ledger-current-driver" class="mobile-row mobile-row--static" role="group" tabindex="-1"
            :aria-label="`当前司机：${driver.driver_name || '未命名司机'}`"
          >
            <view class="mobile-row__icon"><MobileIcon name="user" size="17px" /></view>
            <view class="mobile-row__body">
              <text class="mobile-row__detail">当前司机</text>
              <text class="mobile-row__label">{{ driver.driver_name || '未命名司机' }}</text>
            </view>
            <MobileAction variant="link" class="shipper-inline ledger-change-driver" @click="clearDriver">
              更换司机
            </MobileAction>
          </view>
        </view>
        <MobileSegmented
          v-if="categoryOptions.length" class="ledger-filter" surface="hybrid"
          :model-value="category" :options="categoryOptions" label="费用类型" :single-row="categoryOptions.length <= 3"
          @update:model-value="loadCategory"
        />
        <text v-else class="shipper-copy">账号暂无费用查看权限。</text>
        <MobileLoadError v-if="ledger.error.value && ledger.records.value.length" inline title="刷新未完成" :message="ledger.error.value" @retry="ledger.reload(true)" />
        <MobilePageSkeleton v-if="!ledger.records.value.length && (ledger.busy.value || ledger.error.value)" :error="ledger.error.value" @retry="ledger.reload(true)" />
        <template v-else-if="visibleCategories.length">
          <view v-if="ledger.records.value.length" class="mobile-group">
            <view v-for="(row, index) in ledger.records.value" :key="row.id" class="mobile-row mobile-row--static mobile-row--stack-amount">
              <!-- #ifdef APP && VUE3-VAPOR -->
              <view v-if="index > 0" class="mobile-row__divider" aria-hidden="true" />
              <!-- #endif -->
              <view class="mobile-row__body">
                <text class="mobile-row__label">{{ row.number || '费用记录' }}</text>
                <text v-if="row.occurredOn || row.note" class="mobile-row__detail">
                  {{ [row.occurredOn, row.note].filter(Boolean).join(' · ') }}
                </text>
                <text v-if="row.waybillNo" class="mobile-row__detail">运单 {{ row.waybillNo }}</text>
              </view>
              <text class="mobile-row__trailing mobile-amount">{{ formatCnyAmount(row.amount) }}</text>
            </view>
          </view>
          <MobileEmptyState v-else class="shipper-card ledger-empty" icon="receipt" title="该司机暂无此类费用记录。" />
        </template>
      </template>

      <MobileListFooter
        v-if="activeResource.records.value.length && !searchPending" :key="driver?.id || 'drivers'"
        :loading="activeResource.moreBusy.value" :error="activeResource.moreError.value"
        :count="activeResource.records.value.length" :total="activeResource.total.value"
        :can-load-more="activeResource.hasMore.value && !activeResource.busy.value && !activeResource.error.value"
        reserve-space :finished="!activeResource.hasMore.value && !activeResource.error.value"
        auto-load :auto-load-key="activeResource.autoKey.value" @more="activeResource.append"
      />
      <view v-if="auth.staff && auth.permits('driverQuery')" class="mobile-group">
        <MobileAction class="mobile-row" @click="openBusiness('driverQuery')">
          <view class="mobile-row__icon"><MobileIcon name="document" size="17px" /></view>
          <text class="mobile-row__body mobile-row__label">司机综合查询</text>
          <MobileIcon class="mobile-row__chevron" name="arrow-right" size="15px" />
        </MobileAction>
      </view>
    </view>
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.ledger-change-driver { flex-shrink: 0; }
/* #ifdef APP && VUE3-VAPOR */
.ledger-filter, .ledger-empty { margin-bottom: 12px; }
/* #endif */
</style>
