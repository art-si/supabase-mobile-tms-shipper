<script setup lang="ts">
import { computed } from 'vue'
import { usePageFieldKeyboard } from '@mobile-core/form-focus'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import FinanceChoice from './FinanceChoice.vue'
import { cents, choices, field, initial, isAr, isPayment, lineOptions, money, newLine, option, receiptAccounts, requiresFund, value,
  type Choice, type Choices, type Draft, type FinanceRoute, type Line } from '@/utils/finance/finance'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ task: FinanceRoute; data: Choices; disabled: boolean; book: string; accountLabels: string[] }>()
const draft = defineModel<Draft>({ required: true })
const { adjustPosition, fieldKeyboard, keyboardInset } = usePageFieldKeyboard(() => true)
const kind = computed(() => props.task.key)
const accountOnly = computed(() => props.task.action === 'accounts')
const payment = computed(() => isPayment(kind.value))
const receivable = computed(() => isAr(kind.value))
const bill = computed(() => kind.value === 'receivable' || kind.value === 'payable')
const parties = computed(() => choices(props.data.party, 'secondary'))
const terms = computed(() => bill.value ? choices(props.data.term) : [])
const projects = computed(() => choices(props.data.project, 'secondary'))
const standard = computed(() => kind.value === 'payable' && !!field(option(props.data.type, draft.value.type) || {}, 'standard_purchase'))
const funds = computed(() => kind.value === 'receipt' ? receiptAccounts(props.data, draft.value.currency) : [])
const paymentMenus = computed(() => !payment.value ? [] : draft.value.lines.map(line => {
  const { sources, source, funds, banks, purposes, category } = lineOptions(props.data, line, draft.value.currency, props.book)
  return {
    sources: sources.map(r => ({ id: value(r, 'id'), name: [value(r, 'code'), value(r, 'name')].filter(Boolean).join(' · '),
      secondaryLabel: money(cents(r.amount), draft.value.currency) })),
    banks: (category === 'cash' ? [] : banks).map(r => {
      const owner = value(r, 'account_name')
      const bank = value(r, 'bank_name')
      const tail = value(r, 'bank_account').slice(-4)
      return { id: value(r, 'id'), name: owner || bank || '收款银行',
        secondaryLabel: [owner && bank, tail && '尾号 ' + tail].filter(Boolean).join(' · ') }
    }),
    funds: choices(funds, 'secondary'), purposes: choices(purposes),
    needsFund: requiresFund(kind.value, category),
    maximum: source ? '可用 ' + money(cents(source.amount), draft.value.currency) : ''
  }
}))

function selectionHint(options: Choice[], id: string) {
  if (!id || options.some(item => item.id === id)) return ''
  return options.length ? '原选项已失效，请重选或清除。' : '原选项已失效，请清除。'
}

function changeCurrency(code: string) {
  draft.value.currency = code
  draft.value.fund = ''
  if (payment.value) for (const line of draft.value.lines) {
    line.source = line.fund = line.bank = line.amount = line.project = ''
  }
}
function changeSource(line: Line, id: string) {
  line.source = id
  const { source, purposes } = lineOptions(props.data, line, draft.value.currency)
  line.bank = line.fund = line.supplier = ''
  line.purpose = initial(purposes)
  line.project = value(source || {}, 'project_id')
  line.amount = source ? value(source, 'amount') : ''
}
function changeMaterial(line: Line, id: string) {
  const material = option(props.data.material, id)
  line.material = id
  line.unit = value(material || {}, 'inventory_unit_id')
  line.description = value(material || {}, 'name')
}
function add() {
  const line = newLine()
  if (payment.value) {
    line.method = initial(props.data.method)
    line.purpose = initial(lineOptions(props.data, line, draft.value.currency).purposes)
  }
  draft.value.lines.push(line)
}
</script>

<template>
  <MobileGlassCard v-if="!accountOnly">
    <view class="shipper-stack">
      <FinanceChoice v-if="kind !== 'receipt'" v-model="draft.type" field="document-type" label="单据类型" :options="choices(data.type)" required :disabled="disabled" />
      <FinanceChoice v-if="!payment" v-model="draft.party" field="party" :label="receivable ? '结算客户' : '结算供应商'" :options="parties" search-placeholder="搜索名称或编码" required :disabled="disabled" />
      <FinanceChoice v-model="draft.organization" field="organization" label="结算组织" :options="choices(data.organization, 'secondary')" required :disabled="disabled" />
      <MobileDateField v-model="draft.date" field="date" label="业务日期" required :clearable="false" :disabled="disabled" />
      <FinanceChoice :model-value="draft.currency" field="currency" label="币种" :options="choices(data.currency)" required :disabled="disabled" @update:model-value="changeCurrency" />
      <FinanceChoice v-if="receivable" v-model="draft.method" field="method" label="结算方式" :options="choices(data.method)" required :disabled="disabled" />
      <template v-if="kind === 'receipt'">
        <FinanceChoice v-model="draft.fund" field="account" label="收款账户" :options="funds" required :disabled="disabled" empty="该币种下无可用的收款账户。" />
        <MobileField v-model="draft.reference" field="bank-reference" label="银行流水号" placeholder="选填" :maxlength="100"
          :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'bank-reference')" />
      </template>
      <FinanceChoice v-if="bill && (terms.length || draft.term)" v-model="draft.term" field="term" :label="receivable ? '收款条件' : '付款条件'"
        :options="terms" :hint="selectionHint(terms, draft.term)" :disabled="disabled" />
      <template v-if="kind === 'payable'">
        <MobileDateField v-model="draft.due" field="due" label="付款到期日" :min="draft.date" required :disabled="disabled" />
        <MobileField v-model="draft.invoice" field="invoice" label="发票号码" placeholder="选填" :maxlength="200"
          :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'invoice')" />
      </template>
      <MobileField v-model="draft.reason" field="reason" :label="payment ? '付款事由' : '备注'" :required="payment"
        :placeholder="payment ? '填写付款用途' : '选填'" :maxlength="500" :disabled="disabled"
        :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'reason')" no-bottom-space />
    </view>
  </MobileGlassCard>
  <MobileGlassCard v-for="(line, index) in draft.lines" :key="index">
    <view class="shipper-stack">
      <view class="mobile-row mobile-row--static">
        <text class="mobile-row__body mobile-row__label">明细 {{ index + 1 }}</text>
        <MobileAction v-if="draft.lines.length > 1 && !accountOnly" tone="danger" variant="link" :aria-label="'移除明细 ' + (index + 1)"
          :disabled="disabled" @click="draft.lines.splice(index, 1)">移除明细</MobileAction>
      </view>
      <text v-if="accountOnly" class="shipper-copy">{{ accountLabels[index] }}</text>
      <template v-if="payment && !accountOnly">
        <FinanceChoice v-if="paymentMenus[index].sources.length || line.source" :model-value="line.source" :field="'source-' + index" label="关联应付单"
          :options="paymentMenus[index].sources" :hint="paymentMenus[index].maximum || selectionHint(paymentMenus[index].sources, line.source)"
          :disabled="disabled" @update:model-value="changeSource(line, $event)" />
        <FinanceChoice v-if="!line.source" v-model="line.supplier" :field="'supplier-' + index" label="供应商" :options="parties" search-placeholder="搜索名称或编码" required
          :disabled="disabled" @update:model-value="line.bank = ''" />
        <FinanceChoice v-model="line.purpose" :field="'purpose-' + index" label="付款用途" :options="paymentMenus[index].purposes" required :disabled="disabled" />
        <FinanceChoice v-model="line.method" :field="'method-' + index" label="结算方式" :options="choices(data.method)" required
          :disabled="disabled" @update:model-value="line.fund = ''; line.bank = ''" />
        <FinanceChoice v-if="paymentMenus[index].banks.length || line.bank" v-model="line.bank" :field="'bank-' + index"
          label="收款银行" :options="paymentMenus[index].banks" :hint="selectionHint(paymentMenus[index].banks, line.bank)" :disabled="disabled" />
      </template>
      <template v-if="payment">
        <FinanceChoice v-model="line.fund" :field="'fund-' + index" label="付款账户" :options="paymentMenus[index].funds"
          :required="paymentMenus[index].needsFund" :disabled="disabled || !line.method" empty="没有符合币种、账套和结算方式的账户。" />
        <MobileField v-if="kind === 'payment'" v-model="line.reference" :field="'reference-' + index" label="银行流水号" placeholder="选填" :maxlength="100"
          :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'reference-' + index)" />
      </template>
      <template v-if="!accountOnly">
        <template v-if="kind === 'payable'">
          <FinanceChoice :model-value="line.material" :field="'material-' + index" label="物料" :options="choices(data.material, 'secondary')"
            :required="standard" :disabled="disabled" @update:model-value="changeMaterial(line, $event)" />
          <FinanceChoice v-model="line.unit" :field="'unit-' + index" label="库存单位" :options="choices(data.unit)" required :disabled="disabled || !!line.material" />
          <MobileField v-model="line.quantity" :field="'quantity-' + index" label="数量" inputmode="decimal" :maxlength="17"
            required :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'quantity-' + index)" />
        </template>
        <MobileField v-model="line.description" :field="'description-' + index" :label="bill ? '物料或服务说明' : '明细备注'"
          :placeholder="bill ? '填写物料或服务内容' : '选填'" :maxlength="300" :required="bill" :disabled="disabled || !!line.material"
          :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'description-' + index)" />
        <FinanceChoice v-if="projects.length || line.project" v-model="line.project" :field="'project-' + index" label="归属项目"
          :options="projects" :hint="selectionHint(projects, line.project)" :disabled="disabled" />
        <FinanceChoice v-if="kind === 'payable'" v-model="line.tax" :field="'tax-' + index" label="税率" :options="choices(data.tax)" required :disabled="disabled" />
        <MobileField v-if="kind === 'receivable'" v-model="line.tax" :field="'tax-' + index" label="税率（%）" inputmode="decimal" placeholder="填写百分比" :maxlength="8"
          required :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'tax-' + index)" />
        <MobileField v-model="line.amount" :field="'amount-' + index" :label="(bill ? '价税合计' : '金额') + '（' + draft.currency + '）'" inputmode="decimal"
          placeholder="0.00" :maxlength="15" required :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'amount-' + index)" no-bottom-space />
      </template>
    </view>
  </MobileGlassCard>
  <MobileAction v-if="!accountOnly && draft.lines.length < (payment ? 200 : 500)" block variant="link"
    :disabled="disabled" @click="add">增加明细</MobileAction>
  <MobileGlassCard v-if="kind === 'payment' && !accountOnly">
    <MobileField v-model="draft.fee" field="fee" label="付款方手续费" inputmode="decimal" placeholder="0.00" :maxlength="15"
      :disabled="disabled" :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'fee')" no-bottom-space />
  </MobileGlassCard>
  <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
</template>
