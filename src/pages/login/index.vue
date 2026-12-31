<script setup lang="ts">
import { staticAsset } from '@mobile-core/static-asset'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import parcelRoute from '../../assets/login/parcel-route.svg?raw'
// #ifdef APP-HARMONY
import { asciiBase64 } from '@mobile-core/native-glass-glyph'
// #endif
import MobileAuthMark from '@mobile-core/components/MobileAuthMark.vue'
import MobileLogin from '@mobile-core/components/MobileLogin.vue'
// #ifndef MP-WEIXIN
import MobileHuaweiLogin from '@mobile-core/components/MobileHuaweiLogin.vue'
// #endif
// #ifdef H5
import { hasMobileOAuthCallback } from '@mobile-core/mobile-oauth'
import { onUnmounted } from 'vue'
import { workspaceConnection } from '@mobile-core/application-navigation'
import { isWorkspaceKey, staffWorkspaceUrl, type WorkspaceKey } from '@/utils/workspace'
// #endif
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileWorkspaceLogin from '@mobile-core/components/MobileWorkspaceLogin.vue'
import { leaveWorkspace, workspaceAccount } from '@mobile-core/workspace-account'
import { parseLoginAccount } from '@mobile-core/account'
import { isWechatPhoneLoginEnabled, wechatPhoneLoginError } from '@mobile-core/wechat-phone-login'
import { useAuthStore } from '@/stores/auth'
// #ifdef APP-ANDROID || APP-HARMONY
import { takeStaffEntry } from '@/utils/staff-inbox'
// #endif
import { usePageTheme } from '@/composables/usePageTheme'
import { ApiError, hasSupabaseConfig, userMessage, SUPABASE_KEY, SUPABASE_URL } from '@/api/supabase'

const auth = useAuthStore()
const fromWorkspace = workspaceAccount()
const toolDenied = ref(false)
// #ifdef H5
const receivingOAuth = hasMobileOAuthCallback()
let requestedTool: WorkspaceKey | undefined
function receiveTool(event: MessageEvent) {
  if (!fromWorkspace || event.source !== window.parent || event.origin !== workspaceConnection().origin) return
  if (event.data?.type === 'workspace:staff-tool' && isWorkspaceKey(event.data.work)) requestedTool = event.data.work
}
if (fromWorkspace) window.addEventListener('message', receiveTool)
onUnmounted(() => window.removeEventListener('message', receiveTool))
// #endif
const useShipperLogin = ref(false)
const { theme, themeName } = usePageTheme()
const mark = staticAsset('favicon.svg')
const backdrop = computed(() => {
  const svg = parcelRoute.replaceAll('currentColor', theme.mapColor)
  // #ifdef APP-HARMONY
  // Give the native SVG decoder a 2× raster size for the 270 × 180 viewBox.
  const sized = svg.replace('<svg ', '<svg width="540" height="360" ')
  return 'data:image/svg+xml;base64,' + asciiBase64(sized)
  // #endif
  // #ifndef APP-HARMONY
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  // #endif
})
const brand = computed(() => ({
  name: 'TMS',
  badge: '货主端',
  title: useShipperLogin.value ? '货主账号登录' : '账号登录',
  description: useShipperLogin.value ? '工作台账号未开通货主服务。请用物流服务商已开通的货主账号登录。' : ''
}))

function handleLocalError(cause: unknown) {
  // The store has already checked the employee's dispatch permissions.
  if (cause instanceof ApiError && cause.code === 'SHIPPER_NOT_BOUND') useShipperLogin.value = true
}

async function goHome() {
  // #ifdef H5
  if (fromWorkspace && requestedTool) {
    const key = requestedTool
    if (!await auth.enterStaffTool(key).catch(() => false)) { toolDenied.value = true; return }
    uni.reLaunch({ url: staffWorkspaceUrl(key), fail: () => { toolDenied.value = true } })
    return
  }
  // #endif
  // On a cold start only the account role is cached. Home loads the current
  // permissions before it shows any staff tools.
  const accountOnly = auth.staff && auth.staffMenus.length > 0 && !auth.hasBusiness && !auth.hasTransport
  let url = accountOnly ? '/pages/mine/index' : '/pages/home/index'
  // #ifdef APP-ANDROID || APP-HARMONY
  url = takeStaffEntry() || url
  // #endif
  uni.reLaunch({ url })
}

onShow(() => {
  if (fromWorkspace) return
  // #ifdef H5
  if (receivingOAuth) return
  // #endif
  auth.hydrate()
  if (auth.active) goHome()
})

function validateAccount(account: string) {
  return parseLoginAccount(account) ? '' : '请输入有效的手机号或邮箱。'
}

async function authenticate(account: string, password: string) {
  await auth.login(account, password)
}

const authenticatePhone = isWechatPhoneLoginEnabled && hasSupabaseConfig
  ? (code: string) => auth.loginWithWechatPhone(code)
  : undefined

function explainError(error: unknown, channel?: 'phone') {
  if (channel === 'phone' && error instanceof ApiError && error.code === 'WECHAT_PHONE_NOT_ALLOWED') {
    return '请先用账号密码登录，再到「我的」绑定微信手机号。'
  }
  return channel === 'phone' ? wechatPhoneLoginError(error) : userMessage(error, '登录失败，请检查账号与密码。')
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page mobile-workbench-auth', themeName]" scroll-body-id="shipper-login-body" protect-weixin-capsule>
    <MobileEmptyState v-if="toolDenied" icon="lock" title="当前账号无法办理此业务" action-label="返回应用" @action="leaveWorkspace" />
    <MobileWorkspaceLogin v-else-if="fromWorkspace && !useShipperLogin" name="货主端" :mark="mark"
      :enter="auth.enterFromWorkspace" @local-error="handleLocalError" @success="goHome" />
    <MobileLogin v-else
      :theme-name="'tms-' + theme.preset"
      presentation="workbench"
      :brand="brand"
      :backdrop-src="backdrop"
      account-label="登录账号"
      account-placeholder="手机号或邮箱"
      remember-key="tms-shipper-account"
      forgot-password-text="首次开通账号或重置密码，请联系物流服务商。"
      :authenticate="authenticate"
      :authenticate-phone="authenticatePhone"
      :explain-error="explainError"
      :validate-account="validateAccount"
      :notice="hasSupabaseConfig ? undefined : '当前未连接货主服务，请联系管理员。'"
      @success="goHome"
    >
      <template #logo>
        <MobileAuthMark :fallback="mark" />
      </template>
      <template #login-options>
        <!-- #ifndef MP-WEIXIN -->
        <MobileHuaweiLogin v-if="!fromWorkspace && hasSupabaseConfig" app="tms-shipper" hide-unavailable
          :api="SUPABASE_URL" :public-key="SUPABASE_KEY" callback="com.artsi.tms.shipper://auth/callback"
          :accept="auth.loginWithHuawei" @success="goHome" />
        <!-- #endif -->
        <MobileAction v-if="fromWorkspace" variant="link" @click="leaveWorkspace">返回工作台</MobileAction>
      </template>
    </MobileLogin>
  </MobileWorkspace>
</template>
