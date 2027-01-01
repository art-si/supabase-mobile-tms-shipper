<script setup lang="ts">
import type { OrderSummary } from '@/api/types'
import { formatTime, openOrder } from '@/utils/orders'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import TmsStatusTag from '../../layout/TmsStatusTag/index.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileRoute from '@mobile-core/components/MobileRoute.vue'
import MobileRouteMeta from '@mobile-core/components/MobileRouteMeta.vue'

defineOptions({ options: { styleIsolation: 'shared' }, name: 'TmsOrderCard' })

defineProps<{ order: OrderSummary }>()
</script>

<template>
  <MobileAction class="card shipper-card order-card" @click="openOrder(order.id)">
    <view class="mobile-card-identity order-card__header">
      <text class="order-card__number mobile-card-identity__main" translate="no">{{ order.orderNo || '暂无订单号' }}</text>
      <TmsStatusTag :status="order.status" />
    </view>
    <view class="shipper-heading order-card__route">
      <MobileRoute emphasis="subtitle" :origin="order.origin || '发货地待确认'" :destination="order.destination || '收货地待确认'" />
      <MobileIcon class="order-card__chevron" name="chevron" size="14px" tone="muted" aria-hidden="true" />
    </view>
    <view class="order-card__foot">
      <text class="order-card__cargo">{{ order.cargoName || '货物' }}</text>
      <MobileRouteMeta
        :items="[
          order.cargoQuantity != null ? order.cargoQuantity + ' ' + (order.cargoUnit || '件') : '',
          formatTime(order.createdAt)
        ].filter(Boolean)"
      />
    </view>
  </MobileAction>
</template>

<style scoped lang="scss">
.order-card {
  display: grid;
  gap: var(--mobile-space-2);
  width: 100%;
  min-width: 0;
  padding: var(--mobile-space-3) var(--mobile-workspace-card-padding);
  /* #ifndef APP && VUE3-VAPOR */
  background: var(--mobile-workspace-surface);
  border: 1px solid transparent;
  border-radius: var(--mobile-workspace-card-radius);
  box-shadow: none;
  /* #endif */
}
.order-card__number {
  padding-block: 2px;
  color: var(--mobile-workspace-muted);
  font-size: var(--mobile-type-caption);
  line-height: 1.35;
  overflow-wrap: anywhere;
  font-weight: var(--mobile-font-semibold);
}
.order-card__route { --mobile-route-size: var(--mobile-type-subtitle); gap: var(--mobile-space-2); }
.order-card__chevron { flex: none; color: var(--mobile-workspace-muted); }
.order-card__cargo {
  min-width: 0;
  flex-shrink: 1;
  /* #ifndef APP */
  max-width: 100%;
  /* #endif */
  color: var(--mobile-workspace-ink);
  font-size: var(--mobile-type-label);
  font-weight: var(--mobile-font-semibold);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.order-card__foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--mobile-space-1) var(--mobile-space-2);
  padding-top: var(--mobile-space-2);
  border-top: 1px solid var(--mobile-workspace-line);
  color: var(--mobile-workspace-muted);
}

@media (hover: hover) {
  .order-card:hover { border-color: var(--mobile-workspace-accent); }
}

/* #ifdef APP && VUE3-VAPOR */
.order-card {
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  padding: 16px;
}
.order-card__route { margin-top: 8px; margin-bottom: 8px; }
.order-card__cargo { margin-right: 8px; }
/* #endif */
</style>
