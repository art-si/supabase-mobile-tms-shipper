<script setup lang="ts">
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import MobileBottomSheet from '@mobile-core/components/MobileBottomSheet.vue'
import DriverHistory from './transport/DriverHistory.vue'
import TransportActions from './transport/TransportActions.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import { financeActions, financeUrl, refundable, value } from '@/utils/finance/finance'
import { expenseAction, expensePush } from '@/api/finance/expense'
import { testPaymentRecord } from '@/utils/finance/expense'
import { paymentPreview } from '@/api/finance/expense-payment'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobileStatusTag from '@mobile-core/components/MobileStatusTag.vue'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { useDetailSheetHeight } from '@/composables/useDetailSheetHeight'
import { usePageResource } from '@/composables/useShipper'
import { useAuthStore } from '@/stores/auth'
import { ApiError, userMessage } from '@/api/supabase'
import { actOnBusiness, allowedActions, fetchDetails, isReport, type Decision } from '@/api/business'
import { evidence, extraFacts, type Entry } from '@/utils/order/business'
import { workspace, type BusinessKey } from '@/utils/workspace'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ business: BusinessKey; entry: Entry }>()
const emit = defineEmits<{ close: []; processed: [] }>()
const auth = useAuthStore()
const uid = auth.session?.user.id
const open = ref(false)
const history = ref<InstanceType<typeof DriverHistory>>()
const transportActions = ref<InstanceType<typeof TransportActions>>()
const historyRefreshing = ref(false)
async function refreshHistory() {
  if (!history.value || historyRefreshing.value) return
  historyRefreshing.value = true
  try { await history.value.refresh() }
  finally { historyRefreshing.value = false }
}
const comment = ref('')
const failure = ref('')
const keyboard = ref(0)
const saving = ref(false)
const confirm = ref(false)
const decision = ref<Decision>('approve')
const processed = ref(false)
const transport = computed(() => ['pickupAppointment', 'deliveryAppointment', 'companyCertification',
  'driverCertification', 'serviceCase', 'blacklist', 'delivery', 'exceptions'].includes(props.business) ||
  (props.business === 'waybillList' && props.entry.status === 'pending_load' && props.entry.raw.canLocate === true))
function requestVisibility(visible: boolean) {
  if (!visible && saving.value) return
  if (!visible && props.business === 'delivery' && transportActions.value) {
    transportActions.value.requestClose()
    return
  }
  open.value = visible
}
function transportDone() {
  processed.value = true
  open.value = false
}
let active = true
const { data, error, load, busy } = usePageResource(async () => {
  const detail = await auth.authenticated(token => fetchDetails(token, props.business, props.entry.instanceId))
  const preview = await auth.authenticated(token => paymentPreview(token, props.business, props.entry.raw, detail, auth.staffButtons))
  return { facts: extraFacts(detail), images: evidence(props.business, props.entry.raw, detail), preview }
}, '单据详情加载失败，请重新加载。')

const frozen = computed(() => props.entry.raw.frozen === true || testPaymentRecord(props.entry.raw))
const actions = computed(() => allowedActions(props.business, props.entry.status, auth.staffButtons, frozen.value))
const links = computed(() => {
  const { business: key, entry } = props
  if (!auth.staff || !auth.permits(key) || frozen.value || failure.value) return []
  const buttons = auth.staffButtons
  const id = encodeURIComponent(entry.id)
  const list: { label: string; url: string; viewOnly?: boolean }[] = financeActions(key, buttons, entry.raw)
    .filter(task => task.action !== 'push' || auth.permits('payment'))
    .map(task => ({ label: task.label, url: financeUrl(key, task.action, entry.id) }))
  if (key === 'receipt' && auth.permits('refund') && buttons.includes('FinanceReceiptRefund:Add') &&
      refundable(entry.raw, value(entry.raw, 'tenant_id'))) {
    list.push({ label: '发起退款', url: financeUrl('refund', 'create') + '&receipt=' + id })
  }
  const label = expenseAction(key, entry.raw, buttons, data.value?.preview ?? false)
  const suffix = label === '编辑单据' ? '' : '&action=pay'
  if (label) list.push({ label, url: '/pages/business/Expense?key=' + key + '&id=' + id + suffix })
  for (const target of ['reimbursement', 'repayment'] as const) {
    if (auth.permits(target) && expensePush(key, entry.raw, buttons, target)) {
      list.push({ label: target === 'repayment' ? '发起还款' : '发起报销', url: '/pages/business/Expense?key=' + target + '&' + key + '=' + id })
    }
  }
  const editable = key === 'invoice' && entry.status === 'draft' ||
    key === 'expenses' && ['draft', 'rejected'].includes(entry.status) && entry.raw.settlement_status === 'unsettled'
  if (editable && buttons.includes(workspace(key).menu + ':Edit')) list.push({ label: '编辑单据', url: '/pages/settlement/index?key=' + key + '&id=' + id })
  if (key === 'driverQuery' && auth.permits('driverSettlement')) list.push({ label: '查看司机对账', url: '/pages/mine/DriverSettlement?driver=' + id, viewOnly: true })
  if (key === 'orderQuery' || key === 'waybillList') {
    if (entry.status === 'pending_load' && auth.permits('pending')) {
      list.push({ label: '查看待配载运单', url: '/pages/order/Dispatch?mode=pending&id=' + id, viewOnly: true })
    }
    if (['signed','completed'].includes(entry.status) && auth.permits('delivery')) {
      list.push({ label: '查看签收与回单', url: '/pages/business/index?key=delivery&id=' + id, viewOnly: true })
    }
    if (auth.permits('exceptions')) {
      list.push({ label: '查看关联异常', url: '/pages/business/index?key=exceptions&keyword=' + encodeURIComponent(entry.title), viewOnly: true })
    }
  }
  for (const link of entry.reportLinks || []) {
    if (auth.permits(link.target)) list.push({ label: link.target === 'orderQuery' ? '查看运输订单' : '查看' + workspace(link.target).title, url: link.url, viewOnly: true })
  }
  return list
})
const primary = computed(() => actions.value.length || links.value[0]?.viewOnly ? undefined : links.value[0])
// Only fit read-only records whose fields are complete in the list response.
const { detailContent, fitHeight } = useDetailSheetHeight(open, () => {
  const { business, entry } = props
  if (transport.value || actions.value.length || links.value.length || entry.facts.length > 5) return
  if (!isReport(business) && !['delivery', 'paymentRequest', 'payment', 'payable', 'receipt',
    'receivable', 'invoice', 'expenses', 'profit'].includes(business)) return
  if (evidence(business, entry.raw, {}).length) return
  if (entry.title.length > 14 || entry.facts.some(item => item.value.length > 20 || item.value.includes('\n'))) return
  // Header, identifier, insets and one two-line label/value row per fact.
  return 184 + 68 * entry.facts.length
})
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
    failure.value = cause instanceof ApiError && (cause.status === 403 || cause.code === 'WORKFLOW_NOT_CONFIGURED') ? userMessage(cause)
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
  <MobileBottomSheet :model-value="open" @update:model-value="requestVisibility" :title="workspace(business).title" close-label="关闭详情" material="glass"
    :fit-height="fitHeight" :initial-snap="0.9" :hide-footer="!data || (!actions.length && !links.length) || !!failure"
    :keyboard-height="keyboard" :busy="saving" glass-controls @after-leave="closed"
    :refreshable="business === 'driverQuery' && !!history" :refreshing="historyRefreshing"
    @refresh="refreshHistory" @reach-bottom="history?.append(true)">
    <view ref="detailContent" class="shipper-stack business-content">
      <view class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__label business-value" user-select>{{ entry.title }}</text>
            <text v-if="!transport && data && !entry.facts.length && !data.facts.length && !data.images.length && business !== 'driverQuery'"
              class="mobile-row__detail">暂无可显示的明细</text>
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
        <DriverHistory v-if="business === 'driverQuery'" ref="history" :driver="entry.id" />
        <BusinessAttachments v-if="business !== 'delivery' && data.images.length" readonly :model-value="data.images" />
        <TransportActions v-if="transport" ref="transportActions" :entry="entry" :business="business"
          :receipt-images="business === 'delivery' ? data.images : undefined" @busy="saving = $event"
          @keyboard="keyboard = $event" @close="open = false" @done="transportDone" />
        <MobileField v-if="business === 'approval' && actions.length" v-model="comment" label="审批意见" field="decision-comment"
          placeholder="驳回时请填写原因" multiline :maxlength="500" :disabled="saving || !!failure"
          :adjust-position="false" @keyboard="keyboard = $event" />
        <text v-if="failure" class="shipper-copy" role="alert">{{ failure }}</text>
      </template>
    </view>
    <template #footer>
      <MobileAction v-for="item in secondary" :key="item.url" :disabled="saving" variant="link" block @click="follow(item.url)">{{ item.label }}</MobileAction>
      <MobileAction v-if="primary" tone="primary" block :disabled="saving" @click="follow(primary.url)">{{ primary.label }}</MobileAction>
      <MobileActionPair v-else-if="actions.length" :single="actions.length === 1" compact>
        <template #leading>
          <MobileAction v-if="actions.length > 1" tone="danger" variant="link" block aria-label="驳回"
            :disabled="saving" :loading="saving && decision === 'reject'" @click="ask('reject')">
            {{ saving && decision === 'reject' ? '驳回中…' : '驳回' }}
          </MobileAction>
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
