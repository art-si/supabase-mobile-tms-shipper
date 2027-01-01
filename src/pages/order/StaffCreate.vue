<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import { onBackPress, onLoad, onUnload } from '@dcloudio/uni-app'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileStageProgress from '@mobile-core/components/MobileStageProgress.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileNumberField from '@mobile-core/components/MobileNumberField.vue'
import MobileDateTimeField from '@mobile-core/components/MobileDateTimeField.vue'
import MobileGlassDisclosure from '@mobile-core/components/MobileGlassDisclosure.vue'
import MobileCheckbox from '@mobile-core/components/MobileCheckbox.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { revealControl } from '@mobile-core/form-focus'
import { useFormSteps } from '@mobile-core/form-steps'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { orderSession, bookingMessage, UnconfirmedOrder, orderOptions, vehicles } from '@/api/orders/staff-booking'
import {
  draftOrder, initFields, sides, cargo, issues, writePayload, cargoTotals, setCustomer, stationName, choice,
  changeAddress, addContractLines, changeContract, contractFreight, hasUnpricedCargo, lineFreight, orderFields,
  type ContractLine, type Customer, type OrderContract, type Options, type Vehicle, type Side,
} from '@/utils/order/staff-booking'
import CustomerPicker from './modules/staff/StaffCustomerPicker.vue'
import StaffContractPicker from './modules/staff/StaffContractPicker.vue'

const { theme, themeName } = usePageTheme()
const auth = useAuthStore()
auth.hydrate()
const canCreateOrder = computed(() => auth.staff && auth.permits('open'))
const steps = ['收发信息', '货物运输', '费用核对']
const transport = orderFields.filter(item => item[0] !== 'payment')
const form = reactive(draftOrder())
const cargoSummary = computed(() => form.lines.map(item => item.name.trim()).join('、'))
const session = orderSession()
const busy = ref(false)
const saving = ref(false)
const options = ref<Options>()
const profiles = ref<Vehicle[]>([])
const vehicleError = ref('')
const customerSide = ref<Side>('shipping')
const picking = ref(false)
const contractOpen = ref(false), contractMode = ref<'contracts' | 'lines'>('contracts')
const contractKeys = computed(() => form.lines.flatMap(row => row.source ? [row.source.id] : []))
const contractAmount = computed(() => contractFreight(form.lines))
const unpriced = computed(() => hasUnpricedCargo(form.lines))
const removalOpen = ref(false)
const removal = ref<{ kind: 'contract' } | { kind: 'customer'; customer?: Customer }>({ kind: 'contract' })
const done = ref<{ id: string; orderNo: string }>()
const uncertain = ref(false)
const exitDialog = ref(false)
const confirm = ref(false)
const planning = ref(false)
const planFields = ref<InstanceType<typeof MobileGlassDisclosure>>()
const { step, errors, message, go, revalidate, advance } = useFormSteps<Options>(steps, {
  locked: () => saving.value,
  validate: (index, data) => issues(index, form, data, profiles.value),
  expand(invalid) {
    if (invalid.departure || invalid.arrival) planning.value = true
  },
  reveal(field) {
    if ((field === 'departure' || field === 'arrival') && planFields.value) {
      void planFields.value.revealField(field)
    } else {
      void revealControl(field)
    }
  },
})
const showDock = computed(() => canCreateOrder.value && !busy.value && Boolean(options.value) && !done.value && !uncertain.value)
const totals = computed(() => cargoTotals(form.lines))
let nextLine = 1
const nextCargoId = () => ++nextLine
watch(() => form.shipping.customer?.id, () => {
  contractOpen.value = false
  changeContract(form, null, nextCargoId)
}, { flush: 'sync' })
watch(contractAmount, (amount, previous) => {
  if (amount !== null) form.freight = amount.toFixed(2)
  else if (previous !== null) form.freight = ''
}, { flush: 'sync' })
function applyContract(contract: OrderContract, rows: ContractLine[]) {
  if (!contractOpen.value || contract.customerId !== form.shipping.customer?.id) return
  changeContract(form, contract, nextCargoId)
  addContractLines(form, rows, nextCargoId)
}
function openContract(mode: 'contracts' | 'lines') {
  contractMode.value = mode
  contractOpen.value = true
}
function clearContract() {
  if (contractKeys.value.length) {
    removal.value = { kind: 'contract' }
    removalOpen.value = true
    return
  }
  changeContract(form, null, nextCargoId)
  // #ifdef H5
  void revealControl('booking-contract')
  // #endif
}
let alive = true
let dirty = false
let loadingVehicles = false
watch(form, () => {
  if (!options.value) return
  dirty = true
  revalidate(options.value)
}, { deep: true, flush: 'sync' })
watch(() => form.fields.load, type => {
  if (type === 'ftl' && !profiles.value.length) void loadVehicles()
  else if (type !== 'ftl') form.vehicle = ''
})
async function loadVehicles() {
  if (loadingVehicles || !options.value) return
  loadingVehicles = true
  vehicleError.value = ''
  try { profiles.value = await vehicles(session, options.value.tenant) }
  catch (e) { vehicleError.value = bookingMessage(e) }
  finally { loadingVehicles = false }
}
async function load() {
  if (busy.value || !auth.guard() || !auth.staff) return
  busy.value = true
  message.value = ''
  try {
    if (!(await auth.checkWorkspaceAccess('open'))) return
    const data = await orderOptions(session)
    if (!alive) return
    initFields(form, data)
    options.value = data
  } catch (e) { message.value = bookingMessage(e) }
  finally { busy.value = false }
}
onLoad(load)
onUnload(() => { alive = false })
// #ifdef H5
function focusCustomer(side: Side) {
  document.getElementById(side + '-customer')?.focus({ preventScroll: true })
}
// #endif
function findCustomer(side: Side) {
  customerSide.value = side
  // #ifdef H5
  // Touch activation may leave the browser focused on the previous field.
  focusCustomer(side)
  // #endif
  picking.value = true
}
function chooseCustomer(side: Side, customer?: Customer) {
  if (side === 'shipping' && form.contract && customer?.id !== form.shipping.customer?.id) {
    removal.value = { kind: 'customer', customer }
    removalOpen.value = true
    return
  }
  setCustomer(form[side], customer)
  // #ifdef H5
  if (!customer) void nextTick(() => focusCustomer(side))
  // #endif
}
function confirmRemoval() {
  if (removal.value.kind === 'customer') setCustomer(form.shipping, removal.value.customer)
  else changeContract(form, null, nextCargoId)
}
function removeCargo(index: number) {
  if (form.lines.length === 1) {
    if (!form.lines[0].source) return
    form.lines = [cargo(nextCargoId())]
  } else form.lines.splice(index, 1)
  // #ifdef H5
  const next = form.lines[index]
  void revealControl(next ? 'cargo-' + next.id + '-heading' : 'booking-add-cargo')
  // #endif
}
function next() {
  if (!options.value || uncertain.value || done.value) return
  if (advance(options.value)) confirm.value = true
}
async function save() {
  if (!canCreateOrder.value || saving.value || !options.value || uncertain.value || done.value) return
  const data = options.value
  saving.value = true
  message.value = ''
  try {
    const saved = await session.save(data.tenant, writePayload(form, data, profiles.value), form.contract?.id || null)
    if (alive) done.value = saved
  } catch (e) {
    uncertain.value = e instanceof UnconfirmedOrder
    message.value = bookingMessage(e)
  } finally {
    saving.value = false
    confirm.value = false
  }
}
function leave() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else uni.reLaunch({ url: '/pages/home/index' })
}
async function back() {
  if (!saving.value && !confirm.value) {
    if (contractOpen.value) contractOpen.value = false
    else if (picking.value) picking.value = false
    else if (done.value || uncertain.value || !canCreateOrder.value) leave()
    else if (step.value > 0) go(step.value - 1)
    else if (dirty) exitDialog.value = true
    else leave()
  }
  return false
}
onBackPress(event => {
  if (event.from === 'navigateBack') return false
  if (confirm.value || exitDialog.value || removalOpen.value || picking.value || contractOpen.value) return false
  void back()
  return true
})
function viewOrders() {
  if (!auth.permits('pending')) return
  const url = done.value ? '/pages/order/Dispatch?mode=pending&id=' + encodeURIComponent(done.value.id) : '/pages/order/index?mode=pending'
  uni.redirectTo({ url })
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form mobile-page', themeName, showDock ? 'mobile-workspace--sticky-dock' : '']">
    <MobileTopBar title="发货开单" capsule="always" show-back :confirm-back="back" />
    <view class="shipper-content booking" :class="{ 'shipper-content--docked': showDock }" role="main">
      <MobilePageSkeleton v-if="busy" label="正在加载开单资料…" />
      <MobileLoadError v-else-if="!options && message" title="开单资料加载失败" :message="message" retry-text="重新加载" @retry="load" />
      <MobileEmptyState v-else-if="!canCreateOrder" icon="lock" title="暂时无法开单"
        description="当前账号没有发货开单权限。" show-actions>
        <MobileAction variant="link" @click="leave">返回</MobileAction>
      </MobileEmptyState>
      <view v-else-if="done || uncertain" class="booking-group mobile-card-surface" role="status">
        <text class="headline">{{ done ? '开单成功' : '请先核对订单' }}</text>
        <text v-if="done?.orderNo" class="summary">{{ done.orderNo }}</text>
        <text class="caption">{{ done ? '等待配载派车，派单后指定司机可接单。' : message }}</text>
        <MobileAction v-if="auth.permits('pending')" tone="primary" block @click="viewOrders">查看待配载运单</MobileAction>
        <MobileAction block variant="link" @click="leave">返回</MobileAction>
      </view>
      <template v-else-if="options">
        <MobileStageProgress label="开单进度" :steps="steps" :current="step" />
        <template v-if="step === 0">
          <view v-for="side in sides" :key="side.key" class="booking-group mobile-card-surface">
            <view class="row">
              <text class="headline" role="heading" aria-level="2">{{ side.label }}信息</text>
              <MobileAction :id="side.key + '-customer'" variant="link" aria-haspopup="dialog"
                :aria-expanded="picking && customerSide === side.key" :aria-label="'选择' + side.label + '客户'" @click="findCustomer(side.key)">
                {{ form[side.key].customer ? '更换客户' : '选择客户' }}
              </MobileAction>
            </view>
            <view v-if="form[side.key].customer" class="row selected">
              <text class="summary selected-name">{{ form[side.key].customer?.name }}</text>
              <MobileAction variant="link" :aria-label="'清除' + side.label + '客户'" @click="chooseCustomer(side.key)">清除</MobileAction>
            </view>
            <MobileField :field="side.key + '-station'" :label="side.label + '站点'" :error="errors[side.key + '-station']" no-bottom-space required>
              <MobileSelect v-model="form[side.key].station" :field="side.key + '-station'" :options="options[side.key]"
                :label="side.label + '站点'" placeholder="请选择站点" />
            </MobileField>
            <view class="shipper-contact-fields">
              <MobileField class="mobile-form-pair__full shipper-contact-name" v-model="form[side.key].contact" :field="side.key + '-name'" label="联系人" :input-label="side.label + '联系人'"
                placeholder="姓名" :maxlength="60" :error="errors[side.key + '-name']" no-bottom-space required />
              <MobileField class="mobile-form-pair__full" v-model="form[side.key].phone" :field="side.key + '-phone'" label="联系电话" :input-label="side.label + '联系电话'"
                placeholder="手机或座机" inputmode="tel" :maxlength="24" :error="errors[side.key + '-phone']" no-bottom-space required />
            </view>
            <MobileField :model-value="form[side.key].address" @update:model-value="changeAddress(form[side.key],$event)"
              :field="side.key + '-address'" label="详细地址" :input-label="side.label + '详细地址'"
              placeholder="省市区、街道及门牌号" :maxlength="250" :error="errors[side.key + '-address']" no-bottom-space required />
            <view class="fields">
              <MobileField class="mobile-form-pair__cell" v-model="form[side.key].longitude" :field="side.key + '-longitude'" label="经度"
                :input-label="side.label + '地经度'" :error="errors[side.key + '-longitude']" placeholder="−180 至 180" no-bottom-space />
              <MobileField class="mobile-form-pair__cell" v-model="form[side.key].latitude" :field="side.key + '-latitude'" label="纬度"
                :input-label="side.label + '地纬度'" :error="errors[side.key + '-latitude']" placeholder="−90 至 90" no-bottom-space />
            </view>
            <text class="mobile-row__detail">高德地图坐标可在派车前补齐。现在填写时，收发两地的经纬度需填全。</text>
          </view>
        </template>

        <template v-else-if="step === 1">
          <view v-if="form.shipping.customer" class="booking-group mobile-card-surface">
            <view class="row">
              <text class="headline" role="heading" aria-level="2">运输合同</text>
              <MobileAction id="booking-contract" variant="link" @click="openContract('contracts')">{{ form.contract ? '更换合同' : '关联合同' }}</MobileAction>
            </view>
            <template v-if="form.contract">
              <text class="summary">{{ form.contract.name }}</text><text class="caption">{{ form.contract.number }}</text>
              <view class="row">
                <MobileAction id="booking-contract-lines" variant="link" @click="openContract('lines')">选择合同货物</MobileAction>
                <MobileAction variant="link" @click="clearContract">清除合同</MobileAction>
              </view>
            </template>
          </view>
          <view v-for="(line, i) in form.lines" :key="line.id" class="booking-group mobile-card-surface">
            <view class="row">
              <text :id="'cargo-' + line.id + '-heading'" class="headline" role="heading" aria-level="2" tabindex="-1">货物 {{ i + 1 }}</text>
              <MobileAction v-if="form.lines.length > 1 || line.source" variant="link" tone="danger" :aria-label="'移除货物' + (i + 1)"
                @click="removeCargo(i)">移除</MobileAction>
            </view>
            <text v-if="line.source" class="summary">{{ line.name }}</text>
            <text v-if="line.source" class="caption">{{ line.source.unitPrice === null ? '合同单价未提供' : '合同单价 ¥' + line.source.unitPrice }}{{ line.unit ? ' / ' + line.unit : '' }}</text>
            <MobileField v-else v-model="line.name" :field="'cargo-' + line.id + '-name'" label="货物名称" placeholder="请输入货物名称"
              required :maxlength="80" :error="errors['cargo-' + line.id + '-name']" />
            <MobileNumberField v-model="line.quantity" :field="'cargo-' + line.id + '-quantity'" label="数量"
              required :min="1" :max="1000000" placeholder="请输入数量" :error="errors['cargo-' + line.id + '-quantity']" />
            <text v-if="line.source && lineFreight(line) !== null" class="caption">本项运费 ¥{{ lineFreight(line)?.toFixed(2) }}</text>
            <MobileField v-if="!line.source && options.units.length" :field="'cargo-' + line.id + '-unit'" label="计量单位">
              <MobileSelect v-model="line.unit" :field="'cargo-' + line.id + '-unit'" :options="options.units" label="计量单位" placeholder="请选择" />
            </MobileField>
            <MobileField v-else-if="!line.source" v-model="line.unit" :field="'cargo-' + line.id + '-unit'" label="计量单位" :maxlength="20" placeholder="如：件、箱" />
            <view class="fields">
              <MobileField class="mobile-form-pair__cell" v-model="line.weight" :field="'cargo-' + line.id + '-weight'" label="重量（kg）" inputmode="decimal" placeholder="选填"
                :error="errors['cargo-' + line.id + '-weight']" no-bottom-space />
              <MobileField class="mobile-form-pair__cell" v-model="line.volume" :field="'cargo-' + line.id + '-volume'" label="体积（m³）" inputmode="decimal" placeholder="选填"
                :error="errors['cargo-' + line.id + '-volume']" no-bottom-space />
            </view>
          </view>
          <MobileAction id="booking-add-cargo" variant="link" @click="form.lines.push(cargo(++nextLine))">添加货物</MobileAction>
          <view class="booking-group mobile-card-surface">
            <text class="headline" role="heading" aria-level="2">运输要求</text>
            <view class="fields">
              <MobileField class="mobile-form-pair__cell" v-for="item in transport" :key="item[0]" :field="item[0]" :label="item[1]" :error="errors[item[0]]" required>
                <MobileSelect v-model="form.fields[item[0]]" :field="item[0]" :options="options[item[0]]" :label="item[1]" placeholder="请选择" />
              </MobileField>
            </view>
            <template v-if="form.fields.load === 'ftl'">
              <MobileLoadError v-if="vehicleError" title="无法加载车型" :message="vehicleError" @retry="loadVehicles" />
              <MobileField field="vehicle" label="车型规格" required :error="errors.vehicle">
                <MobileSelect v-model="form.vehicle" field="vehicle" :options="profiles" label="车型规格" placeholder="请选择车型" />
              </MobileField>
              <MobileNumberField v-model="form.trucks" field="trucks" label="整车数量" :min="1" :max="10" :error="errors.trucks" required />
            </template>
            <view v-if="form.fields.category === 'temperature'" class="fields">
              <MobileField class="mobile-form-pair__cell" v-model="form.low" field="low" label="下限（℃）" placeholder="最低温度" required :error="errors.low" />
              <MobileField class="mobile-form-pair__cell" v-model="form.high" field="high" label="上限（℃）" placeholder="最高温度" required :error="errors.high" />
            </view>
            <MobileCheckbox v-model="form.allowConsolidation" aria-label="允许合单配载" shape="square">
              <text class="summary">允许合单配载</text>
            </MobileCheckbox>
            <MobileGlassDisclosure ref="planFields" v-model="planning" :title="planning ? '收起计划时间' : '设置计划时间'">
              <MobileDateTimeField v-model:date="form.departure.day" v-model:time="form.departure.time" field="departure" label="发货时间" :error="errors.departure" />
              <MobileDateTimeField v-model:date="form.arrival.day" v-model:time="form.arrival.time" field="arrival" label="到货时间" :error="errors.arrival" />
            </MobileGlassDisclosure>
          </view>
        </template>

        <template v-else>
          <view class="booking-group review mobile-card-surface">
            <text class="headline" role="heading" aria-level="2">{{ stationName(form, options, 'shipping') }} → {{ stationName(form, options, 'receiving') }}</text>
            <text v-for="side in sides" :key="side.key" class="caption">
              {{ side.label }} · {{ form[side.key].customer?.name || form[side.key].contact }} · {{ form[side.key].address }}
            </text>
            <text class="summary">{{ cargoSummary }}</text>
            <text v-if="form.contract" class="caption">合同 {{ form.contract.number }} · {{ form.contract.name }}</text>
            <text v-if="form.allowConsolidation" class="caption">允许与同线路运单合单配载</text>
            <text class="caption">总数量 {{ totals.quantity }} · {{ totals.weight }} kg · {{ totals.volume }} m³</text>
            <text class="caption">{{ choice(options.load, form.fields.load) }} · {{ choice(options.billing, form.fields.billing) }} · {{ choice(options.delivery, form.fields.delivery) }}</text>
          </view>
          <view class="booking-group mobile-card-surface">
            <text class="headline" role="heading" aria-level="2">费用与结算</text>
            <MobileField v-if="options.manual" v-model="form.orderNo" field="order-no" label="运单号" placeholder="请输入运单号" required :error="errors['order-no']" />
            <MobileField field="payment" label="付款方式" :error="errors.payment" required>
              <MobileSelect v-model="form.fields.payment" :options="options.payment" field="payment" label="付款方式" placeholder="请选择" />
            </MobileField>
            <MobileField v-model="form.freight" field="freight" label="运费（元）" inputmode="decimal" :required="unpriced" :placeholder="unpriced ? '请填写运费' : '0.00'"
              :hint="contractAmount !== null ? '已按合同单价及本次数量带入，可按业务核对调整。' : unpriced ? '合同单价不完整，请核对运费。免运费请填 0。' : undefined"
              :error="errors.freight" />
            <MobileField v-model="form.remark" field="remark" label="订单备注" :maxlength="500" placeholder="如装卸和交接要求" no-bottom-space />
          </view>
        </template>
      </template>
    </view>
    <view v-if="showDock" class="mobile-dock mobile-dock--sticky booking-dock" role="region" aria-label="开单操作">
      <text v-if="message" class="mobile-dock__note mobile-dock__note--error" role="alert">{{ message }}</text>
      <view class="row controls">
        <MobileAction v-if="step" variant="link" :disabled="saving" @click="go(step - 1)">上一步</MobileAction>
        <MobileAction class="advance" block tone="primary" :disabled="saving" @click="next">{{ step === steps.length - 1 ? '提交开单' : '下一步' }}</MobileAction>
      </view>
    </view>
    <template #overlay>
      <CustomerPicker v-if="options" v-model="picking" :tenant="options.tenant" :side="customerSide"
        @pick="chooseCustomer(customerSide, $event)" />
      <StaffContractPicker v-if="options && form.shipping.customer" v-model="contractOpen" :mode="contractMode" :tenant="options.tenant"
        :customer="form.shipping.customer.id" :contract="form.contract" :used="contractKeys"
        @apply="applyContract" />
      <MobileConfirmDialog v-model="removalOpen" :title="removal.kind === 'contract' ? '清除运输合同？' : removal.customer ? '更换发货客户？' : '清除发货客户？'"
        :message="contractKeys.length ? '将解除合同，移除合同中的 ' + contractKeys.length + ' 项货物并清空运费。手动添加的货物会保留。' : '同时解除关联的运输合同。'"
        :confirm-text="removal.kind === 'customer' && removal.customer ? '更换' : '清除'" @confirm="confirmRemoval" />
      <MobileConfirmDialog v-model="confirm" title="确认创建运输订单？" :message="'共 ' + form.lines.length + ' 项货物，运费 ¥' + Number(form.freight).toFixed(2) + '。提交后进入待配载。'"
        :busy="saving" :destructive="false" keep-open-on-confirm confirm-text="确认开单" @confirm="save" />
      <MobileConfirmDialog v-model="exitDialog" title="离开发货开单？" message="未提交的开单信息将丢失。" confirm-text="离开" @confirm="leave" />
    </template>
  </MobileWorkspace>
</template>

<style scoped lang="scss">
@use "@mobile-core/styles/form.scss" as form-layout;
.booking { gap: var(--mobile-space-3); overflow-wrap: anywhere; }
.booking-group {
  display: flex; flex-direction: column; min-width: 0; gap: var(--mobile-space-3); padding: var(--mobile-space-4);
  /* #ifndef APP && VUE3-VAPOR */
  border: 1px solid var(--mobile-workspace-line); border-radius: var(--mobile-workspace-card-radius);
  background: var(--mobile-workspace-surface);
  /* #endif */
}
.row { display: flex; flex-direction: row; align-items: center; justify-content: space-between; gap: var(--mobile-space-2); }
.row .headline { margin: 0; }
.headline, .summary { font-size: var(--mobile-type-action); font-weight: var(--mobile-font-semibold); line-height: 1.5; }
.caption { font-size: var(--mobile-type-label); line-height: 1.5; color: var(--mobile-workspace-muted); }

.review { gap: var(--mobile-space-2); }
.selected {
  padding-inline: var(--mobile-space-3);
  border-radius: var(--tms-control-radius);
  background: var(--tms-surface-soft);
}
.selected-name { min-width: 0; }
.fields {
  @include form-layout.field-grid(2, 132px);
}
@include form-layout.native-field-grid-cells;
.booking-dock { --tms-material-regular: var(--mobile-workspace-surface); }
/* #ifdef H5 */
.row:not(.controls) { flex-wrap: wrap; }
.booking-group .headline, .booking-group .caption, .booking-group .summary { overflow-wrap: anywhere; }
.selected-name { flex: 1 1 8em; }
@supports (background-color: color-mix(in srgb, white, transparent)) {
  .booking-dock { --tms-material-regular: color-mix(in srgb, var(--mobile-workspace-surface) 92%, transparent); }
}
@media (prefers-reduced-transparency: reduce), (forced-colors: active) {
  .booking-dock { --tms-material-regular: var(--mobile-workspace-surface); backdrop-filter: none; }
}
/* #endif */
.controls { gap: var(--mobile-space-4); }
.controls .advance { flex: 1; min-width: 0; }

</style>
