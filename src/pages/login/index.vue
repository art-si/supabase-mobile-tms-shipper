<script setup lang="ts">
import { staticAsset } from '@mobile-core/static-asset'
import { computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import parcelRoute from './parcel-route.svg?raw'
import MobileAuthMark from '@mobile-core/components/MobileAuthMark.vue'
import MobileLogin from '@mobile-core/components/MobileLogin.vue'
import MobileWorkspaceLogin from '@mobile-core/components/MobileWorkspaceLogin.vue'
import { workspaceAccount } from '@mobile-core/workspace-account'
import { parseLoginAccount } from '@mobile-core/account'
import { isWechatPhoneLoginEnabled, wechatPhoneLoginError } from '@mobile-core/wechat-phone-login'
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { demoEnabled, hasSupabaseConfig, userMessage } from '@/api/supabase'

const auth = useAuthStore()
const fromWorkspace = workspaceAccount()
const { theme, themeName } = usePageTheme()
const mark = staticAsset('favicon.svg')
const backdrop = computed(() => 'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(parcelRoute.replaceAll('currentColor', theme.mapColor)))
const brand = {
  name: 'TMS',
  badge: '货主端',
  title: '账号登录',
  description: ''
}

function goHome() {
  uni.reLaunch({ url: auth.staff ? '/pages/order/index' : '/pages/home/index' })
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
  <MobileWorkspace :container-class="['page shipper-page mobile-page mobile-workbench-auth', themeName]" protect-weixin-capsule>
    <MobileWorkspaceLogin v-if="fromWorkspace" name="货主端" :mark="mark" :enter="auth.enterFromWorkspace" @success="goHome" />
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
      :demo="demoEnabled ? startDemo : undefined"
      :notice="hasSupabaseConfig ? undefined : '当前未连接货主服务，请联系管理员。'"
      @success="goHome"
    >
      <template #logo>
        <MobileAuthMark :fallback="mark" />
      </template>
    </MobileLogin>
  </MobileWorkspace>
</template>
