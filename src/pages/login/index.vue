<script setup lang="ts">
import { staticAsset } from '@mobile-core/static-asset'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import parcelRoute from './parcel-route.svg?raw'
// #ifdef APP-HARMONY
import { asciiBase64 } from '@mobile-core/native-glass-glyph'
// #endif
import MobileAuthMark from '@mobile-core/components/MobileAuthMark.vue'
import MobileLogin from '@mobile-core/components/MobileLogin.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileWorkspaceLogin from '@mobile-core/components/MobileWorkspaceLogin.vue'
import { leaveWorkspace, workspaceAccount } from '@mobile-core/workspace-account'
import { parseLoginAccount } from '@mobile-core/account'
import { isWechatPhoneLoginEnabled, wechatPhoneLoginError } from '@mobile-core/wechat-phone-login'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { ApiError, demoEnabled, hasSupabaseConfig, userMessage } from '@/api/supabase'

const auth = useAuthStore()
const fromWorkspace = workspaceAccount()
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

function goHome() {
  uni.reLaunch({ url: auth.staff && !auth.hasBusiness ? '/pages/order/index' : '/pages/home/index' })
}

onShow(() => {
  if (fromWorkspace) return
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
  return channel === 'phone' ? wechatPhoneLoginError(error) : userMessage(error, '登录失败，请检查账号与密码。')
}

function startDemo() {
  auth.startDemo()
  goHome()
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page mobile-workbench-auth', themeName]" scroll-body-id="shipper-login-body" protect-weixin-capsule>
    <MobileWorkspaceLogin v-if="fromWorkspace && !useShipperLogin" name="货主端" :mark="mark"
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
      :demo="demoEnabled && !fromWorkspace ? startDemo : undefined"
      :notice="hasSupabaseConfig ? undefined : '当前未连接货主服务，请联系管理员。'"
      @success="goHome"
    >
      <template #logo>
        <MobileAuthMark :fallback="mark" />
      </template>
      <template #login-options>
        <MobileAction v-if="fromWorkspace" variant="link" @click="leaveWorkspace">返回工作台</MobileAction>
      </template>
    </MobileLogin>
  </MobileWorkspace>
</template>
