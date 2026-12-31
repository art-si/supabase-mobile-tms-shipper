<script setup lang="ts">
defineOptions({ name: 'TmsBottomNav' })
import MobileBottomNav from '@mobile-core/components/MobileBottomNav.vue'
import { computed, onMounted, onScopeDispose, watch } from 'vue'
import { onPageHide, onPageShow } from '@dcloudio/uni-app'
import { useShipper } from '@/composables/useShipper'
import { DECISIONS } from '@/utils/workspace'
import { useInboxStore } from '@/stores/inbox'

type NavKey = 'home' | 'order' | 'message' | 'mine' | 'decision' | 'approval'
const props = defineProps<{ active: NavKey }>()
const { auth, profile } = useShipper()
const inbox = useInboxStore()
let timer: ReturnType<typeof setInterval> | undefined
let visible = true
function resumeInbox() {
  if (!visible || timer !== undefined || !inbox.owner) return
  void inbox.refresh()
  timer = setInterval(() => void inbox.refresh(), 60_000)
}
function pauseInbox() {
  clearInterval(timer)
  timer = undefined
}
onMounted(resumeInbox)
onPageShow(() => { visible = true; resumeInbox() })
onPageHide(() => { visible = false; pauseInbox() })
onScopeDispose(pauseInbox)
watch(() => inbox.owner, () => {
  pauseInbox()
  resumeInbox()
})

// A direct reload on the customer order tab has no dashboard response.
onMounted(() => {
  if (auth.active && !auth.staff && props.active === 'order' && auth.shipmentEntry === null) {
    void profile().catch(() => undefined)
  }
})

const items = [
  { key: 'home', label: '首页', icon: 'home', url: '/pages/home/index' },
  { key: 'order', label: '运单', icon: 'waybill', url: '/pages/order/index' },
  { key: 'message', label: '消息', icon: 'message', url: '/pages/message/index' },
  { key: 'mine', label: '我的', icon: 'user', url: '/pages/mine/index' }
]
const staffItems = [
  items[0],
  { key: 'decision', label: '经营决策', icon: 'expense', url: '/pages/decision/index' },
  { key: 'approval', label: '审批中心', icon: 'check', url: '/pages/business/index?key=approval&root=1' },
  items[3]
]
const visibleItems = computed(() => {
  if (auth.staff) return staffItems.filter(item => {
    if (item.key === 'decision') return DECISIONS.some(key => auth.permits(key))
    if (item.key === 'approval') return auth.permits('approval')
    return true
  })
  return items.map(item => {
    if (item.key === 'message' && inbox.unread > 0) return {
      ...item, badge: inbox.unread > 99 ? '99+' : String(inbox.unread),
      accessibilityLabel: '消息，' + inbox.unread + ' 条未读'
    }
    return item
  })
})
</script>

<template>
  <MobileBottomNav :active="active" :items="visibleItems" liquid />
</template>
