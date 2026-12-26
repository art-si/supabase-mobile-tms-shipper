<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, ref } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { MASTER_DATA, SETTLEMENT, isBusinessKey, openWorkspace, workspace, workspaceProduct, type WorkspaceKey } from '@/utils/workspace'
import MobileAccountOverview from '@mobile-core/components/MobileAccountOverview.vue'
import { themePreset } from '@mobile-core/theme'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileSignOutDialog from '@mobile-core/components/MobileSignOutDialog.vue'
import TmsBottomNav from '@/components/business/TmsBottomNav.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileWechatPhoneBinding from '@mobile-core/components/MobileWechatPhoneBinding.vue'
import { isWechatPhoneLoginEnabled } from '@mobile-core/wechat-phone-login'
import { hasSupabaseConfig } from '@/api/supabase'

const { themeName, theme } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'mine')
const preset = computed(() => themePreset(theme.preset))
const { auth, demo, profile } = useShipper()
const logoutOpen = ref(false)
const logoutLabel = computed(() => demo.value ? '退出演示' : '退出登录')
const canBindWechatPhone = computed(() => isWechatPhoneLoginEnabled && hasSupabaseConfig && !demo.value &&
  Boolean(auth.session?.access_token && auth.session.user?.id))
const bindWechatPhone = (code: string) => auth.bindWechatPhone(code)
const { data, error, busy, load } = usePageResource(async () => {
  if (!auth.staff) return profile()
  await auth.loadStaffAccess(true)
  return { displayName: 'TMS 业务账号', customerName: '', tenantName: '' }
}, '账号资料加载失败，请重新加载。')
function accountLabel(value: string) {
  const email = /^([^@\s]+)@([^@\s]+)$/.exec(value)
  if (email) return email[1].slice(0, 1) + '•••@' + email[2]
  if (/^\+?\d{8,18}$/.test(value)) return value.slice(0, 3) + '••••' + value.slice(-4)
  return value
}

const accountName = computed(() => accountLabel(data.value?.displayName?.trim() || (auth.staff ? 'TMS 业务账号' : '货主账号')))
const accountDetail = computed(() => {
  const email = auth.session?.user?.email
  if (!email) return undefined
  const masked = accountLabel(email)
  return masked === accountName.value ? undefined : masked
})
const groups = computed(() => [
  { title: '基础数据', keys: auth.staff || demo.value ? MASTER_DATA.filter((key) => auth.permits(key)) : ['cargo', 'address'] as WorkspaceKey[] },
  { title: '业务结算', keys: auth.staff || demo.value ? SETTLEMENT.filter((key) => auth.permits(key)) : ['customerSettlement'] as WorkspaceKey[] }
].filter((item) => item.keys.length))
function refresh() { if (auth.guard()) return load() }
onShow(refresh)
usePullDownRefresh(refresh, () => !busy.value && !logoutOpen.value)

function settings() { uni.navigateTo({ url: '/pages/settings/index' }) }

function localPage(key: WorkspaceKey) {
  if (!auth.staff && (key === 'cargo' || key === 'address')) return '/pages/mine/saved?kind=' + key
  if (!auth.staff && key === 'customerSettlement') return '/pages/mine/statements'
  if (auth.staff && isBusinessKey(key) && key !== 'driverSettlement') return '/pages/business/index?key=' + key
  if (key === 'driverSettlement') return '/pages/mine/driver-settlement'
  return ''
}

function openFeature(key: WorkspaceKey) {
  const url = localPage(key)
  if (url) uni.navigateTo({ url })
  else openWorkspace(key)
}

</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page mobile-business-account', themeName]">
    <MobileTopBar capsule="always" title="我的" :eyebrow="demo ? '演示模式' : undefined" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <MobileAccountOverview
        :name="accountName" :detail="accountDetail" :initials="Boolean(data?.displayName)"
        :loading="!data && !error" :error="error"
        appearance-label="外观设置" :theme-name="preset.name" :theme-color="preset.color"
        can-sign-out :sign-out-label="logoutLabel"
        @appearance="settings" @sign-out="logoutOpen = true" @retry="refresh"
      >
        <template #identity-details>
          <view v-if="data?.customerName" class="mobile-row mobile-row--static">
            <view class="mobile-row__body">
              <text class="mobile-row__detail">所属客户</text>
              <text class="mobile-row__label" translate="no">{{ data.customerName }}</text>
            </view>
          </view>
          <view v-if="data?.tenantName" class="mobile-row mobile-row--static">
            <view class="mobile-row__body">
              <text class="mobile-row__detail">物流服务商</text>
              <text class="mobile-row__label" translate="no">{{ data.tenantName }}</text>
            </view>
          </view>
        </template>
        <template #services>
          <view v-for="group in groups" :key="group.title" class="mine-service-group mobile-group-section">
            <MobileSectionHeading :title="group.title" />
            <view class="mobile-group">
              <MobileAction v-for="key in group.keys" :key="key" class="mobile-row mobile-business-account__row" @click="openFeature(key)">
                <view class="mobile-row__icon" aria-hidden="true"><MobileIcon :name="workspace(key).icon" size="17px" /></view>
                <text class="mobile-row__body mobile-row__label">{{ workspace(key).title }}</text>
                <text v-if="!localPage(key)" class="mobile-row__detail mine-product" aria-hidden="true">{{ workspaceProduct(key) }}</text>
                <MobileIcon class="mobile-row__chevron" name="chevron" size="14px" aria-hidden="true" />
              </MobileAction>
            </view>
          </view>
        </template>
        <template #settings>
          <MobileWechatPhoneBinding v-if="canBindWechatPhone" :key="auth.session?.user?.id" :bind-phone="bindWechatPhone" />
        </template>
      </MobileAccountOverview>
    </view>
    <TmsBottomNav active="mine" />
    <MobileSignOutDialog v-model="logoutOpen" :sign-out="auth.logout" :demo="demo" />
  </MobileWorkspace>
</template>

<style scoped>
.mine-product { flex-shrink: 0; white-space: nowrap; }
.mine-service-group { margin-top: var(--mobile-business-account-stack); }
</style>
