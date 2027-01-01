<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileControlRow from '@mobile-core/components/MobileControlRow.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileCityPicker from '@mobile-core/components/MobileCityPicker.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileGlassDisclosure from '@mobile-core/components/MobileGlassDisclosure.vue'
import MobileMultiSelect from '@mobile-core/components/MobileMultiSelect.vue'
import type { Choice as Mode } from '@/api/directory/dictionary'
import { taxIncluded, type Line, type Choice, type Expense } from '@/utils/finance/expense'
import { cities, districts } from '../../../../utils/order/itinerary-places'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{
  kind: Expense; modes: Mode[]; items: Choice[]; applicants: Choice[]; projects: Choice[]
  applicant: string; saving: boolean; adjustPosition: boolean
  reloadApplicants: () => Promise<void>
  reloadItems: () => Promise<void>
  reloadProjects: () => Promise<void>
}>()
const emit = defineEmits<{ keyboard: [height: number, field: string] }>()
const line = defineModel<Line>({ required: true })
const itemLabel = computed(() => props.kind === 'repayment' ? '原借款明细' : '费用项目')
const memberLabel = computed(() => props.kind === 'loan' ? '借款人' : '报销人')
const travelers = computed(() => {
  // The multi-select searches its flat labels, including the organization.
  const people = props.applicants.map(({ id, name, secondaryLabel }) => ({
    id, name: secondaryLabel ? name + ' · ' + secondaryLabel : name
  }))
  return people.concat(line.value.travelers
    .filter(id => !props.applicants.some(person => person.id === id))
    .map(id => ({ id, name: '原出差人' })))
})
const primaryModes = computed(() => props.modes.filter(mode => !mode.disabled || mode.id === line.value.modes[0]))
const transfers = computed({
  get: () => line.value.modes.slice(1),
  set: (ids: string[]) => { line.value.modes = [...line.value.modes.slice(0, 1), ...ids] }
})
// Keep a discontinued transfer visible only until its owner unchecks it.
const extraModes = computed(() => props.modes.filter(mode => mode.id !== line.value.modes[0] &&
  (!mode.disabled || transfers.value.includes(mode.id))))
const transferHint = computed(() => extraModes.value.some(mode => mode.disabled) ? '请点按已停用的换乘方式取消选择。' : '')
function changeMode(id: string) {
  line.value.modes = [id, ...line.value.modes.slice(1).filter(mode => mode !== id)]
}
const expanded = ref(!!line.value.project || !!line.value.note || !!line.value.employee && line.value.employee !== props.applicant
  || line.value.modes.length > 1 || line.value.travelers.length > 1
  || !!line.value.travelers[0] && line.value.travelers[0] !== props.applicant)
watch([() => line.value.amount, () => line.value.taxRate], () => {
  if (props.kind === 'reimbursement') line.value.tax = taxIncluded(line.value)
})
</script>

<template>
  <view class="shipper-stack">
    <MobileField field="item" :label="itemLabel" required>
      <MobileSelect v-model="line.item" field="item" :label="itemLabel" :options="items" :placeholder="'选择' + itemLabel"
        :reload-options="kind === 'repayment' ? undefined : reloadItems"
        :empty-label="kind === 'repayment' ? '请先选择关联借款。' : '暂无可用费用项目，请联系财务。'" :disabled="saving" />
    </MobileField>
    <MobileField v-model="line.amount" field="amount" :label="kind === 'reimbursement' ? '含税金额（元）' : '金额（元）'" inputmode="decimal"
      :maxlength="15" placeholder="0.00" required :disabled="saving" :adjust-position="adjustPosition" @keyboard="emit('keyboard', $event, 'amount')" />
    <template v-if="kind === 'travel'">
      <MobileField field="departure" label="出发地" required>
        <MobileCityPicker v-model="line.from" field="departure" label="出发地" depth="district" :cities="cities" :districts="districts" :disabled="saving" />
      </MobileField>
      <MobileField field="destination" label="目的地" required>
        <MobileCityPicker v-model="line.to" field="destination" label="目的地" depth="district" :cities="cities" :districts="districts" :disabled="saving" />
      </MobileField>
      <MobileField field="transport" label="交通工具" required>
        <MobileSelect :model-value="line.modes[0]" field="transport" label="交通工具" :options="primaryModes" placeholder="选择交通工具"
          :clearable="false" :disabled="saving" @update:model-value="changeMode" />
      </MobileField>
      <MobileDateField v-model="line.start" field="start" label="出发日期" required :disabled="saving" />
      <MobileDateField v-model="line.end" field="end" label="结束日期" :min="line.start" required :disabled="saving" no-bottom-space />
    </template>
    <template v-if="kind === 'reimbursement'">
      <MobileDateField v-model="line.occurred" field="occurred" label="费用发生日期" required :disabled="saving" />
      <MobileField v-model="line.invoice" field="invoice" label="发票号码" placeholder="选填" :maxlength="100" :disabled="saving"
        :adjust-position="adjustPosition" @keyboard="emit('keyboard', $event, 'invoice')" />
      <MobileControlRow :field-basis="118" :action-basis="118" :field-grow="1" :action-grow="1">
        <MobileField v-model="line.taxRate" field="tax-rate" label="税率（%）" inputmode="decimal" :maxlength="6"
          :disabled="saving" :adjust-position="adjustPosition" @keyboard="emit('keyboard', $event, 'tax-rate')" no-bottom-space />
        <template #action>
          <MobileField v-model="line.tax" field="tax" label="税额（元）" inputmode="decimal" :maxlength="15"
            :disabled="saving" :adjust-position="adjustPosition" @keyboard="emit('keyboard', $event, 'tax')" no-bottom-space />
        </template>
      </MobileControlRow>
      <text class="shipper-copy">按含税金额自动计算税额，可按发票调整。</text>
    </template>
    <MobileField v-if="kind === 'repayment'" v-model="line.note" field="line-note" label="明细备注" placeholder="选填"
      :disabled="saving" :adjust-position="adjustPosition" :maxlength="300" @keyboard="emit('keyboard', $event, 'line-note')" no-bottom-space />
    <MobileGlassDisclosure v-else v-model="expanded" :disabled="saving"
      :title="expanded ? '收起补充信息' : kind === 'travel' ? '项目、同行人和备注' : kind === 'loan' ? '项目、借款人和用途' : '项目、报销人和备注'">
      <MobileField field="project" label="分摊项目">
        <MobileSelect v-model="line.project" field="project" label="分摊项目" :options="projects" :disabled="saving"
          :reload-options="projects.length ? reloadProjects : undefined"
          placeholder="选择项目" empty-label="暂无可选项目" />
      </MobileField>
      <template v-if="kind === 'travel'">
        <MobileField field="other-mode" label="换乘交通工具" :hint="transferHint">
          <MobileMultiSelect v-model="transfers" field="other-mode" label="换乘交通工具" :options="extraModes" :disabled="saving || !line.modes[0]" />
        </MobileField>
        <MobileField v-if="travelers.length > 1 || line.travelers.length" field="traveler" label="出差人" hint="未指定时使用申请人">
          <MobileMultiSelect v-model="line.travelers" field="traveler" label="出差人" :options="travelers"
            :reload-options="reloadApplicants" :disabled="saving" />
        </MobileField>
        <text v-else class="shipper-copy">出差人同申请人</text>
      </template>
      <MobileField v-else field="employee" :label="memberLabel">
        <MobileSelect v-model="line.employee" field="employee" :label="memberLabel" :options="applicants"
          placeholder="同申请人" :reload-options="reloadApplicants" :disabled="saving" />
      </MobileField>
      <MobileField v-model="line.note" field="line-note" :label="kind === 'loan' ? '借款用途' : '明细备注'"
        :placeholder="kind === 'loan' ? '默认同单据事由' : '选填'" :disabled="saving" :adjust-position="adjustPosition" :maxlength="300"
        @keyboard="emit('keyboard', $event, 'line-note')" no-bottom-space />
    </MobileGlassDisclosure>
  </view>
</template>
