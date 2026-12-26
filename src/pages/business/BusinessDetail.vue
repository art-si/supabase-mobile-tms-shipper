<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import DriverHistory from './DriverHistory.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileEvidence from '@mobile-core/components/MobileEvidence.vue'
import BusinessAttachments from '@/components/business/BusinessAttachments.vue'
import { financeActions, financeUrl } from '@/domain/finance'
import { expenseAction, expensePush } from '@/api/expense'
import { paymentPreview } from '@/api/expense-payment'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileStatusTag from '@mobile-core/components/MobileStatusTag.vue'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { usePageResource } from '@/composables/useShipper'
import { useAuthStore } from '@/stores/auth'
import { ApiError, userMessage } from '@/api/supabase'
import { actOnBusiness, allowedActions, fetchDetails, type Decision } from '@/api/business'
import { evidence, extraFacts, type Entry } from '@/domain/business'
import { workspace, type BusinessKey } from '@/utils/workspace'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ business: BusinessKey; entry: Entry }>()
const emit = defineEmits<{ close: []; processed: [] }>()
const auth = useAuthStore()
const uid = auth.session?.user.id
const open = ref(false)
const comment = ref('')
const failure = ref('')
const keyboard = ref(0)
const saving = ref(false)
const confirm = ref(false)
const decision = ref<Decision>('approve')
const processed = ref(false)
let active = true
const { data, error, load, busy } = usePageResource(async () => {
  const detail = await auth.authenticated(token => fetchDetails(token, props.business, props.entry.instanceId))
  const preview = await auth.authenticated(token => paymentPreview(token, props.business, props.entry.raw, detail, auth.staffButtons))
  return { facts: extraFacts(detail), images: evidence(props.business, props.entry.raw, detail), preview }
}, '单据详情加载失败，请重新加载。')

const actions = computed(() => allowedActions(props.business, props.entry.status, auth.staffButtons, props.entry.raw.frozen === true))
const links = computed(() => {
  const { business: key, entry } = props
  if (!auth.staff || !auth.permits(key) || entry.raw.frozen || failure.value) return []
  const buttons = auth.staffButtons
  const id = encodeURIComponent(entry.id)
  const list = financeActions(key, buttons, entry.raw)
    .filter(task => task.action !== 'push' || auth.permits('payment'))
    .map(task => ({ label: task.label, url: financeUrl(key, task.action, entry.id) }))
  const label = expenseAction(key, entry.raw, buttons, data.value?.preview ?? null)
  const suffix = label === '编辑单据' ? '' : '&action=pay' + (data.value?.preview === 'demo' ? '&demo=1' : '')
  if (label) list.push({ label, url: '/pages/business/expense?key=' + key + '&id=' + id + suffix })
  for (const target of ['reimbursement', 'repayment'] as const) {
    if (auth.permits(target) && expensePush(key, entry.raw, buttons, target)) {
      list.push({ label: target === 'repayment' ? '发起还款' : '发起报销', url: '/pages/business/expense?key=' + target + '&' + key + '=' + id })
    }
  }
  const editable = key === 'invoice' && entry.status === 'draft' ||
    key === 'expenses' && ['draft', 'rejected'].includes(entry.status) && entry.raw.settlement_status === 'unsettled'
  if (editable && buttons.includes(workspace(key).menu + ':Edit')) list.push({ label: '编辑单据', url: '/pages/settlement/index?key=' + key + '&id=' + id })
  if (key === 'driverQuery' && auth.permits('driverSettlement')) list.push({ label: '查看司机对账', url: '/pages/mine/driver-settlement?driver=' + id })
  return list
})
const primary = computed(() => actions.value.length ? undefined : links.value[0])
const secondary = computed(() => primary.value ? links.value.slice(1) : links.value)
const labels = computed(() => ({ approve: props.business === 'approval' ? '同意' : '审核通过', reject: '驳回', submit: '提交审批' }))
const decisionLabel = computed(() => labels.value[decision.value])
function ask(action: Decision) {
  if (saving.value || failure.value || !data.value) return
  if (action === 'reject' && !comment.value.trim()) {
    showMobileNotice({ title: '请先填写驳回原因' })
    return
  }
  decision.value = action
  confirm.value = true
}
async function commit() {
  if (saving.value || failure.value || !data.value) return
  saving.value = true
  try {
    const allowed = await auth.checkWorkspaceAccess(props.business)
    if (!active || !open.value) return
    if (!auth.staff || uid !== auth.session?.user.id || !allowed || !actions.value.includes(decision.value)) throw new ApiError(403, '')
    await auth.authenticated(token => actOnBusiness(token, props.business, props.entry.raw, props.entry.title,
      decision.value, comment.value.trim()), { retryUnauthorized: false })
    if (!active) return
    processed.value = true
    open.value = false
    showMobileNotice({ title: '操作成功', icon: 'success' })
  } catch (cause) {
    failure.value = cause instanceof ApiError && cause.status === 403 ? userMessage(cause)
      : '未确认操作结果，请关闭详情并刷新列表，核对单据状态后再操作。'
  } finally {
    saving.value = false
  }
}
let destination = ''
function follow(url: string) {
  if (saving.value || destination || !open.value) return
  destination = url
  open.value = false
}
function closed() {
  if (processed.value) emit('processed')
  else emit('close')
  if (destination) uni.navigateTo({ url: destination })
}
onMounted(() => { open.value = true; void load() })
onBeforeUnmount(() => { active = false })
</script>

<template>
  <MobileBottomSheet v-model="open" :title="workspace(business).title" close-label="关闭详情" material="glass"
    :initial-snap="actions.length || primary ? 0.9 : 0.75" :hide-footer="!data || (!actions.length && !primary) || !!failure"
    :keyboard-height="keyboard" :busy="saving" glass-controls @after-leave="closed">
    <view class="shipper-stack business-content">
      <view class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__label business-value" user-select>{{ entry.title }}</text>
          </view>
          <MobileStatusTag v-if="entry.badge" tone="gray" hide-dot :label="entry.badge" />
        </view>
        <view v-for="(item, i) in entry.facts.concat(data?.facts || [])" :key="i" class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail business-value">{{ item.label }}</text>
            <text class="mobile-row__label business-value" user-select>{{ item.value }}</text>
          </view>
        </view>
      </view>
      <MobileLoadingStatus v-if="busy" label="正在读取详情…" />
      <MobileLoadError v-else-if="error" title="暂时无法查看详情" :message="error" @retry="load" />
      <template v-else-if="data">
        <DriverHistory v-if="business === 'driverQuery'" :driver="entry.id" />
        <MobileEvidence v-if="business === 'delivery' && data.images.length" readonly :images="data.images" label="回单" />
        <BusinessAttachments v-else-if="data.images.length" readonly :model-value="data.images" />
        <MobileField v-if="business === 'approval' && actions.length" v-model="comment" label="审批意见" field="decision-comment"
          placeholder="驳回时请填写原因" multiline :maxlength="500" :disabled="saving || !!failure"
          :adjust-position="false" @keyboard="keyboard = $event" />
        <text v-if="failure" class="shipper-copy" role="alert">{{ failure }}</text>
      </template>
    </view>
    <template #footer>
      <MobileAction v-for="item in secondary" :key="item.url" :disabled="saving" glass-material="clear" block @click="follow(item.url)">{{ item.label }}</MobileAction>
      <MobileAction v-if="primary" tone="primary" block @click="follow(primary.url)">{{ primary.label }}</MobileAction>
      <MobileActionPair v-else-if="actions.length" :single="actions.length === 1" compact>
        <template #leading>
          <MobileAction v-if="actions.length > 1" tone="danger" block :disabled="saving" :loading="saving && decision === 'reject'" @click="ask('reject')">驳回</MobileAction>
          <MobileAction v-else tone="primary" block :loading="saving" @click="ask(actions[0])">{{ labels[actions[0]] }}</MobileAction>
        </template>
        <template #trailing>
          <MobileAction tone="primary" block :disabled="saving" :loading="saving && decision === 'approve'" @click="ask('approve')">同意</MobileAction>
        </template>
      </MobileActionPair>
    </template>
    <template #overlay>
      <MobileConfirmDialog v-model="confirm" :title="'确认' + decisionLabel + '？'" :message="entry.title"
        :confirm-text="decisionLabel" :destructive="decision === 'reject'" @confirm="commit" />
    </template>
  </MobileBottomSheet>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout.scss' as native-layout;
.business-content { @include native-layout.sheet-content-insets(12px, 12px); }
.business-value { overflow-wrap: anywhere; white-space: normal; }
</style>
