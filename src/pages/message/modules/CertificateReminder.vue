<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import { fetchMessageCertificate, handleMessageCertificate, type CertificateTarget } from '@/api/messages/message-links'
import { userMessage } from '@/api/supabase'
import { usePageResource } from '@/composables/useShipper'
import { useAuthStore } from '@/stores/auth'
import { createLatestRequest } from '@mobile-core/latest-request'

defineOptions({ options: { styleIsolation: 'apply-shared' } })

const props = defineProps<{ target: CertificateTarget }>()
const emit = defineEmits<{ renew: [] }>()
const auth = useAuthStore()
const confirm = ref(false)
const saving = ref(false)
const failure = ref('')
const requests = createLatestRequest()
const { data, busy, error, load, reset } = usePageResource(async () =>
  auth.authenticated(token => fetchMessageCertificate(token, props.target)), '证件资料读取失败，请重试。')
const pending = computed(() => data.value && data.value.status !== 'handled' && data.value.status !== 'revoked'
  && (!data.value.sourceKind || data.value.sourceKind === 'certificate'))
const canHandle = computed(() => pending.value && auth.staffButtons.includes('CertificateCenter:Handle'))
const canRenew = computed(() => pending.value && auth.staffButtons.includes('CertificateCenter:Add'))
watch(() => [props.target.id, auth.session?.user.id], () => {
  requests.invalidate()
  reset()
  saving.value = confirm.value = false
  failure.value = ''
  if (auth.staff && auth.staffButtons.includes('CertificateCenter:View')) void load()
}, { immediate: true, flush: 'sync' })
onScopeDispose(requests.invalidate)

async function handle() {
  if (saving.value || !canHandle.value || !data.value || !auth.guard()) return
  const current = requests.start()
  const id = data.value.id
  saving.value = true
  failure.value = ''
  try {
    const result = await auth.authenticated(token => handleMessageCertificate(token, id))
    if (!current()) return
    if (result.id !== id || result.status !== 'handled') throw new Error('Certificate acknowledgement mismatch')
    data.value = result
  } catch (cause) {
    if (current()) failure.value = userMessage(cause, '证件仍待核对。请确认已登记有效的新证件后重试。')
  } finally {
    if (current()) saving.value = confirm.value = false
  }
}
</script>

<template>
  <view class="shipper-stack certificate-reminder">
    <text class="section-title certificate-heading" role="heading" aria-level="3">关联证件</text>
    <MobileLoadingStatus v-if="busy" label="正在核对证件…" />
    <MobileLoadError v-else-if="error" inline :message="error" @retry="load" />
    <template v-else-if="data">
      <view class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail">{{ target.subjectType === 'driver' ? '司机' : '车辆' }}</text>
            <text class="mobile-row__label">{{ data.subjectLabel }}</text>
          </view>
          <text v-if="data.status === 'handled' || data.status === 'revoked'" class="shipper-copy">{{ data.status === 'handled' ? '已处理' : '已作废' }}</text>
        </view>
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail">有效期至</text>
            <text class="mobile-row__label">{{ data.expiresOn }}</text>
          </view>
        </view>
        <view v-if="data.responsibleName" class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail">负责人</text>
            <text class="mobile-row__label">{{ data.responsibleName }}</text>
          </view>
        </view>
      </view>
      <text v-if="failure" class="shipper-error" role="alert">{{ failure }}</text>
      <view v-if="canRenew || canHandle" class="certificate-actions">
        <MobileAction v-if="canRenew" block variant="link" :disabled="saving" @click="emit('renew')">登记续证</MobileAction>
        <text v-if="canHandle" class="certificate-hint">新证登记后可核对有效期。核对通过后，本条提醒将结束。</text>
        <MobileAction v-if="canHandle" block variant="link" :disabled="saving" @click="confirm = true">核对续证</MobileAction>
      </view>
    </template>
    <text v-else class="shipper-copy">此证件已变更或不可查看。</text>
    <MobileConfirmDialog v-model="confirm" title="核对续证？" message="系统将核对新证件的有效期，核对通过后结束这条提醒。"
      confirm-text="核对并处理" :destructive="false" :busy="saving" keep-open-on-confirm @confirm="handle" />
  </view>
</template>

<style scoped>
.certificate-reminder { margin-top: 20px; }
.certificate-actions { margin-top: 8px; }
.certificate-hint { color: var(--mobile-workspace-muted); font-size: var(--mobile-type-label, 13px); line-height: 1.5; }
/* #ifdef APP && VUE3-VAPOR */
.certificate-heading { margin-bottom: 10px; font-size: var(--mobile-type-action, 15px); font-weight: 600; }
.certificate-hint { margin: 12px 0 4px; }
/* #endif */
</style>
