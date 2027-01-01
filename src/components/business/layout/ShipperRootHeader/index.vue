<script setup lang="ts">
import { computed, ref } from 'vue'
import MobileRootMenu from '@mobile-core/components/MobileRootMenu.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { directoryRequest, parseApplicationDirectory } from '@mobile-core/application-directory'
import { workspaceBackAction } from '@mobile-core/application-navigation'
import { staticAsset } from '@mobile-core/static-asset'
import { rpc } from '@/api/staff/staff'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileGlassBadge from '@mobile-core/components/MobileGlassBadge.vue'
import { useInboxStore } from '@/stores/inbox'
import { useAuthStore } from '@/stores/auth'

defineOptions({ options: { virtualHost: true, styleIsolation: 'apply-shared' }, name: 'ShipperRootHeader' })
const props = defineProps<{ tab: string; title: string; subtitle?: string; eyebrow?: string; refreshable?: boolean; busy?: boolean }>()
const emit = defineEmits<{ refresh: [] }>()
const auth = useAuthStore()
const inbox = useInboxStore()
const notificationLabel = computed(() => inbox.unread ? '通知中心，' + inbox.unread + ' 条未读' : '通知中心')
function openNotifications() { uni.navigateTo({ url: '/pages/message/index' }) }
const shown = ref(false)
const trigger = computed(() => 'shipper-menu-' + props.tab)
const mark = staticAsset('favicon.svg')
const returnAction = workspaceBackAction()
const items = computed(() => props.refreshable ? [{ id: 'refresh', label: '刷新工作台', icon: 'refresh' as const, disabled: props.busy }] : [])

async function loadApps() {
  return auth.authenticated(async token => parseApplicationDirectory(await rpc(token, 'get_accessible_applications', directoryRequest())))
}
function appearance() {
  uni.navigateTo({ url: '/pages/settings/index' })
}
function select(id: string) {
  if (id === 'refresh') emit('refresh')
}
</script>

<template>
  <MobileTopBar v-if="auth.staff && tab === 'home'" capsule="always" :title="title"
    show-menu menu-icon="menu" :menu-id="trigger" :menu-label="returnAction ? '工作台操作' : '切换业务平台'" @menu="shown = true">
    <template #title>
      <view class="staff-brand">
        <image class="staff-mark" :src="mark" mode="aspectFit" alt="" aria-hidden="true" />
        <text class="staff-title" role="heading" aria-level="1">{{ title }}</text>
        <MobileAction variant="icon" class="staff-inbox" :aria-label="notificationLabel" @click="openNotifications">
          <MobileIcon name="notice" size="20px" tone="accent" />
          <view v-if="inbox.unread" class="staff-count" aria-hidden="true">
            <MobileGlassBadge counter :label="inbox.unread > 99 ? '99+' : String(inbox.unread)" />
          </view>
        </MobileAction>
      </view>
    </template>
  </MobileTopBar>
  <MobileTopBar v-else capsule="always" :title="title" :subtitle="subtitle" :eyebrow="eyebrow" :mark-src="tab === 'home' ? mark : undefined"
    show-menu menu-icon="menu" :menu-id="trigger" :menu-label="returnAction ? '工作台操作' : '切换业务平台'" @menu="shown = true" />
  <MobileRootMenu v-model="shown" active="tms" chooser-appearance :trigger-id="trigger" :on-return="returnAction"
    :on-appearance="appearance" :load-apps="loadApps" :items="items" @select="select" />
</template>

<style scoped>
.staff-brand { width:100%; display:flex; flex-direction:row; align-items:center; min-width:0; }
.staff-mark { flex-shrink:0; width:24px; height:24px; margin-right:8px; border-radius:4px; }
.staff-title { flex:1; min-width:0; font-size:var(--mobile-header-title-size,var(--mobile-type-title)); font-weight:700; text-align:left; }
.staff-inbox { position:relative; flex-shrink:0; min-width:44px; min-height:44px; }
/* #ifdef APP && VUE3-VAPOR */
.staff-title { line-height: var(--mobile-header-title-height, 1.25); }
/* #endif */
.staff-count { position:absolute; right:0; top:0; pointer-events:none; }
</style>
