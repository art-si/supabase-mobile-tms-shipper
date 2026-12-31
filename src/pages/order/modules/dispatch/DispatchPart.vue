<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileDateTimeField from '@mobile-core/components/MobileDateTimeField.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import { useAuthStore } from '@/stores/auth'
import { userMessage } from '@/api/supabase'
import { candidateKind, carrierAccounts } from '@/api/orders/dispatch'
import type { WorkbenchCargo } from '@/api/staff/staff'
import { basisFields, basisUnits, type Part, type Resource, type SplitBasis } from '@/utils/order/dispatch'
import DispatchResource from './DispatchResource.vue'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
type Option = { id: string; name: string }
const props = defineProps<{ tenant: string; index: number; split: boolean; removable: boolean; basis: SplitBasis;
  modes: Option[]; addresses: Option[]; cargo: WorkbenchCargo[] }>()
defineEmits<{ remove: [] }>()
const part = defineModel<Part>({ required: true })
const auth = useAuthStore()
const accounts = ref<Option[]>([]), accountError = ref('')
const field = computed(() => 'dispatch-part-' + part.value.key + '-')
let version = 0
watch(() => part.value.mode, () => {
  Object.assign(part.value, { carrier: null, driver: null, vehicle: null, account: '' })
})
function setVehicle(vehicle: Resource | null) {
  part.value.vehicle = vehicle
  if (!vehicle) return
  if (vehicle.primary_driver) part.value.driver = vehicle.primary_driver
  else if (part.value.driver?.carrier_id !== vehicle.carrier_id) part.value.driver = null
  if (part.value.mode === 'carrier' && vehicle.carrier) part.value.carrier = vehicle.carrier
}
function setDriver(driver: Resource | null) {
  part.value.driver = driver
  if (driver && part.value.vehicle?.carrier_id && driver.carrier_id !== part.value.vehicle.carrier_id) part.value.vehicle = null
  if (part.value.mode === 'carrier' && driver?.carrier) part.value.carrier = driver.carrier
}
function setCarrier(carrier: Resource | null) {
  part.value.carrier = carrier
  if (part.value.driver?.carrier_id && part.value.driver.carrier_id !== carrier?.id) part.value.driver = null
  if (part.value.vehicle?.carrier_id && part.value.vehicle.carrier_id !== carrier?.id) part.value.vehicle = null
}
async function loadAccounts() {
  const seq = ++version
  accounts.value = []
  accountError.value = ''
  const id = part.value.carrier?.id
  if (!id || part.value.mode !== 'carrier') return
  try {
    const items = await auth.authenticated(token => carrierAccounts(token, id))
    if (seq !== version) return
    accounts.value = items.map(item => ({ id: item.id, name: [item.invoice_title, item.bank_name].filter(Boolean).join(' · ') }))
    if (!part.value.account) part.value.account = items.find(item => item.is_default)?.id || ''
  } catch (cause) {
    if (seq === version) accountError.value = userMessage(cause, '开票账户暂时无法加载，可使用承运商默认账户。')
  }
}
watch(() => part.value.carrier?.id, (_id, previous) => {
  if (previous) part.value.account = ''
  void loadAccounts()
}, { immediate: true })
</script>
<template>
  <view class="card shipper-card shipper-stack">
    <view class="shipper-heading">
      <text class="section-title">{{ split ? '第 ' + (index + 1) + ' 批' : '配载安排' }}</text>
      <MobileAction v-if="removable" variant="link" :aria-label="'移除第 ' + (index + 1) + ' 批'" @click="$emit('remove')">移除此批</MobileAction>
    </view>
    <MobileField v-if="modes.length > 1" :field="field + 'mode'" label="调度对象" required>
      <MobileSelect v-model="part.mode" :field="field + 'mode'" label="调度对象" placeholder="选择调度对象"
        :clearable="false" :options="modes" />
    </MobileField>
    <DispatchResource v-if="part.mode === 'carrier'" :model-value="part.carrier" :field="field + 'carrier'" :tenant="tenant"
      label="承运商" kind="carrier" @update:model-value="setCarrier" />
    <MobileField v-if="accounts.length" :field="field + 'account'" label="承运商开票账户">
      <MobileSelect v-model="part.account" :field="field + 'account'" label="开票账户" placeholder="使用默认账户" :options="accounts" />
    </MobileField>
    <MobileAction v-if="accountError" variant="link" @click="loadAccounts">{{ accountError }} 重新加载</MobileAction>
    <DispatchResource :model-value="part.vehicle" :field="field + 'vehicle'" :tenant="tenant" :kind="candidateKind(part.mode, 'vehicle')"
      label="车辆" :required="part.mode === 'self_operated'" @update:model-value="setVehicle" />
    <DispatchResource :model-value="part.driver" :field="field + 'driver'" :tenant="tenant" :kind="candidateKind(part.mode, 'driver')"
      label="司机" :required="part.mode === 'individual_driver'" @update:model-value="setDriver" />
    <MobileDateTimeField v-model:date="part.departDate" v-model:time="part.departTime" :field="field + 'departure'" label="计划发车时间" required />
    <MobileDateTimeField v-model:date="part.arriveDate" v-model:time="part.arriveTime" :field="field + 'arrival'" label="计划到达时间" required />
    <template v-if="split">
      <MobileField v-if="addresses.length" :field="field + 'address'" label="本批送达地址">
        <MobileSelect v-model="part.address" :field="field + 'address'" label="本批送达地址" placeholder="沿用原单收货地址" :options="addresses" />
      </MobileField>
      <MobileField v-for="(item, i) in cargo" :key="i" v-model="part.amounts[i]" :field="field + 'cargo-' + i"
        :label="(item.cargo_name || '货物 ' + (i + 1)) + '分配量（' + basisUnits[basis] + '）'"
        :hint="'可分配 ' + (item[basisFields[basis]] || 0) + ' ' + basisUnits[basis]"
        placeholder="填写本批分配量" inputmode="decimal" />
    </template>
    <MobileField v-model="part.remark" :field="field + 'remark'" label="调度备注" placeholder="选填" />
  </view>
</template>

