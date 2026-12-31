<script setup lang="ts">
import { ref, watch } from 'vue'
import MobileSegmented from '@mobile-core/components/MobileSegmented.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import { useOffsetList } from '@mobile-core/offset-list'
import { useAuthStore } from '@/stores/auth'
import { fetchDriverHistory, STAFF_PAGE_SIZE, type DriverHistory } from '@/api/staff/staff'
import { rows } from '@/api/business'
import { ApiError, userMessage } from '@/api/supabase'
import { str } from '@/utils/order/business'
import { formatTime } from '@/utils/orders'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ driver: string }>()
const auth = useAuthStore()
const tab = ref<DriverHistory>('orders')
const options = [
  { label: '出车', value: 'orders' }, { label: '资质', value: 'qualification' },
  { label: '违章', value: 'violation' }, { label: '事故', value: 'accident' }
] as const
const { records, total, overview, busy, error, moreError, moreBusy, hasMore, autoKey, reset, reload, append } =
  useOffsetList<{ id: string; title: string; detail: string }, string>(async (offset, current) => {
    const kind = tab.value
    if (!auth.permits('driverQuery')) return unavailable('当前账号没有查询权限。')
    const driver = props.driver
    let page: Awaited<ReturnType<typeof fetchDriverHistory>>
    try {
      page = await auth.authenticated(token => fetchDriverHistory(token, driver, kind, offset))
    } catch (cause) {
      if (!current()) return
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403 || cause.code === '42501')) {
        return unavailable(userMessage(cause))
      }
      throw cause
    }
    if (!current()) return
    if (kind !== 'orders' && page.available !== true) return unavailable('暂无此类记录的查看权限。')
    if (kind === 'qualification' && !page.linkedEmployee) return unavailable('该司机尚未关联员工档案。')
    const entries = rows(page.records).map(row => {
      const id = str(row.id || row.waybillId || row.orderId)
      if (kind === 'orders') return { id, title: str(row.orderNo), detail: [row.waybillNo, row.plateNo,
        row.departedAt && formatTime(str(row.departedAt), true)].filter(Boolean).join(' · ') }
      if (kind === 'qualification') return { id, title: str(row.qualificationName), detail: row.expiryDate ? '有效期至 ' + str(row.expiryDate) : '' }
      const time = formatTime(str(row.violationTime || row.accidentTime), true)
      return { id, title: [row.plateNo, row.processed ? '已处理' : '待处理'].join(' · '),
        detail: [time === '—' ? '' : time, str(row.violationBehavior || row.accidentSummary)].filter(Boolean).join(' · ') }
    })
    return { records: entries, total: page.total, overview: '暂无相关记录。' }
  }, STAFF_PAGE_SIZE, cause => userMessage(cause, '司机记录读取失败，请重试。'))
// Revoked access must also clear earlier pages when the next page is denied.
function unavailable(message: string) {
  reset()
  overview.value = message
  return undefined
}
watch([tab, () => props.driver, () => auth.permits('driverQuery')], () => {
  reset()
  void reload()
}, { immediate: true, flush: 'sync' })
defineExpose({ append, refresh: () => !busy.value && !moreBusy.value ? reload(true) : undefined })
</script>

<template>
  <view class="shipper-stack">
    <MobileSegmented v-model="tab" label="司机记录" :options="options" single-row surface="hybrid" />
    <MobileLoadingStatus v-if="busy && !records.length" label="正在读取司机记录…" />
    <MobileLoadError v-else-if="error" inline :title="records.length ? '司机记录暂未更新' : '暂时无法读取司机记录'" :message="error" @retry="reload(true)" />
    <text v-else-if="!records.length" class="shipper-copy">{{ overview }}</text>
    <view v-if="records.length" class="mobile-group">
      <view v-for="row in records" :key="row.id" class="mobile-row mobile-row--static">
        <view class="mobile-row__body">
          <text class="mobile-row__label">{{ row.title }}</text>
          <text v-if="row.detail" class="mobile-row__detail">{{ row.detail }}</text>
        </view>
      </view>
      <MobileListFooter :count="records.length" :total="total" :loading="moreBusy" :error="moreError"
        auto-load reserve-space :auto-load-key="autoKey" :can-load-more="hasMore && !busy && !error" :finished="!hasMore && !error" @more="append" />
    </view>
  </view>
</template>
