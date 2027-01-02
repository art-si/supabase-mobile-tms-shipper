<script setup lang="ts">
import { showMobileNotice } from '@mobile-core/mobile-notice'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { computed, ref } from 'vue'
import { onLoad, onPullDownRefresh, onShow } from '@dcloudio/uni-app'
import { ApiError, receiptUrl } from '@/api/supabase'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { formatTime, openOrders, shipmentProgress } from '@/utils/orders'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileInlineLabel from '@mobile-core/components/MobileInlineLabel.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import TmsStatusTag from '@/components/business/layout/TmsStatusTag/index.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEvidence from '@mobile-core/components/MobileEvidence.vue'
import MobileRoute from '@mobile-core/components/MobileRoute.vue'
import MobileStageProgress from '@mobile-core/components/MobileStageProgress.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'

const { theme, themeName } = usePageTheme()
const { auth, detail, shipmentReceipt } = useShipper()
const id = ref('')
const created = ref(false)
const { data: order, busy, error, load, reset } = usePageResource(
  () => id.value ? detail(id.value) : Promise.reject(new ApiError(404, 'SHIPPER_ORDER_NOT_FOUND')),
  '详情加载失败，请重新加载。'
)
const submitted = computed(() => {
  if (!created.value) return
  const status = order.value?.status
  if (status && status !== 'created' && status !== 'pending_load') return
  return shipmentReceipt(id.value)
})
// Order status and each execution waybill have different lifecycles.
const steps = ['委托', '配载', '接单', '运输', '签收'] as const
const progress = computed(() => {
  if (!order.value) return null
  const status = order.value.status
  const stage = shipmentProgress(status)
  if (!stage) return null
  const finished = status === 'signed' || status === 'completed'
  const note = status === 'partially_signed'
    ? '订单尚未全部签收，请按批次核对实收和异常。'
    : stage.note
  return { current: finished ? steps.length - 1 : stage.current, note }
})
const contacts = computed(() => order.value ? [
  { direction: '发', title: '发货信息', contact: order.value.sender },
  { direction: '收', title: '收货信息', contact: order.value.receiver }
] : [])
const fulfilled = new Set(['signed', 'completed'])
const operational = new Set(['pending', 'accepted', 'loading', 'transporting', 'unloading'])
const unshipped = new Set(['pending', 'accepted', 'loading'])
const batches = computed(() => order.value?.batches.map((batch) => ({
  quantityLabel: batch.status === 'cancelled' ? '本单原配载' : unshipped.has(batch.status) ? '本单配载' : '本单发运',
  batch,
  images: batch.receiptPaths.map(receiptUrl),
  events: [
    { label: '配载', time: batch.dispatchedAt },
    { label: '发车', time: batch.departedAt },
    { label: '到达', time: batch.arrivedAt },
    { label: '签收', time: batch.receiptAt }
  ].filter(({ time }) => time && Number.isFinite(Date.parse(time)))
})) || [])
const batchCounts = computed(() => {
  let active = 0, signed = 0, cancelled = 0, exceptions = 0, unknown = 0
  for (const { batch } of batches.value) {
    if (fulfilled.has(batch.status)) signed++
    else if (operational.has(batch.status)) active++
    else if (batch.status === 'cancelled') cancelled++
    else unknown++
    if (batch.exceptionQuantity !== null && batch.exceptionQuantity > 0) exceptions++
  }
  return [
    { label: '已签收', count: signed },
    { label: '待完成', count: active },
    { label: '已取消', count: cancelled },
    { label: '待同步', count: unknown },
    { label: '含异常', count: exceptions, warning: true }
  ].filter(({ count }) => count)
})
const noBatchMessage = computed(() => {
  const item = order.value
  if (!item) return ''
  if (item.status === 'cancelled') return '此订单已取消。'
  if (item.signedAt) return '签收时间 ' + formatTime(item.signedAt, true) + '，暂无可查看的回单。'
  if (item.status === 'created' || item.status === 'pending_load') return '物流服务商配载后，可在此查看各批次进度。'
  return '暂无可查看的运输批次。'
})

function readQuery(query?: Record<string, unknown>) {
  const nextId = typeof query?.id === 'string' ? query.id : ''
  created.value = query?.created === '1'
  if (id.value === nextId) return false
  id.value = nextId
  reset()
  return true
}
onLoad(readQuery)
watchMobilePageQuery('/pages/order/Detail', (query) => {
  if (readQuery(query)) void refresh()
})
function refresh() { return auth.guard() ? load() : Promise.resolve() }
onShow(refresh)
onPullDownRefresh(async () => {
  await refresh()
  uni.stopPullDownRefresh()
})


function copyNumber(number: string) {
  uni.setClipboardData({
    data: number,
    fail: () => showMobileNotice({ title: '复制失败，请长按订单号' })
  })
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page', themeName]">
    <MobileTopBar capsule="always" title="订单详情" show-back back-fallback="/pages/order/index" />
    <view class="shipper-content mobile-card-stack" role="main">
      <view v-if="submitted" class="mobile-inline-pair mobile-inline-pair--start detail-success" role="status">
        <view class="mobile-inline-pair__icon detail-status-icon"><MobileIcon name="check" size="1em" em-role="label" color="var(--tms-green-strong)" /></view>
        <view class="detail-success__copy">
          <text>发货委托已提交，服务商将安排运输。</text>
          <text v-if="!order" class="detail-success__number" user-select translate="no">{{ submitted.orderNo }}</text>
        </view>
      </view>
      <template v-if="order">
        <view class="card shipper-card shipper-stack detail-overview">
          <view class="shipper-heading">
            <text class="detail-label" role="heading" aria-level="2">原始运输单</text>
            <TmsStatusTag :status="order.status" />
          </view>
          <MobileRoute
            class="detail-route" emphasis="subtitle"
            :origin="order.origin || '发货地待确认'"
            :destination="order.destination || '收货地待确认'"
          />
          <view class="shipper-heading detail-overview__meta">
            <view class="detail-overview__numbers">
              <text class="detail-number" user-select translate="no">{{ order.orderNo }}</text>
              <text class="shipper-copy detail-time detail-overview__time">委托时间 {{ formatTime(order.createdAt, true) }}</text>
            </view>
            <MobileAction variant="link" class="shipper-inline detail-copy" aria-label="复制订单号" @click="copyNumber(order.orderNo)">复制</MobileAction>
          </view>
        </view>

        <view v-if="progress" class="card shipper-card detail-progress">
          <view class="shipper-heading detail-progress__heading">
            <text class="section-title" role="heading" aria-level="2">运输进度</text>
            <MobileAction variant="link" class="shipper-inline detail-progress__refresh" aria-label="刷新进度" :disabled="busy" :aria-busy="busy" @click="refresh">
              {{ busy ? '刷新中…' : '刷新进度' }}
            </MobileAction>
          </view>
          <MobileStageProgress label="运输进度" :steps="steps" :current="progress.current" />
          <text class="shipper-copy detail-progress__note" role="status">{{ progress.note }}</text>
        </view>

        <view class="shipper-stack">
          <view class="shipper-heading detail-section-heading">
            <text class="section-title" role="heading" aria-level="2">运输批次与回单</text>
            <text v-if="batches.length" class="shipper-copy detail-time">{{ batches.length }} 个批次</text>
          </view>
          <view v-if="!batches.length" class="card shipper-card shipper-copy mobile-inline-pair mobile-inline-pair--start detail-no-batch">
            <view class="mobile-inline-pair__icon detail-status-icon">
              <MobileIcon :name="order.signedAt ? 'receipt' : 'time'" size="1em" em-role="label" color="var(--mobile-workspace-accent)" />
            </view>
            <text class="detail-no-batch__copy">{{ noBatchMessage }}</text>
          </view>
          <view v-if="batches.length > 1" class="detail-counts" role="status">
            <text
              v-for="count in batchCounts" :key="count.label" class="detail-count"
              :class="{ 'detail-count--warning': count.warning }"
            >{{ count.label }} {{ count.count }}</text>
          </view>
          <view v-for="{ batch, quantityLabel, images, events } in batches" :key="batch.id" class="card shipper-card detail-batch">
            <view class="mobile-card-identity">
              <text class="detail-batch__number mobile-card-identity__main" role="heading" aria-level="3" user-select translate="no">{{ batch.waybillNo }}</text>
              <TmsStatusTag :status="batch.status" batch />
            </view>
            <text class="shipper-copy detail-time">{{ quantityLabel }} {{ batch.quantity }} {{ order.cargoUnit || '' }}</text>
            <text v-if="batch.sharedWaybill" class="shipper-copy">合单运单 · 仅显示本单货量与签收</text>
            <view v-if="events.length" class="detail-events">
              <view v-for="event in events" :key="event.label" class="detail-event">
                <!-- #ifdef APP && VUE3-VAPOR -->
                <view class="detail-event__line" aria-hidden="true" />
                <!-- #endif -->
                <view class="detail-event__marker" aria-hidden="true" />
                <text class="detail-event__label">{{ event.label }}</text>
                <text class="detail-time">{{ formatTime(event.time) }}</text>
              </view>
            </view>
            <view v-if="batch.receiptAt || images.length || batch.signedQuantity !== null || batch.exceptionQuantity !== null" class="detail-receipt">
              <MobileInlineLabel class="detail-receipt__title" label="签收回单" icon="receipt" />
              <view class="detail-receipt__result">
                <text v-if="batch.signedQuantity !== null" class="shipper-copy detail-time">签收 {{ batch.signedQuantity }} {{ order.cargoUnit || '' }}</text>
                <text v-if="batch.exceptionQuantity" class="detail-count detail-count--warning detail-receipt__exception detail-time">异常 {{ batch.exceptionQuantity }} {{ order.cargoUnit || '' }}</text>
              </view>
              <MobileEvidence v-if="images.length" :images="images" label="回单" readonly>
                <template #status="{ index }">
                  <text class="detail-receipt__caption" aria-hidden="true">回单 {{ index + 1 }}</text>
                </template>
              </MobileEvidence>
              <text v-else class="shipper-copy">
                {{ batch.sharedWaybill ? '如需合单回单，请联系物流服务商。' : '回单图片归档后可在此查看。' }}
              </text>
            </view>
          </view>
        </view>

        <view class="shipper-stack">
          <text class="section-title detail-section-heading" role="heading" aria-level="2">收发货信息</text>
          <view class="card shipper-card detail-group">
            <view v-for="(item, index) in contacts" :key="item.direction" class="detail-contact" :class="{ 'detail-divided': index > 0 }">
              <view class="detail-contact__mark" :class="{ 'detail-contact__mark--receiver': item.direction === '收' }" aria-hidden="true">
                <text class="detail-contact__direction" :class="{ 'detail-contact__direction--receiver': item.direction === '收' }">{{ item.direction }}</text>
              </view>
              <view class="detail-contact__body">
                <text class="detail-batch__number">{{ item.title }}</text>
                <text class="shipper-copy" user-select>{{ item.contact.address || '地址待确认' }}</text>
                <text
                  v-if="item.contact.name || item.contact.phone" class="shipper-copy detail-contact__info" user-select
                >{{ [item.contact.name, item.contact.phone].filter(Boolean).join(' · ') }}</text>
              </view>
            </view>
          </view>
        </view>
        <view class="shipper-stack">
          <text class="section-title detail-section-heading" role="heading" aria-level="2">货物明细</text>
          <view class="card shipper-card detail-group">
            <view v-for="(item, index) in order.cargo" :key="index" class="detail-cargo" :class="{ 'detail-divided': index > 0 }">
              <text class="detail-batch__number">{{ item.name }}</text>
              <text class="shipper-copy detail-time">
                {{ item.quantity }} {{ item.unit || '件' }}<template v-if="item.weightKg"> · {{ item.weightKg }} kg</template><template v-if="item.volumeM3"> · {{ item.volumeM3 }} m³</template>
              </text>
            </view>
            <text v-if="!order.cargo.length" class="shipper-copy detail-cargo">合计 {{ order.cargoQuantity }} {{ order.cargoUnit || '件' }}</text>
            <text v-if="order.remark" class="shipper-copy detail-cargo detail-divided">运输备注 · {{ order.remark }}</text>
          </view>
        </view>
      </template>
      <view v-else class="shipper-stack">
        <MobilePageSkeleton label="正在加载订单详情…" :error="error" @retry="refresh" />
        <MobileAction v-if="error" variant="link" @click="openOrders()">返回订单</MobileAction>
      </view>
    </view>
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.detail-success {
  --mobile-inline-pair-gap: var(--mobile-space-2);
  display: flex;
  padding: 12px 14px;
  color: var(--mobile-workspace-ink);
  background: var(--tms-green-soft);
  border-radius: var(--mobile-control-radius);
  font-size: var(--mobile-type-label);
}
.detail-success__copy { display: grid; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.detail-success__number { font-weight: var(--mobile-font-bold); }
.detail-label {
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  font-weight: var(--mobile-font-semibold);
}
.detail-overview { gap: var(--mobile-space-3); }
.detail-overview__meta {
  padding-top: 8px;
  border-top: 1px solid var(--mobile-workspace-line);
}
.detail-copy { flex: none; min-width: var(--mobile-touch-min); }
.detail-overview__numbers { display: grid; flex: 1; min-width: 0; }
.detail-number {
  color: var(--mobile-workspace-ink);
  font-size: var(--mobile-type-name);
  font-weight: var(--mobile-font-bold);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.detail-route { --mobile-route-size: var(--mobile-type-subtitle); }
.detail-progress { display: grid; min-width: 0; gap: var(--mobile-space-2); }
.detail-progress__heading { flex-wrap: wrap; }
.detail-progress__refresh { min-height: var(--mobile-touch-min, 44px); }
.detail-progress__note { margin-top: var(--mobile-space-2); line-height: 1.45; }
/* #ifndef APP */
.detail-progress__note, .detail-no-batch__copy { text-wrap: balance; }
/* #endif */
.detail-time { font-size: var(--mobile-type-caption); font-variant-numeric: tabular-nums; }
.detail-section-heading { margin-inline: var(--mobile-space-1); }
.detail-counts, .detail-receipt__result {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mobile-space-2);
}
.detail-count {
  padding: var(--mobile-space-1) var(--mobile-space-2);
  border-radius: var(--mobile-control-radius);
  background: var(--mobile-workspace-surface);
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  font-weight: var(--mobile-font-semibold);
  font-variant-numeric: tabular-nums;
}
.detail-count--warning {
  background: var(--tms-orange-soft);
  color: var(--tms-orange-strong);
}
.detail-no-batch {
  --mobile-inline-pair-gap: 10px;
  line-height: var(--mobile-inline-pair-leading);
}
.detail-batch { display: grid; gap: var(--mobile-space-2); }
.detail-batch__number {
  color: var(--mobile-workspace-ink);
  font-size: var(--mobile-type-name);
  font-weight: var(--mobile-font-bold);
  overflow-wrap: anywhere;
}
.detail-events {
  display: grid;
  padding-inline-start: 4px;
}
.detail-event {
  --detail-event-block-padding: 7px;
  --detail-event-line-height: 1.5em;
  --detail-event-marker-size: 7px;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  position: relative;
  min-width: 0;
  padding: var(--detail-event-block-padding) 0 var(--detail-event-block-padding) 15px;
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-label);
  line-height: var(--detail-event-line-height);
}
.detail-event__marker {
  position: absolute;
  width: var(--detail-event-marker-size);
  height: var(--detail-event-marker-size);
  border-radius: 50%;
  background: var(--mobile-workspace-accent);
}
.detail-event__label { font-size: var(--mobile-type-label); color: var(--mobile-workspace-ink); font-weight: var(--mobile-font-semibold); }
.detail-receipt { display: grid; gap: var(--mobile-space-2); padding-top: 12px; border-top: 1px solid var(--mobile-workspace-line); }
.detail-receipt__title {
  color: var(--mobile-workspace-accent);
  font-weight: var(--mobile-font-bold);
  font-size: var(--mobile-type-name);
}
.detail-receipt__caption {
  display: block;
  padding: 6px 4px;
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  font-weight: var(--mobile-font-semibold);
  text-align: center;
}
.detail-group { display: grid; }
.detail-contact { display: flex; gap: var(--mobile-space-3); align-items: flex-start; }
.detail-contact, .detail-cargo { padding-block: 14px; }
.detail-divided { border-top: 1px solid var(--mobile-workspace-line); }
.detail-contact__mark {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--mobile-space-8);
  height: var(--mobile-space-8);
  border-radius: var(--mobile-space-2);
  background: var(--tms-primary-soft);
}
.detail-contact__direction {
  color: var(--tms-primary);
  font-weight: var(--mobile-font-bold);
  font-size: var(--mobile-type-caption);
}
.detail-contact__direction--receiver { color: var(--tms-green-strong); }
.detail-contact__mark--receiver { background: var(--tms-green-soft); }
.detail-contact__body { flex: 1; }
.detail-contact__body, .detail-cargo { display: grid; min-width: 0; }

/* #ifndef APP && VUE3-VAPOR */
.detail-group { padding-block: 0; }
.detail-success__copy, .detail-overview__numbers { gap: 2px; }
.detail-contact__body, .detail-cargo { gap: 3px; }
.detail-event { gap: 4px 12px; border-inline-start: 1px solid var(--mobile-workspace-line); }
.detail-event__marker {
  inset-inline-start: -4px;
  inset-block-start: calc(var(--detail-event-block-padding) + (var(--detail-event-line-height) - var(--detail-event-marker-size)) / 2);
}
/* #endif */
/* #ifdef APP && VUE3-VAPOR */
// Native Text without a line height uses the page's default line box,
// including on the small labels above and below the route.
.detail-label, .detail-number, .detail-batch__number, .detail-contact__direction { line-height: 1.4; }
.detail-overview__time { margin-top: 2px; }
.detail-contact__info { margin-top: 3px; }
.detail-progress__heading { margin-bottom: 8px; }
.detail-progress__note { margin-top: 16px; }
.detail-status-icon { margin-right: 8px; }
.detail-no-batch__copy {
  flex: 1;
  font-size: 13px;
  line-height: 1.5;
  color: var(--mobile-workspace-muted);
}
.detail-route { margin-top: 12px; margin-bottom: 12px; }
.detail-section-heading { margin-bottom: 12px; }
.detail-count { margin-right: 8px; margin-bottom: 8px; }
.detail-time { color: var(--mobile-workspace-muted); }
.detail-events { margin-top: 8px; }
// Vapor clips children at the row edge. Keep the 7px marker and its centre line inside.
.detail-event__line {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 1px;
  background-color: var(--mobile-workspace-line);
}
.detail-event__marker { top: 11px; left: 0; }
.detail-event__label { margin-right: 12px; }
.detail-receipt { margin-top: 8px; }
.detail-receipt__result { margin-top: 8px; margin-bottom: 8px; }
.detail-receipt__exception { margin-left: 8px; margin-bottom: 0; }
.detail-contact__mark { margin-right: 12px; }
.detail-batch__number { margin-bottom: 3px; }
/* #endif */
</style>
