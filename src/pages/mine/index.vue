<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { useSceneMotion } from '@mobile-core/native-motion'
import { computed, ref, watch } from 'vue'
import { onHide, onShow } from '@dcloudio/uni-app'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { SETTLEMENT, staffWorkspaceUrl, customerWorkspaceUrl, workspace, type WorkspaceKey } from '@/utils/workspace'
import MobileAccountOverview from '@mobile-core/components/MobileAccountOverview.vue'
import { themePreset } from '@mobile-core/theme'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileSignOutDialog from '@mobile-core/components/MobileSignOutDialog.vue'
import TmsBottomNav from '@/components/business/layout/TmsBottomNav/index.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import ShipperRootHeader from '@/components/business/layout/ShipperRootHeader/index.vue'
import MobileWechatPhoneBinding from '@mobile-core/components/MobileWechatPhoneBinding.vue'
import { isWechatPhoneLoginEnabled } from '@mobile-core/wechat-phone-login'
import { isMasterKind, hasMasterButton } from '@/utils/records/master-data'
import { fetchStaffIdentity } from '@/api/staff/staff-identity'
import { hasSupabaseConfig, fetchAccountUser } from '@/api/supabase'
import { maskedAccount } from '@mobile-core/account-profile'
import { useAccountPhoto } from '@mobile-core/useAccountPhoto'

const { themeName, theme } = usePageTheme()
const sceneMotion = useSceneMotion(() => 'mine')
const preset = computed(() => themePreset(theme.preset))
const { auth, profile } = useShipper()
const logoutOpen = ref(false)
const canBindWechatPhone = computed(() => isWechatPhoneLoginEnabled && hasSupabaseConfig &&
  Boolean(auth.session?.access_token && auth.session.user?.id))
const bindWechatPhone = (code: string) => auth.bindWechatPhone(code)
const { data, error, busy, load, reset } = usePageResource(async () => {
  if (!auth.staff) return profile()
  const owner = auth.session?.user.id
  if (!owner) throw new Error('Missing account')
  const [, identity] = await Promise.all([auth.loadStaffAccess(true), auth.authenticated(token => fetchStaffIdentity(token, owner))])
  return identity
}, '账号资料加载失败，请重新加载。')
let activePage = false
watch([() => auth.session?.user?.id, () => auth.staff], () => {
  reset()
  if (activePage && auth.session) void load()
}, { flush: 'pre' })
const accountName = computed(() => maskedAccount(data.value?.displayName?.trim() || (auth.staff ? '运输业务员' : '货主账号')))
const { photo: accountPhoto, rejectPhoto, refreshPhoto } = useAccountPhoto(
  () => data.value,
  () => auth.session?.user,
  () => auth.authenticated(fetchAccountUser, { retryUnauthorized: false }),
)
const accountDetail = computed(() => {
  const masked = maskedAccount(auth.session?.user?.email || auth.session?.user?.phone || '')
  // Keep the masked account intact when a long company name fills the first line.
  let separator = ' · '
  // #ifdef APP && VUE3-VAPOR
  separator = '\n'
  // #endif
  return [auth.staff ? data.value?.tenantName : '', masked !== accountName.value ? masked : ''].filter(Boolean).join(separator) || undefined
})
const groups = computed(() => {
  const sections: { title: string; keys: WorkspaceKey[] }[] = [
    { title: '常用资料', keys: ['cargo', 'address'] },
    { title: '运力档案', keys: ['driver', 'route', 'vehicle', 'trailer'] },
    { title: '业务结算', keys: SETTLEMENT }
  ]
  function visible(key: WorkspaceKey) {
    if (!auth.staff) return Boolean(customerWorkspaceUrl(key))
    return auth.permits(key) && (!isMasterKind(key) || hasMasterButton(key, 'View', auth.staffButtons))
  }
  return sections.map(group => ({ ...group, keys: group.keys.filter(visible) })).filter(group => group.keys.length)
})
function refresh() { if (auth.guard()) return load() }
onShow(() => { activePage = true; refresh() })
onHide(() => { activePage = false })
usePullDownRefresh(async () => {
  const owner = auth.session?.user?.id
  if (!owner || !auth.guard()) return
  await load()
  if (activePage && auth.session?.user?.id === owner) await refreshPhoto()
}, () => !busy.value && !logoutOpen.value)

function settings() { uni.navigateTo({ url: '/pages/settings/index' }) }

function openFeature(key: WorkspaceKey) {
  const url = auth.staff ? staffWorkspaceUrl(key) : customerWorkspaceUrl(key)
  if (url) uni.navigateTo({ url })
}

</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-page mobile-business-account', themeName]">
    <ShipperRootHeader tab="mine" title="我的" />
    <view :style="sceneMotion" class="shipper-content shipper-content--tabbed" role="main">
      <MobileAccountOverview
        :name="accountName" :detail="accountDetail" :avatar-url="accountPhoto" :initials="Boolean(data?.displayName && !data.displayName.includes('@'))"
        :loading="!data && !error" :error="error"
        appearance-label="外观设置" :theme-name="preset.name" :theme-color="preset.color"
        can-sign-out sign-out-label="退出登录"
        @avatar-error="rejectPhoto"
        @appearance="settings" @sign-out="logoutOpen = true" @retry="refresh"
      >
        <template #identity-details>
          <view v-if="data?.customerName" class="mobile-row mobile-row--static">
            <view class="mobile-row__body">
              <text class="mobile-row__detail">所属客户</text>
              <text class="mobile-row__label" translate="no">{{ data.customerName }}</text>
            </view>
          </view>
          <view v-if="!auth.staff && data?.tenantName" class="mobile-row mobile-row--static">
            <view class="mobile-row__body">
              <text class="mobile-row__detail">物流服务商</text>
              <text class="mobile-row__label" translate="no">{{ data.tenantName }}</text>
            </view>
          </view>
        </template>
        <template #services>
          <view v-for="group in groups" :key="group.title" class="mobile-account-overview__section mobile-group-section">
            <MobileSectionHeading :title="group.title" />
            <view class="mobile-group">
              <MobileAction v-for="key in group.keys" :key="key" class="mobile-row mobile-business-account__row" variant="row" wrap @click="openFeature(key)">
                <!-- #ifdef APP && VUE3-VAPOR -->
                <view v-if="key !== group.keys[0]" class="mobile-row__divider" aria-hidden="true" />
                <!-- #endif -->
                <view class="mobile-row__icon" aria-hidden="true"><MobileIcon :name="workspace(key).icon" tone="accent" size="18px" /></view>
                <text class="mobile-row__body mobile-row__label">{{ workspace(key).title }}</text>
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
    <MobileSignOutDialog v-model="logoutOpen" :sign-out="auth.logout" />
  </MobileWorkspace>
</template>
