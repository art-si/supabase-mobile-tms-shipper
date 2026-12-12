<script setup lang="ts">
import MobileBottomNav from '@mobile-core/components/MobileBottomNav.vue'
import { computed, onMounted } from 'vue'
import { useShipper } from '@/composables/useShipper'
import { openShipmentForm } from '@/utils/orders'
import { openWorkspace } from '@/utils/workspace'

type NavKey = 'home' | 'order' | 'message' | 'mine'
const props = defineProps<{ active: NavKey }>()
const { auth, profile, showShipment } = useShipper()

// A direct H5 reload on either tab has no dashboard/profile response to populate the shortcut.
onMounted(() => {
  if (!auth.active || auth.demo || (props.active !== 'message' && props.active !== 'order')) return
  if (auth.staff) {
    if (props.active === 'message') void auth.loadStaffAccess().catch(() => undefined)
  } else if (auth.shipmentEntry === null) {
    void profile().catch(() => undefined)
  }
})

const items = [
  { key: 'home', label: '首页', icon: 'home', url: '/pages/home/index' },
  { key: 'order', label: '运单', icon: 'waybill', url: '/pages/order/index' },
  { key: 'shipment', label: '发货', icon: 'add', action: true },
  { key: 'message', label: '消息', icon: 'message', url: '/pages/message/index' },
  { key: 'mine', label: '我的', icon: 'user', url: '/pages/mine/index' }
]
const visibleItems = computed(() => items.filter((item) => !item.action || showShipment.value))

function startShipment() {
  if (!showShipment.value) return
  if (auth.staff) openWorkspace('open')
  else openShipmentForm()
}
</script>

<template>
  <MobileBottomNav :active="active" :items="visibleItems" @action="startShipment" />
</template>
