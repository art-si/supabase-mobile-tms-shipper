<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileEvidence from '@mobile-core/components/MobileEvidence.vue'
import MobileRoute from '@mobile-core/components/MobileRoute.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import { createLatestRequest } from '@mobile-core/latest-request'
// #ifdef H5
import { revealControl } from '@mobile-core/form-focus'
// #endif
import { useAuthStore } from '@/stores/auth'
import { usePageTheme } from '@/composables/usePageTheme'
import { fetchWorkbench, rpc, type WorkbenchCargo, type WorkbenchMode, type WorkbenchRow } from '@/api/staff/staff'
import { stops, stopCoordinates } from '@/utils/order/transport'
import { advisories, executionRecord, executionSources, receivingAddresses, submitDispatch, type DispatchWarning, type ExecutionRecord, type ExecutionSource } from '@/api/orders/dispatch'
import { attachmentImages } from '@/utils/order/business'
import { dictionaryOptions, type Choice } from '@/api/directory/dictionary'
import { ApiError, userMessage } from '@/api/supabase'
import { availableCargo, canMerge, dispatchPlan, newPart, permission, planError, planLabels,
  type Operator, type Part, type PlanKind, type SplitBasis } from '@/utils/order/dispatch'
import { formatTime } from '@/utils/orders'
import TmsStatusTag from '@/components/business/layout/TmsStatusTag/index.vue'
import DispatchPart from './modules/dispatch/DispatchPart.vue'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const requests = createLatestRequest()
const ids = ref<string[]>([]), mode = ref<WorkbenchMode>('pending')
const kind = ref<PlanKind | ''>('')
const groupAction = ref<'batch' | 'merge' | ''>('')
const rows = ref<WorkbenchRow[]>([]), sources = ref<ExecutionSource[]>([])
const execution = ref<ExecutionRecord>()
const receiptImages = computed(() => attachmentImages(execution.value?.receipt_urls))
const signatureImages = computed(() => attachmentImages(execution.value?.signature_urls))
const first = computed(() => rows.value[0])
const locationId = ref('')
const locationValues = ref<Record<string,string>>({})
const locationMissing = (row:WorkbenchRow) => ['edit','read'].includes(row.field_access?.routeCoordinates || '') &&
  stops.some(field => row[field.key] == null)
const mayLocate = (row:WorkbenchRow) => row.field_access?.routeCoordinates === 'edit' && auth.permits('waybillList') &&
  auth.staffButtons.includes('TmsOrderList:Edit') && row.dispatch_status !== 'partial'
function editLocation(row:WorkbenchRow) {
  if (working.value || reviewing.value || locationId.value || !mayLocate(row)) return
  locationId.value = row.id
  locationValues.value = Object.fromEntries(stops.map(field => [field.key,String(row[field.key] ?? '')]))
  formError.value = ''
}
async function saveLocation(row:WorkbenchRow) {
  if (working.value || locationId.value !== row.id || !mayLocate(row)) return
  const coords = stopCoordinates(locationValues.value)
  if (!coords) { formError.value = '请填写完整经纬度，经度范围 ±180，纬度范围 ±90。'; return }
  const current = requests.snapshot()
  pendingAction.value = 'location'
  try {
    if (!await auth.checkWorkspaceAccess('waybillList') || !current() || !mayLocate(row)) throw new ApiError(403,'')
    await auth.authenticated(token => rpc(token,'tms_update_order_secure',{p_id:row.id,p_action:'edit',p_payload:coords}),{retryUnauthorized:false})
    if (!current()) return
    Object.assign(row,coords)
    locationId.value = formError.value = ''
  } catch (cause) {
    if (current()) formError.value = userMessage(cause,'未能确认位置是否保存，请刷新核对后重试。')
  } finally { if (current()) pendingAction.value = '' }
}
const modes = ref<Choice[]>([]), bases = ref<Choice[]>([]), basis = ref<SplitBasis>('quantity')
const addresses = ref<{ id: string; name: string }[]>([])
const addressNotice = ref('')
const parts = ref<Part[]>([])
const busy = ref(false), error = ref(''), formError = ref(''), unavailable = ref('')
const pendingAction = ref<PlanKind | 'location' | 'review' | 'submit' | ''>('')
const working = computed(() => pendingAction.value !== '')
const reviewing = ref(false), unknown = ref(false)
const leaveOpen = ref(false)
let resolveLeave: ((allowed: boolean) => void) | undefined
let initialPlan = ''
function draftPlan() { return JSON.stringify([basis.value, parts.value]) }
function settleLeave(allowed: boolean) {
  resolveLeave?.(allowed)
  resolveLeave = undefined
}
function returnToEdit() {
  reviewing.value = false
  formError.value = ''
}
async function confirmBack() {
  if (working.value || leaveOpen.value) return false
  if (result.value || unknown.value) return true
  if (reviewing.value) {
    returnToEdit()
    return false
  }
  const row = rows.value.find(item => item.id === locationId.value)
  const changedLocation = row && stops.some(field => String(row[field.key] ?? '') !== locationValues.value[field.key])
  if (!changedLocation && (!kind.value || initialPlan === draftPlan())) return true
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
}
const result = ref<Awaited<ReturnType<typeof submitDispatch>> | null>(null)
const warnings = ref<DispatchWarning[]>([])
const title = computed(() => result.value ? '配载结果' : reviewing.value ? '确认配载' : kind.value ? planLabels[kind.value] : mode.value === 'pending' ? '原始运输单' : '执行运单')
const canSingle = computed(() => first.value?.dispatch_status === 'pending' && auth.permits('dispatch'))
const canSplit = computed(() => !!first.value && ['pending', 'partial'].includes(first.value.dispatch_status || '') && auth.permits('split'))
const canEdit = computed(() => !busy.value && !working.value && !unknown.value && !result.value)
const minParts = computed(() => kind.value === 'split' && first.value?.dispatch_status !== 'partial' ? 2 : 1)
let nextKey = 0, route = ''
const acceptedModes = new Set(['carrier', 'self_operated', 'individual_driver'])
const acceptedBases = new Set(['quantity', 'weight', 'volume'])
function origin(row: WorkbenchRow) { return row.origin_station || row.origin_city || '发货地待确认' }
function destination(row: WorkbenchRow) { return row.destination_station || row.destination_city || '收货地待确认' }
function cargoSummary(cargo: WorkbenchCargo, index: number) {
  const values = [cargo.cargo_name || '货物 ' + (index + 1), (cargo.quantity || 0) + ' 件']
  if (Number(cargo.weight_kg) > 0) values.push(cargo.weight_kg + ' kg')
  if (Number(cargo.volume_m3) > 0) values.push(cargo.volume_m3 + ' m³')
  return values.join(' · ')
}
function number(row: WorkbenchRow) { return row.waybill_no || row.order_no || '暂无单号' }
function parties(row: WorkbenchRow) { return [row.shipping_customer_name, row.receiving_customer_name].filter(Boolean).join(' → ') }
function vehicleSummary(row: WorkbenchRow) { return [row.dispatch_plate_no, row.dispatch_driver_name].filter(Boolean).join(' · ') || '车辆及司机待补充' }
function assignment(part: Part) { return [part.carrier?.company_name, part.vehicle?.plate_no, part.driver?.driver_name].filter(Boolean).join(' · ') }
function status(row: WorkbenchRow) { return mode.value === 'pending' ? row.order_status || 'pending_load' : row.waybill_status || row.status || '' }
function query(options?: Record<string, unknown>) {
  const nextMode = options?.mode === 'loaded' ? 'loaded' : 'pending'
  const raw = String(options?.ids || options?.id || '')
  const action = options?.action === 'batch' ? 'batch' : options?.ids ? 'merge' : ''
  const next = nextMode + '/' + action + '/' + raw
  if (route === next) return
  route = next
  mode.value = nextMode
  groupAction.value = action
  ids.value = [...new Set(raw.split(',').filter(Boolean))]
  void load()
}
onLoad(query)
watchMobilePageQuery('/pages/order/Dispatch', query)
onUnload(() => { requests.invalidate(); settleLeave(false) })
watch(() => auth.session?.user.id, () => { requests.invalidate(); rows.value = []; parts.value = []; result.value = null; sources.value = []; if (route) void load() })
async function load() {
  const current = requests.start()
  busy.value = true
  error.value = formError.value = unavailable.value = kind.value = ''
  unknown.value = reviewing.value = false
  pendingAction.value = ''
  rows.value = []; sources.value = []; parts.value = []; result.value = null; warnings.value = []
  locationId.value = ''
  execution.value = undefined
  try {
    if (!auth.guard() || !auth.staff || !(await auth.checkWorkspaceAccess(mode.value))) {
      if (current()) unavailable.value = '当前账号暂无此运单权限。'
      return
    }
    if (!ids.value.length || (mode.value === 'loaded' && ids.value.length !== 1)) {
      if (current()) unavailable.value = '运单链接无效，请返回列表重新选择。'
      return
    }
    const list = await auth.authenticated(token => fetchWorkbench(token, mode.value, 0, { ids: ids.value }))
    if (!current()) return
    const byId = new Map(list.records.map(row => [row.id, row]))
    if (!ids.value.every(id => byId.has(id))) { unavailable.value = '运单状态或权限已变更，请返回列表核对。'; return }
    rows.value = ids.value.map(id => byId.get(id)!)
    if (mode.value === 'loaded') {
      const richDetail = auth.staffMenus.includes('TmsWaybillManagement') || auth.staffMenus.includes('TmsWaybillDetail')
      const [items, record] = await auth.authenticated(token => Promise.all([
        executionSources(token, ids.value[0]), richDetail ? executionRecord(token, ids.value[0]) : null
      ]))
      if (current()) { sources.value = items; execution.value = record?.execution }
    } else if (groupAction.value) {
      const action = groupAction.value
      if (!auth.permits(permission[action])) { unavailable.value = '当前账号暂无此项调度权限。'; return }
      if (action === 'merge' && !rows.value.every(canMerge)) { unavailable.value = '所选运单未全部获准合单。'; return }
      if (action === 'batch' && (rows.value.length > 12 || rows.value.some(row => row.dispatch_status !== 'pending'))) {
        unavailable.value = '一次可批量办理 1 至 12 张尚未配载的运输单。'; return
      }
      await edit(action)
    }
  } catch (cause) {
    if (current()) error.value = userMessage(cause, '运单详情加载失败，请重试。')
  } finally { if (current()) busy.value = false }
}
function addPart() {
  if (!first.value || parts.value.length >= 12) return
  const selected = modes.value.find(item => item.id === 'self_operated') || modes.value[0]
  parts.value.push(newPart(++nextKey, first.value, selected?.id as Operator || ''))
}
function removePart(index: number) {
  if (parts.value.length <= minParts.value) return
  parts.value.splice(index, 1)
  // #ifdef H5
  const next = parts.value[index]
  void revealControl(next ? 'dispatch-part-' + next.key : 'dispatch-add-part')
  // #endif
}
async function edit(action: PlanKind) {
  if (working.value || !first.value || !auth.permits(permission[action])) return
  const current = requests.snapshot()
  pendingAction.value = action
  formError.value = ''
  try {
    const row = first.value
    addressNotice.value = ''
    const [operators, splitBasis, locations] = await auth.authenticated(token => Promise.all([
      dictionaryOptions(token, 'tmsDispatchOperatorMode'),
      action === 'split' ? dictionaryOptions(token, 'tmsWaybillSplitBasis') : [],
      action === 'split' && row.receiving_customer_id && row.tenant_id ?
        receivingAddresses(token, row.receiving_customer_id, row.tenant_id).catch(cause => {
          if (cause instanceof ApiError && cause.status === 401) throw cause
          if (current()) addressNotice.value = '暂时无法选择其他地址，本次使用原单收货地址。'
          return []
        }) : []
    ]))
    if (!current()) return
    modes.value = operators.filter(item => acceptedModes.has(item.id))
    bases.value = splitBasis.filter(item => acceptedBases.has(item.id))
    if (!modes.value.length || (action === 'split' && !bases.value.length)) {
      formError.value = '未配置可用的调度对象或拆单口径，请联系管理员。'; return
    }
    addresses.value = locations.map(item => ({ id: item.id, name: [item.region, item.address_detail, item.contact_name].filter(Boolean).join(' ') })).filter(item => item.name)
    kind.value = action
    basis.value = (bases.value[0]?.id || 'quantity') as SplitBasis
    parts.value = []
    for (let i = 0; i < minParts.value; i++) addPart()
    initialPlan = draftPlan()
  } catch (cause) {
    if (current()) formError.value = userMessage(cause, '调度资料加载失败，请重试。')
  } finally { if (current()) pendingAction.value = '' }
}
watch(basis, () => {
  for (const part of parts.value) part.amounts = availableCargo(rows.value[0]).map(() => '')
})
async function review() {
  if (!canEdit.value || !kind.value) return
  if (locationId.value) {
    formError.value = '请先保存或取消装卸位置补录。'
    return
  }
  if (rows.value.some(locationMissing) && parts.value.some(part => part.mode !== 'carrier' || part.driver)) {
    formError.value = '司机打卡需要装卸地点，请先在上方原单补齐坐标。'
    uni.pageScrollTo({scrollTop:0,duration:0})
    return
  }
  formError.value = planError(rows.value, kind.value, parts.value, basis.value)
  if (formError.value) return
  const current = requests.snapshot()
  const snapshot = JSON.stringify(dispatchPlan(rows.value, kind.value, parts.value, basis.value))
  pendingAction.value = 'review'
  try {
    const notices = await auth.authenticated(token => Promise.all(parts.value.map(part =>
      advisories(token, ids.value[0], part.vehicle?.id || null, part.driver?.id || null))))
    if (!current()) return
    if (planError(rows.value, kind.value, parts.value, basis.value) ||
        JSON.stringify(dispatchPlan(rows.value, kind.value, parts.value, basis.value)) !== snapshot) {
      formError.value = '调度安排已更新，请重新核对。'
      return
    }
    warnings.value = notices.flatMap((items, i) => items.map(item => ({ ...item, execution_index: i + 1 })))
    reviewing.value = true
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  } catch (cause) {
    if (current()) formError.value = userMessage(cause, '暂时无法核对调度资源，请重试。')
  } finally { if (current()) pendingAction.value = '' }
}
async function submit() {
  const action = kind.value
  if (!reviewing.value || !canEdit.value || !action) return
  const current = requests.snapshot()
  pendingAction.value = 'submit'
  formError.value = ''
  let posted = false
  try {
    if (!(await auth.checkWorkspaceAccess(permission[action]))) throw new ApiError(403, '42501')
    if (!current()) return
    const payload = dispatchPlan(rows.value, action, parts.value, basis.value)
    posted = true
    const saved = await auth.authenticated(token => submitDispatch(token, payload), { retryUnauthorized: false })
    if (!current()) return
    if (!Array.isArray(saved?.waybill_ids) || saved.waybill_ids.length !== payload.executions.length ||
      !Array.isArray(saved.waybill_nos) || saved.waybill_nos.length !== payload.executions.length) throw new ApiError(502, '')
    result.value = saved
    reviewing.value = false
    uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  } catch (cause) {
    if (!current()) return
    unknown.value = posted && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500)
    formError.value = unknown.value ? '配载结果尚未确认，请到已配载运单核对。'
      : userMessage(cause, '配载未完成，请核对最新货量、运输时间与调度资源。')
  } finally { if (current()) pendingAction.value = '' }
}
function backToList(tab: WorkbenchMode = mode.value) { uni.reLaunch({ url: '/pages/order/index?mode=' + tab }) }
function openExecution(id: string) {
  uni.redirectTo({ url: '/pages/order/Dispatch?mode=loaded&id=' + encodeURIComponent(id) })
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page mobile-operation-form', themeName]">
    <MobileTopBar capsule="always" :title="title" show-back back-fallback="/pages/order/index"
      guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content dispatch-detail mobile-card-stack" role="main">
      <MobilePageSkeleton v-if="busy || error" :error="error" label="正在加载运单…" @retry="load" />
      <MobileEmptyState v-else-if="unavailable" class="shipper-card" icon="waybill" :title="unavailable"
        action-label="返回运单列表" @action="backToList()" />
      <template v-else-if="result">
        <view class="card shipper-card shipper-stack">
          <text class="section-title" role="status">已生成 {{ result.waybill_ids.length }} 张执行运单</text>
          <MobileAction v-for="(no, i) in result.waybill_nos" :key="result.waybill_ids[i]" variant="row" class="mobile-row"
            :disabled="!auth.permits('loaded')" @click="openExecution(result.waybill_ids[i])">{{ no }}</MobileAction>
          <text v-for="(item, i) in result.warnings" :key="i" class="shipper-copy">{{ item.subject_label }} {{ item.message }}</text>
        </view>
        <MobileAction variant="link" block @click="backToList(auth.permits('loaded') ? 'loaded' : 'pending')">返回运单列表</MobileAction>
      </template>
      <template v-else-if="first">
        <view v-for="row in rows" :key="row.id" class="card shipper-card shipper-stack">
          <view class="mobile-card-identity"><text class="mobile-card-identity__main dispatch-number">{{ number(row) }}</text>
            <TmsStatusTag :status="status(row)" :batch="mode === 'loaded'" /></view>
          <MobileRoute class="mobile-stack-item" emphasis="subtitle" :origin="origin(row)" :destination="destination(row)" />
          <text v-if="row.shipping_customer_name || row.receiving_customer_name" class="shipper-copy mobile-stack-item">{{ parties(row) }}</text>
          <template v-if="mode === 'pending' && locationMissing(row)">
            <text class="shipper-copy mobile-stack-item">此单缺少装卸坐标，司机将无法打卡。{{ mayLocate(row) ? '' : '请联系开单员维护。' }}</text>
            <template v-if="locationId === row.id && mayLocate(row)">
              <MobileField v-for="field in stops" :key="field.key" v-model="locationValues[field.key]"
                :label="field.name" :field="row.id + '-' + field.key" :disabled="working" :placeholder="'范围 ±' + field.limit" required />
              <MobileAction block tone="primary" :disabled="working" :loading="pendingAction === 'location'" @click="saveLocation(row)">保存装卸位置</MobileAction>
              <MobileAction block variant="link" :disabled="working" @click="locationId = ''; formError = ''">取消补录</MobileAction>
            </template>
            <MobileAction v-else-if="mayLocate(row) && !reviewing" class="mobile-stack-item" block variant="link" :disabled="working || !!locationId" @click="editLocation(row)">补录装卸位置</MobileAction>
          </template>
          <text v-for="(cargo, i) in (mode === 'pending' ? availableCargo(row) : row.cargo_items)" :key="i" class="shipper-copy mobile-stack-item">{{ cargoSummary(cargo, i) }}</text>
        </view>
        <template v-if="mode === 'loaded'">
          <view class="card shipper-card shipper-stack">
            <text class="section-title">运输安排</text>
            <text class="shipper-copy">{{ vehicleSummary(first) }}</text>
            <text v-if="first.planned_departure_time" class="shipper-copy">计划发车 {{ formatTime(first.planned_departure_time, true) }}</text>
            <text v-if="first.planned_arrival_time" class="shipper-copy">计划到达 {{ formatTime(first.planned_arrival_time, true) }}</text>
          </view>
          <text class="mobile-group-title">原单与签收</text>
          <view v-for="item in sources" :key="item.id" class="card shipper-card shipper-stack">
            <text class="dispatch-number">{{ item.order_no || '原始运输单' }}</text>
            <text v-if="item.customer_name" class="shipper-copy">{{ item.customer_name }}</text>
            <text class="shipper-copy">配载 {{ item.quantity ?? '—' }} 件 · {{ item.signed_at ? '实收 ' + (item.signed_quantity ?? '—') + ' 件' : '待签收' }}</text>
            <text v-if="item.signed_at" class="shipper-copy">签收时间 {{ formatTime(item.signed_at, true) }}</text>
            <text v-if="item.exception_quantity || item.exception_note" class="shipper-copy">异常 {{ item.exception_quantity || 0 }} 件 {{ item.exception_note }}</text>
          </view>
          <MobileEmptyState v-if="!sources.length" density="compact" icon="receipt" title="暂无原单签收明细" />
          <view v-if="execution" class="card shipper-card shipper-stack">
            <text class="section-title">执行记录</text>
            <text v-if="execution.departure_time" class="shipper-copy">实际发车 {{ formatTime(execution.departure_time, true) }}</text>
            <text v-if="execution.signed_at" class="shipper-copy">签收 {{ formatTime(execution.signed_at, true) }} {{ execution.signer_name }}</text>
            <text v-if="execution.return_time" class="shipper-copy">收车 {{ formatTime(execution.return_time, true) }}</text>
            <view v-if="receiptImages.length" class="dispatch-evidence">
              <text class="section-title">回单凭证</text>
              <MobileEvidence :images="receiptImages" label="回单凭证" readonly />
            </view>
            <view v-if="signatureImages.length" class="dispatch-evidence">
              <text class="section-title">签字凭证</text>
              <MobileEvidence :images="signatureImages" label="签字凭证" readonly />
            </view>
          </view>
        </template>
        <template v-else-if="!kind">
          <MobileAction v-if="groupAction" tone="primary" block :disabled="working" :loading="pendingAction === groupAction" @click="edit(groupAction)">{{ planLabels[groupAction] }}</MobileAction>
          <MobileAction v-if="!groupAction && canSingle" tone="primary" block :disabled="working" :loading="pendingAction === 'single'" @click="edit('single')">整单配载</MobileAction>
          <MobileAction v-if="!groupAction && canSplit" :class="{ 'mobile-stack-item': canSingle }" block variant="link" :disabled="working" :loading="pendingAction === 'split'" @click="edit('split')">{{ first.dispatch_status === 'partial' ? '继续拆单配载' : '拆单配载' }}</MobileAction>
        </template>
        <template v-else-if="!reviewing">
          <text v-if="addressNotice" class="shipper-copy" role="status">{{ addressNotice }}</text>
          <MobileField v-if="kind === 'split' && bases.length > 1" field="split-basis" label="拆单口径">
            <MobileSelect v-model="basis" field="split-basis" label="拆单口径" placeholder="选择分配口径" :options="bases" :clearable="false" />
          </MobileField>
          <DispatchPart v-for="(part, i) in parts" :key="part.key" v-model="parts[i]" :index="i" :tenant="first.tenant_id || ''"
            :id="'dispatch-part-' + part.key" tabindex="-1" role="group" :aria-label="kind === 'split' ? '第 ' + (i + 1) + ' 批' : '配载安排'"
            :modes="modes" :addresses="addresses" :split="kind === 'split'" :removable="parts.length > minParts"
            :basis="basis" :cargo="availableCargo(first)" @remove="removePart(i)" />
          <MobileAction v-if="kind === 'split' && parts.length < 12" id="dispatch-add-part" block variant="link" @click="addPart">添加批次</MobileAction>
          <MobileAction block tone="primary" :disabled="working" :loading="pendingAction === 'review'" @click="review">核对配载</MobileAction>
        </template>
        <template v-else>
          <view v-for="(part, i) in parts" :key="part.key" class="card shipper-card shipper-stack">
            <text class="section-title">{{ kind === 'split' ? '第 ' + (i + 1) + ' 批' : planLabels[kind] }}</text>
            <text v-if="kind === 'batch' || kind === 'merge'" class="shipper-copy">{{ kind === 'batch' ? rows.length + ' 张原单将分别生成执行运单' : rows.length + ' 张原单将合并为 1 张执行运单' }}</text>
            <text class="shipper-copy">{{ assignment(part) }}</text>
            <text class="shipper-copy">发车 {{ part.departDate }} {{ part.departTime }}</text>
            <text class="shipper-copy">到达 {{ part.arriveDate }} {{ part.arriveTime }}</text>
            <template v-if="kind === 'split'">
              <text v-for="(amount, line) in part.amounts" :key="line" class="shipper-copy">{{ availableCargo(first)[line]?.cargo_name || '货物 ' + (line + 1) }} · {{ amount || 0 }} {{ basis === 'quantity' ? '件' : basis === 'weight' ? 'kg' : 'm³' }}</text>
            </template>
            <text v-if="part.remark" class="shipper-copy">{{ part.remark }}</text>
          </view>
          <view v-if="warnings.length" class="card shipper-card shipper-stack">
            <text class="section-title">调度提醒</text>
            <text v-for="(item, i) in warnings" :key="i" class="shipper-copy">第 {{ item.execution_index }} 批 · {{ item.subject_label }} {{ item.message }}</text>
          </view>
          <MobileAction v-if="!unknown" tone="primary" block :loading="pendingAction === 'submit'" :disabled="working" @click="submit">确认生成执行运单</MobileAction>
          <MobileAction v-if="!unknown" block variant="link" :disabled="working" @click="returnToEdit">返回修改</MobileAction>
          <MobileAction v-else block variant="link" @click="backToList(auth.permits('loaded') ? 'loaded' : 'pending')">返回运单核对</MobileAction>
        </template>
        <text v-if="formError" class="shipper-error" role="alert">{{ formError }}</text>
      </template>
    </view>
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的修改？" confirm-text="放弃" cancel-text="继续填写"
      @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
<style scoped>
.dispatch-detail .shipper-copy, .dispatch-number { overflow-wrap: anywhere; }
.dispatch-evidence { margin-top: 12px; }
.dispatch-number { color: var(--mobile-workspace-ink); font-size: var(--mobile-type-name, 14px); font-weight: var(--mobile-font-semibold); font-variant-numeric: tabular-nums; }
/* #ifdef APP && VUE3-VAPOR */
.dispatch-number { line-height: 1.4; }
/* #endif */
</style>

