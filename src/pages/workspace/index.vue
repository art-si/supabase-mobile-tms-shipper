<script setup lang="ts">
import { returnToModule } from '@mobile-core/module-route'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { computed, ref } from 'vue'
import { onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { ApiError, userMessage } from '@/api/supabase'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { isDispatchWorkspaceKey, isWorkspaceKey, workspace, workspaceUrl, workspaceProduct, mobileOrderUrl, type WorkspaceKey } from '@/utils/workspace'
import { openOrders } from '@/utils/orders'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileInlineLabel from '@mobile-core/components/MobileInlineLabel.vue'
import TmsPageSkeleton from '@mobile-core/components/TmsPageSkeleton.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
// #ifdef APP && VUE3-VAPOR
import { openNativeWebsite } from '@mobile-core/external-links'
// #endif
// #ifdef H5
import MobileOrderFrame from './MobileOrderFrame.vue'
import { Browser } from '@capacitor/browser'
import { isAndroidApp } from '@mobile-core/platform'
// #endif

const { theme, themeName } = usePageTheme()
const auth = useAuthStore()
const key = ref<WorkspaceKey>()
const busy = ref(true)
const failure = ref<{ title: string; message: string; retryable: boolean }>()
const embedded = ref(false)
const embedError = ref('')
const entry = computed(() => key.value ? workspace(key.value) : undefined)
const isOrder = computed(() => key.value === 'open')
const product = computed(() => key.value ? workspaceProduct(key.value) : '业务系统')
const link = computed(() => isOrder.value ? mobileOrderUrl() : entry.value ? workspaceUrl(entry.value.path, undefined, auth.demo) : '')
function leaveOrder() {
  returnToModule('/pages/home/index')
}
function orderFailed() {
  failure.value = { title: '暂时无法进入移动开单', message: '请确认移动 TMS 已启动并允许货主端访问。', retryable: true }
}
const canLaunch = computed(() => Boolean(link.value) && !busy.value && !failure.value)

const usingFrame = computed(() => {
  // #ifdef H5
  return isOrder.value && canLaunch.value
  // #endif
  // #ifndef H5
  return false
  // #endif
})

function dismissEmbed() {
  // #ifdef MP-WEIXIN
  clearEmbedTimeout()
  // #endif
  embedded.value = false
}

function readQuery(query?: Record<string, unknown>) {
  const next = isWorkspaceKey(query?.key) ? query.key : undefined
  if (key.value === next) return false
  key.value = next
  dismissEmbed()
  embedError.value = ''
  return true
}

onLoad(readQuery)
watchMobilePageQuery('/pages/workspace/index', (query) => {
  if (readQuery(query)) void checkAccess()
})
onShow(checkAccess)

let accessVersion = 0
async function checkAccess() {
  if (!auth.guard()) return
  const version = ++accessVersion
  const target = key.value
  busy.value = true
  failure.value = undefined
  try {
    if (!target) {
      failure.value = { title: '找不到此业务入口', message: '请返回所属页面重新进入。', retryable: false }
      return
    }
    if (isDispatchWorkspaceKey(target)) {
      openOrders()
      return
    }
    const allowed = !(target === 'open' && auth.demo) && await auth.checkWorkspaceAccess(target)
    if (version === accessVersion && allowed && target === 'open' && !link.value) orderFailed()
    if (version === accessVersion && !allowed) {
      dismissEmbed()
      failure.value = { title: '暂无此业务权限', message: '如需使用，请联系管理员开通。', retryable: false }
    }
  } catch (cause) {
    if (version !== accessVersion) return
    dismissEmbed()
    const status = cause instanceof ApiError ? cause.status : undefined
    failure.value = {
      title: status === 401 ? '登录状态已失效' : status === 403 ? '暂无此业务权限' : '无法核对业务权限',
      message: userMessage(cause, '请稍后重试。'),
      retryable: status !== 401 && status !== 403
    }
  } finally {
    if (version === accessVersion) busy.value = false
  }
}

// #ifdef MP-WEIXIN
const embedTimeoutMs = 12_000
let embedTimeout: ReturnType<typeof setTimeout> | undefined

function clearEmbedTimeout() {
  if (embedTimeout === undefined) return
  clearTimeout(embedTimeout)
  embedTimeout = undefined
}

function recoverEmbed(message: string) {
  if (!embedded.value) return
  dismissEmbed()
  embedError.value = message
}

function launchEmbedded() {
  if (embedded.value || !canLaunch.value) return
  embedError.value = ''
  embedded.value = true
  embedTimeout = setTimeout(() => recoverEmbed('打开' + product.value + '超时，请重试。'), embedTimeoutMs)
}

function embedFailed() {
  recoverEmbed('暂时无法打开' + product.value + '，请核对业务域名。')
}

onUnload(dismissEmbed)
// #endif

// #ifdef APP && VUE3-VAPOR
async function launchNative() {
  const target = link.value
  if (!canLaunch.value || !target || !auth.guard()) return
  embedError.value = ''
  try {
    await openNativeWebsite(target)
  } catch {
    if (link.value === target) embedError.value = '暂时无法打开' + product.value + '，请检查设备浏览器后重试。'
  }
}
// #endif

// #ifdef H5
async function launchExternal(event: MouseEvent) {
  if (!canLaunch.value) {
    event.preventDefault()
    return
  }
  if (!isAndroidApp()) return
  event.preventDefault()
  if (!link.value) return
  embedError.value = ''
  try {
    await Browser.open({ url: link.value })
  } catch {
    embedError.value = '暂时无法打开 ' + product.value + '，请检查设备浏览器后重试。'
  }
}
// #endif
</script>

<template>
  <!-- #ifdef MP-WEIXIN -->
  <web-view v-if="embedded && link" :src="link" @load="clearEmbedTimeout" @error="embedFailed" />
  <!-- #endif -->
  <!-- #ifdef H5 -->
  <MobileOrderFrame v-if="isOrder && canLaunch" :destination="link" @error="orderFailed" @back="leaveOrder" />
  <!-- #endif -->
  <MobileWorkspace :workbench-preset="theme.preset" v-if="!embedded && !usingFrame" :container-class="['mobile-compact', 'page shipper-page', themeName]">
    <MobileTopBar capsule="always" :title="entry?.title || '业务工作台'" :eyebrow="auth.demo ? '演示模式' : undefined" show-back />
    <view class="shipper-content" role="main">
      <TmsPageSkeleton v-if="busy" label="正在核对业务权限…" />
      <MobileEmptyState
        v-else-if="failure" class="shipper-card" :icon="failure.retryable ? 'refresh' : 'lock'" :title="failure.title"
        :description="failure.message" announce="alert"
      >
        <MobileAction v-if="failure.retryable" class="tms-secondary-action" @click="checkAccess">重试</MobileAction>
      </MobileEmptyState>
      <template v-else-if="entry">
        <view class="card shipper-card shipper-stack workspace-card">
          <view class="mobile-row mobile-row--static workspace-entry">
            <view class="mobile-row__icon workspace-entry__icon"><MobileIcon :name="entry.icon" size="22px" /></view>
            <view class="mobile-row__body">
              <text class="section-title" role="heading" aria-level="2">{{ key === 'open' ? '员工开单' : product + ' 工作台' }}</text>
              <text v-if="key === 'open'" class="shipper-copy">使用有开单权限的员工账号登录移动 TMS。</text>
              <text v-else-if="link" class="shipper-copy">请用有权限的 {{ product }} 账号办理。</text>
              <text v-if="!link" class="shipper-copy" role="status">此环境还没有可用的 {{ product }} 地址。</text>
            </view>
          </view>
          <text v-if="embedError" class="shipper-error" role="alert">{{ embedError }}</text>
          <!-- #ifdef H5 -->
          <a v-if="link && !isOrder" :href="link" target="_blank" rel="noopener noreferrer" class="workspace-link mobile-action tms-primary-action" @click="launchExternal">
            <MobileInlineLabel :label="'打开 ' + product" icon="arrow-right" icon-position="end" />
          </a>
          <!-- #endif -->
          <!-- #ifdef APP && VUE3-VAPOR -->
          <MobileAction v-if="canLaunch" class="tms-primary-action workspace-native-action" tone="primary" block @click="launchNative">
            <MobileInlineLabel :label="(embedError ? '重试打开 ' : '打开 ') + product" icon="arrow-right" icon-position="end" label-tone="on-accent" />
          </MobileAction>
          <!-- #endif -->
          <!-- #ifdef MP-WEIXIN -->
          <MobileAction v-if="canLaunch" class="tms-primary-action" tone="primary" block @click="launchEmbedded">
            <MobileInlineLabel :label="(embedError ? '重试打开' : '打开') + product" icon="arrow-right" icon-position="end" label-tone="on-accent" />
          </MobileAction>
          <!-- #endif -->
        </view>
        <view v-if="entry.instruction" class="workspace-instructions">
          <text class="section-title" role="heading" aria-level="2">操作指引</text>
          <text class="shipper-copy">{{ entry.instruction }}</text>
        </view>
      </template>
    </view>
  </MobileWorkspace>
</template>

<style scoped lang="scss">
.workspace-card { gap: var(--mobile-space-4); }
.workspace-entry { padding: 0; }
.workspace-entry__icon { width: var(--mobile-touch-min); height: var(--mobile-touch-min); flex-basis: var(--mobile-touch-min); }
.workspace-link { text-decoration: none; }
.workspace-link:focus-visible { outline: 2px solid var(--mobile-workspace-focus); outline-offset: 2px; }
.workspace-link:active { opacity: .82; }
.workspace-instructions { display: grid; gap: var(--mobile-space-1); padding-inline: 2px; }

@media (hover: hover) {
  .workspace-link:hover { filter: brightness(.93); }
}

/* #ifdef APP && VUE3-VAPOR */
.workspace-native-action, .workspace-instructions { margin-top: 12px; }
/* #endif */
</style>
