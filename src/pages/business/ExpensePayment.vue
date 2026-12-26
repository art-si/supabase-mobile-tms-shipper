<script setup lang="ts">
import { computed, watch } from 'vue'
import { formatCnyAmount } from '@mobile-core/money'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import BusinessAttachments from '@/components/business/BusinessAttachments.vue'
import type { Payment, PaymentOptions } from '@/api/expense-payment'
import { yuan } from '@/domain/expense'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{
  tenant: string; number: string; demo: boolean; collection: boolean; options: PaymentOptions
  saving: boolean; adjustPosition: boolean
}>()
const emit = defineEmits<{ busy: [value: boolean]; keyboard: [height: number, field: string] }>()
const form = defineModel<Payment>({ required: true })
const verb = computed(() => props.collection ? '收款' : '付款')
watch(() => form.value.payee, id => {
  const target = props.options.payees.find(row => row.id === id)
  form.value.amount = target ? yuan(target.maximum) : ''
})
</script>

<template>
  <MobileGlassCard>
    <view class="shipper-stack">
      <text class="shipper-copy">{{ number }}</text>
      <text class="mobile-row__label">尚待{{ verb }}　{{ formatCnyAmount(yuan(options.balance)) }}</text>
      <text class="shipper-copy">{{ demo ? '模拟单据，仅更新演示流水。' : collection
        ? '确认实际到账后再登记。收款会更新借款未还余额。'
        : '仅登记已完成的转账。确认后会写入资金流水，不会发起银行转账。' }}</text>
    </view>
  </MobileGlassCard>
  <MobileGlassCard>
    <view class="shipper-stack">
      <template v-if="!collection">
        <MobileField field="recipient" label="收款人" required>
          <MobileSelect v-model="form.payee" field="recipient" label="收款人" :options="options.payees"
            placeholder="选择收款人" :disabled="saving" empty-label="没有剩余待付金额，请返回核对。" />
        </MobileField>
        <MobileField field="fund" label="付款账户" required>
          <MobileSelect v-model="form.fund" field="fund" label="付款账户" :options="options.funds"
            placeholder="选择付款账户" :disabled="saving" empty-label="暂无可选的本币资金账户，请联系财务。" />
        </MobileField>
      </template>
      <MobileField v-model="form.amount" field="amount" :label="'本次' + verb + '金额（元）'" required inputmode="decimal"
        placeholder="0.00" :adjust-position="adjustPosition" :disabled="saving" @keyboard="emit('keyboard', $event, 'amount')" />
      <MobileDateField v-model="form.date" field="date" :label="verb + '日期'" required :disabled="saving" />
      <MobileField v-model="form.reference" field="reference" label="银行流水号" :required="!collection || demo"
        :placeholder="demo ? '以 DEMO- 开头' : '填写银行交易流水号'" :disabled="saving" :adjust-position="adjustPosition"
        @keyboard="emit('keyboard', $event, 'reference')" />
      <MobileField v-model="form.note" field="note" label="备注" placeholder="选填" :disabled="saving" :adjust-position="adjustPosition"
        @keyboard="emit('keyboard', $event, 'note')" no-bottom-space />
    </view>
  </MobileGlassCard>
  <BusinessAttachments v-if="!collection" v-model="form.urls" :tenant-id="tenant" :disabled="saving" :limit="5" label="付款凭证"
    images-only @busy="emit('busy', $event)" />
</template>
