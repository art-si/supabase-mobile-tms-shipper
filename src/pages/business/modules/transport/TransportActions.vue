<script setup lang="ts">
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import MobileEvidence from '@mobile-core/components/MobileEvidence.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import MobileLoadingStatus from '@mobile-core/components/MobileLoadingStatus.vue'
import MobilePickerTrigger from '@mobile-core/components/MobilePickerTrigger.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileTimePicker from '@mobile-core/components/MobileTimePicker.vue'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { readWebDictionary } from '@mobile-core/web-dictionary'
import BusinessAttachments from '@/components/business/records/BusinessAttachments/index.vue'
import MasterLookup from '@/components/business/records/MasterLookup/index.vue'
import { read, rows, object, type Row } from '@/api/business'
import { ApiError, userMessage, request } from '@/api/supabase'
import { rpc } from '@/api/staff/staff'
import { certificateTypeName } from '@/api/staff/certificate-renewal'
import { stops, stopCoordinates } from '@/utils/order/transport'
import { str, attachmentImages, type Entry } from '@/utils/order/business'
import { appointmentAction, appointmentLabels, appointmentPayload, arrivalPayload, archivePayload, servicePayload, type Appointment } from '@/utils/order/transport'
import { useAuthStore } from '@/stores/auth'
import { formatTime } from '@/utils/orders'
import { workspace, type BusinessKey } from '@/utils/workspace'
import CompanyForm from './CompanyForm.vue'
import DriverDocuments from './DriverDocuments.vue'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ business: BusinessKey; entry: Entry; receiptImages?: readonly string[] }>()
const emit = defineEmits<{ busy:[value:boolean]; keyboard:[height:number]; close:[]; done:[] }>()
const auth = useAuthStore()
const uid = auth.session?.user.id
const key = props.business
const { id, raw, status } = props.entry
const tenant = ref(str(raw.tenant_id))
const company = ref<InstanceType<typeof CompanyForm>>()
const kind = key === 'pickupAppointment' ? 'pickup' : key === 'deliveryAppointment' ? 'delivery' : ''
const appointments = ref<Appointment[]>([])
const selected = ref<Appointment>()
const editing = ref('')
const loaded = ref(false)
const failed = ref('')
const warning = ref('')
const pendingAction = ref('')
const submitting = computed(() => pendingAction.value !== '')
const uploading = ref(false)
const locked = computed(() => uploading.value || submitting.value)
const draft = ref<Record<string,string>>({ kind:'consultation', note:'', amount:str(raw.signed_cod_amount) })
if (key === 'waybillList') for (const stop of stops) draft.value[stop.key] = str(raw[stop.key])
const originalImages = props.receiptImages || []
const files = ref<string[]>([...originalImages])
const replies = ref<Row[]>([])
const categories = ref<{id:string;name:string}[]>([])
const driver = ref<Row>({})
const editingDocuments = ref(false)
const companyReviewer = ref(false)
const certificates = ref<Row[]>([])
const history = ref<Row[]>([])
const exceptionSteps = [
  {state:'pending',action:'start',permission:'Process',name:'开始处理'},
  {state:'in_progress',action:'resolve',permission:'Process',name:'确认解决'},
  {state:'resolved',action:'close',permission:'Close',name:'异常结案'},
  {state:'resolved',action:'reopen',permission:'Process',name:'重新处理'}
]
const nextSteps = computed(() => exceptionSteps.filter(step => step.state === status && can(step.permission)))
const exceptionName = (action:unknown) => exceptionSteps.find(step => step.action === action)?.name || '报备'
const companyData = computed(() => object(history.value.find(r => r.id === id)?.payload))
const appointmentOptions = [
  {id:'Confirm',name:'确认预约',form:false}, {id:'Arrival',name:'登记到场',form:true},
  {id:'Complete',name:'完结预约',form:false}, {id:'Edit',name:'修改预约',form:true}, {id:'Delete',name:'删除预约',form:false}
]
const appointmentFields = computed(() => editing.value === 'Arrival'
  ? [{id:'plate',name:'进场车牌',max:24},{id:'dock',name:'月台',max:100}]
  : [{id:'driver',name:'司机姓名',max:60},{id:'phone',name:'司机电话',max:24},{id:'plate',name:'车牌',max:24},{id:'note',name:'备注',max:300}])
const time = ref('')
const date = ref('')
const timeOpen = ref(false)
const confirm = ref(false)
const title = ref('')
const dangerous = ref(false)
let active = true
let submit: (() => Promise<void>) | undefined
const can = (action:string) => auth.staffButtons.includes(workspace(key).menu + ':' + action)
const current = () => active && uid && uid === auth.session?.user.id && auth.permits(key)
const receiptEditing = ref(false)
const discardOpen = ref(false)
let closeAfterDiscard = false
let closePending = false
const receiptResult = ref<'ready' | 'unknown' | 'saved'>('ready')
// A filtered preview is safe to view, but must never replace the full list on the server.
const incompleteReceipt = computed(() => key === 'delivery' && (!Array.isArray(raw.receipt_image_urls) ||
  raw.receipt_image_urls.length !== originalImages.length || originalImages.length > 9))
const canArchiveReceipt = computed(() => key === 'delivery' && !!current() && can('ArchiveReceipt') &&
  !!tenant.value && raw.frozen !== true && raw.is_demo !== true && !incompleteReceipt.value && receiptResult.value === 'ready')
const showReceiptForm = computed(() => canArchiveReceipt.value && (!originalImages.length || receiptEditing.value))
const receiptDisabled = computed(() => locked.value || confirm.value || discardOpen.value)
const receiptDirty = computed(() => key === 'delivery' && (draft.value.amount !== str(raw.signed_cod_amount) ||
  files.value.length !== originalImages.length || files.value.some((url, i) => url !== originalImages[i])))
function discardChanges() {
  receiptEditing.value = false
  draft.value.amount = str(raw.signed_cod_amount)
  files.value = [...originalImages]
  warning.value = ''
  emit('keyboard', 0)
  if (closeAfterDiscard) emit('close')
}
function leaveReceipt(close: boolean) {
  if (receiptDisabled.value || receiptResult.value === 'saved') return
  if (receiptResult.value === 'unknown') return emit('done')
  closeAfterDiscard = close
  if (showReceiptForm.value && receiptDirty.value) discardOpen.value = true
  else if (close) emit('close')
  else discardChanges()
}
async function requestClose() {
  if (!active || closePending || receiptDisabled.value) return
  if (showReceiptForm.value && receiptDirty.value) {
    // Vapor dispatches the same Back to the drawer and its mounted dialog.
    // Let that dispatch finish before the dialog can consume Back as Cancel.
    closePending = true
    await Promise.resolve()
    closePending = false
    if (!current() || !showReceiptForm.value || !receiptDirty.value) return
  }
  leaveReceipt(true)
}
defineExpose({ requestClose })
function toggleReceipt() {
  if (receiptDisabled.value || !canArchiveReceipt.value) return
  if (receiptEditing.value) return leaveReceipt(false)
  receiptEditing.value = true
  warning.value = ''
}
watch(canArchiveReceipt, allowed => {
  if (key !== 'delivery' || allowed) return
  // Revoking permission unmounts the attachment picker before its final busy event.
  uploading.value = false
  confirm.value = false
  discardOpen.value = false
  closeAfterDiscard = false
  submit = undefined
  emit('keyboard', 0)
})
const dateLabel = (value:unknown) => value ? formatTime(str(value),true) : ''
const certLabel = (value:unknown) => value === 'verified' ? '已核验' : '未核验'
watch(locked, value => emit('busy', value), {flush:'sync'})
onBeforeUnmount(() => { active = false })
onMounted(load)

async function load() {
  failed.value = ''
  loaded.value = false
  try {
    await auth.authenticated(async token => {
      if (!current()) throw new ApiError(403,'')
      if (!tenant.value && (key === 'delivery' && !incompleteReceipt.value && can('ArchiveReceipt') || !id && key !== 'blacklist')) {
        const users = await read(token,'sys_user',{select:'tenant_id',auth_user_id:'eq.'+uid,deleted_at:'is.null',status:'eq.1',limit:2})
        if (users.length !== 1 || !users[0].tenant_id) throw new ApiError(403,'')
        tenant.value = str(users[0].tenant_id)
      }
      if (key === 'exceptions' && can('ViewHistory')) {
        history.value = rows(await rpc(token,'tms_get_order_exception_history_secure',{p_id:id}))
      } else if (key === 'serviceCase') {
        if (!id) categories.value = await readWebDictionary(path => request(path,{},token,'GET'),'tmsComplaintType')
        else replies.value = await read(token,'tms_service_case_reply',{select:'id,content,author_name,create_time,attachments',
          tenant_id:'eq.'+tenant.value,service_case_id:'eq.'+id,order:'create_time.asc,id'})
      } else if (key === 'driverCertification') {
        driver.value = object(await rpc(token,'tms_get_driver_certification_secure',{p_driver_id:id}))
        const result = await rpc<Row>(token,'tms_list_driver_certificates_secure',{p_driver_id:id})
        certificates.value = rows(result.records)
      } else if (key === 'companyCertification' && id) {
        companyReviewer.value = can('Review') && await rpc<boolean>(token,'current_is_super') === true
        history.value = rows(await rpc(token,'tms_list_company_certification_history_secure',{p_tenant_id:tenant.value,p_section:raw.section}))
        if (!history.value.some(r => r.id === id)) throw new ApiError(404,'SHIPPER_RECORD_NOT_FOUND')
      } else if (kind) {
        appointments.value = await rpc<Appointment[]>(token,'tms_list_waybill_appointments_secure',{p_kind:kind,p_waybill_ids:[id]})
      }
    })
    loaded.value = true
  } catch (cause) { failed.value = userMessage(cause, '暂时无法读取业务资料，请重新加载。') }
}
function ask(permission:string, label:string, write:(token:string)=>Promise<unknown>, destructive=false, action=permission) {
  if (locked.value || confirm.value || !current() || !can(permission)) return
  warning.value = ''
  title.value = label
  dangerous.value = destructive
  confirm.value = true
  submit = async () => {
    if (!current() || locked.value) return
    const receipt = key === 'delivery' && permission === 'ArchiveReceipt'
    let sent = false
    pendingAction.value = action
    try {
      if (!await auth.checkWorkspaceAccess(key) || !current() || !can(permission)) throw new ApiError(403,'')
      await auth.authenticated(token => {
        if (receipt) {
          if (!showReceiptForm.value || !current() || discardOpen.value || sent) throw new ApiError(403,'')
          sent = true
        }
        return write(token)
      },{retryUnauthorized:false})
      if (!current()) {
        if (receipt) receiptResult.value = 'unknown'
        return
      }
      if (receipt) receiptResult.value = 'saved'
      showMobileNotice({title: label + '成功',icon:'success'})
      emit('done')
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 400 && cause.code === '23514') {
        const message = key === 'companyCertification' ? '请检查申请状态和材料。已有待审申请时不能重复提交。'
          : key === 'driverCertification' ? '请核对司机在岗状态、五份证件影像、编号和有效期。'
          : kind ? '请核对运单接单状态、预约和进场信息。' : '请核对最新业务状态和填写内容。'
        warn(message)
      } else if (receipt) {
        if (sent) receiptResult.value = 'unknown'
        else warn(userMessage(cause,'未能核实归档权限，回单未提交。'))
      } else failed.value = userMessage(cause,'未确认保存结果，请刷新并核对记录和权限后再操作。')
    } finally { pendingAction.value = '' }
  }
}
function execute() {
  const action = submit
  submit = undefined
  void action?.()
}
function perform(permission:string, label:string, name:string, params:object, destructive=false, action=permission) {
  ask(permission,label,token => rpc(token,name,params),destructive,action)
}
function warn(message:string) { warning.value = message; showMobileNotice({title:message}) }
function handleException(step:typeof exceptionSteps[number]) {
  const note = draft.value.note.trim()
  if (note.length < 2) return warn('请填写至少两个字的处理说明')
  const damage = draft.value.damage?.trim(), claim = draft.value.claim?.trim()
  if ([damage,claim].some(v => v && !/^\d{1,12}(?:\.\d{1,2})?$/.test(v))) return warn('请输入非负金额，最多保留两位小数')
  perform(step.permission,step.name,'tms_transition_order_exception_secure',{
    p_id:id,p_expected_status:status,p_action:step.action,p_note:note,
    p_damage_amount:damage ? Number(damage) : null,p_claim_amount:claim ? Number(claim) : null
  },step.action==='close',step.action)
}
function saveCase() {
  const data = servicePayload(tenant.value,draft.value,files.value)
  if (!data) return warn('请填写标题、联系人、手机号和内容，投诉需选择类别。')
  ask('Add','提交服务单',token => request('/rest/v1/tms_service_case',data,token))
}
function reply() {
  const content = draft.value.note.trim()
  if (!content) return warn('请填写回复内容')
  ask('Reply','发布回复',token => request('/rest/v1/tms_service_case_reply',{
    tenant_id:tenant.value,service_case_id:id,content,attachments:files.value,mentions:[]
  },token))
}
function caseStatus(next:string) {
  perform('Edit',next === 'closed' ? '结案' : '标记已回复','tms_mobile_change_service_case_state',
    {p_id:id,p_expected:status,p_status:next},next === 'closed',next)
}
function block() {
  if (!draft.value.related || !draft.value.note.trim()) return warn('请选择司机并填写列入原因')
  perform('Add','列入黑名单','tms_add_driver_blacklist_secure',{
    p_driver_id:draft.value.related,p_blacklisted_at:null,p_reason:draft.value.note.trim(),p_remark:null
  },true)
}
function review(agree:boolean) {
  const note = draft.value.note.trim()
  const personal = key === 'driverCertification'
  if (!agree && note.length < (personal ? 6 : 5)) return warn(personal ? '请填写至少六字的撤销原因' : '请填写至少五字的驳回原因')
  if (personal) perform('Audit',agree ? '通过司机认证' : '撤销司机认证','tms_review_driver_certification_secure',
    {p_driver_id:id,p_decision:agree ? 'approved' : 'revoked',p_reason:note || null},!agree)
  else perform('Review',agree ? '通过公司认证' : '驳回申请','tms_review_company_certification_secure',
    {p_request_id:id,p_decision:agree ? 'approved' : 'rejected',p_note:note},!agree)
}
function applyCompany() {
  const data = company.value?.read()
  if (data) perform('Submit','提交认证','tms_submit_company_certification_secure',data)
}
function archive() {
  if (!showReceiptForm.value || receiptDisabled.value || !receiptDirty.value) return
  const params = archivePayload(id,raw,draft.value.amount,files.value)
  if (!params) return warn('请填写非负代收金额并上传 1 至 9 张回单')
  perform('ArchiveReceipt','归档回单','tms_archive_order_delivery_receipt',params)
}
function saveStops() {
  const coordinates = stopCoordinates(draft.value)
  if (!coordinates) return warn('请填写完整经纬度，经度范围 ±180，纬度范围 ±90。')
  perform('Edit','保存装卸位置','tms_update_order_secure',{p_id:id,p_action:'edit',p_payload:coordinates})
}
function change(record:Appointment, action:string) {
  if (!appointmentAction(record,action)) return
  const target = record.id + ':' + action
  if (action === 'Delete') perform(action,'删除预约','tms_delete_waybill_appointment_secure',{p_id:record.id},true,target)
  else perform(action,action === 'Confirm' ? '确认预约' : '完结预约','tms_change_waybill_appointment_status_secure',
    {p_id:record.id,p_action:action.toLowerCase()},false,target)
}
function edit(action:string, record?:Appointment) {
  selected.value = record
  editing.value = action
  warning.value = ''
  const arrival = action === 'Arrival'
  const instant = arrival ? record?.arrivedAt : record?.scheduledAt
  const local = formatTime(instant || new Date().toISOString(),true)
  date.value = local.slice(0,10)
  time.value = instant || arrival ? local.slice(11,16) : ''
  draft.value = {driver:record?.driverName || '', phone:record?.driverPhone || '',
    plate:(arrival && record?.arrivalPlateNo) || record?.plateNo || '', dock:record?.dockName || '', note:record?.remark || ''}
}
function saveAppointment() {
  const parsed = Date.parse(date.value + 'T' + time.value + ':00+08:00')
  const instant = Number.isFinite(parsed) ? new Date(parsed).toISOString() : ''
  if (editing.value === 'Arrival' && selected.value) {
    const data = arrivalPayload(kind,selected.value,draft.value,instant)
    if (!data) return warn('请填写进场时间，送货预约需填写月台')
    perform('Arrival','登记到场','tms_record_waybill_appointment_arrival_secure',{p_id:selected.value.id,p_payload:data})
    return
  }
  const data = appointmentPayload(kind,id,selected.value,draft.value,instant)
  if (!data) return warn('请核对司机、电话、车牌和预约时间')
  perform(editing.value,'保存预约','tms_save_waybill_appointment_secure',{p_payload:data})
}
</script>
<template>
  <view v-if="receiptImages?.length && !showReceiptForm && receiptResult === 'ready' && current()" class="receipt-preview">
    <MobileEvidence readonly :images="receiptImages" label="回单" />
    <text v-if="canArchiveReceipt && str(raw.signed_cod_amount)" class="shipper-copy receipt-amount">实收代收货款（元） {{ str(raw.signed_cod_amount) }}</text>
  </view>
  <MobileLoadError v-if="receiptResult === 'unknown'" inline title="归档结果待核对" retry-text="返回并刷新"
    message="未能确认归档结果。请刷新列表，核对代收金额和回单后再操作。" @retry="requestClose" />
  <MobileLoadError v-else-if="incompleteReceipt" inline title="无法编辑回单" retry-text="返回并刷新"
    message="回单附件不完整或数量超出限制，请刷新列表后核对。" @retry="emit('done')" />
  <MobileLoadError v-else-if="failed" inline :message="failed" @retry="load" />
  <MobileLoadingStatus v-else-if="!loaded" label="正在读取业务资料…" />
  <view v-else class="shipper-stack">
    <template v-if="business === 'waybillList' && can('Edit') && entry.status === 'pending_load' && entry.raw.canLocate">
      <text class="shipper-copy">司机装卸打卡需要装货、卸货位置。请在派车前核对两处经纬度。</text>
      <MobileField v-for="field in stops" :key="field.key" v-model="draft[field.key]" :label="field.name"
        :field="field.key" :placeholder="'范围 ±' + field.limit" :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
      <MobileAction tone="primary" block :disabled="locked" :loading="submitting" @click="saveStops">保存装卸位置</MobileAction>
    </template>
    <template v-if="business === 'blacklist'">
      <template v-if="!entry.id && can('Add')">
        <MasterLookup field="blocked-driver" label="司机" source="blacklistDriver" :scope="{tenant}" :model-value="draft.related || ''"
          :selected-name="draft.relatedName" required :disabled="locked" @select="draft.related = $event.id; draft.relatedName = $event.name" />
        <MobileField v-model="draft.note" label="列入原因" field="block-note" required multiline :maxlength="300" :disabled="locked"
          :adjust-position="false" @keyboard="emit('keyboard',$event)" />
        <text class="shipper-copy">列入后将停用司机。解除时恢复列入前的状态。</text>
        <MobileAction block tone="danger" variant="link" :disabled="locked" :loading="submitting" @click="block">列入黑名单</MobileAction>
      </template>
      <MobileAction v-else-if="entry.status === 'active' && can('Release')" block tone="primary" :disabled="locked" :loading="submitting"
        @click="perform('Release','解除黑名单','tms_release_driver_blacklist_secure',{p_id:entry.id})">解除黑名单</MobileAction>
    </template>
    <template v-if="business === 'exceptions'">
      <view v-for="row in history" :key="str(row.at)" class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail">{{ dateLabel(row.at) }} · {{ exceptionName(row.action) }}</text>
            <text v-if="row.note" class="mobile-row__label transport-value">{{ row.note }}</text>
          </view>
        </view>
      </view>
      <template v-if="nextSteps.length">
        <MobileField v-model="draft.note" label="处理说明" field="exception-note" required multiline :maxlength="2000"
          :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
        <template v-if="entry.status === 'in_progress'">
          <MobileField v-for="f in [{key:'damage',name:'货损金额（元）'},{key:'claim',name:'理赔金额（元）'}]"
            :key="f.key" v-model="draft[f.key]" :label="f.name" :field="f.key" inputmode="decimal"
            :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
        </template>
        <MobileAction v-for="step in nextSteps" :key="step.action" block
          :variant="step.action === 'reopen' ? 'link' : 'plain'" :tone="step.action === 'reopen' ? undefined : 'primary'"
          :disabled="locked" :loading="pendingAction === step.action" @click="handleException(step)">{{ step.name }}</MobileAction>
      </template>
    </template>
    <template v-if="business === 'serviceCase'">
      <template v-if="!entry.id">
        <MobileSelect v-model="draft.kind" field="service-type" label="服务类型" placeholder="选择类型" :clearable="false"
          :options="[{id:'complaint',name:'投诉'},{id:'consultation',name:'咨询'}]" :disabled="locked" />
        <MobileSelect v-if="draft.kind === 'complaint'" v-model="draft.category" field="service-category" label="投诉类别"
          placeholder="选择投诉类别" :options="categories" :disabled="locked" />
        <MobileField v-for="field in [{id:'title',name:'标题'},{id:'contact',name:'联系人'},{id:'phone',name:'联系电话'}]"
          :key="field.id" v-model="draft[field.id]" :label="field.name" :field="'service-'+field.id" required
          :adjust-position="false" :disabled="locked" @keyboard="emit('keyboard',$event)" />
        <MasterLookup field="case-waybill" label="关联运单" source="serviceWaybill" :scope="{tenant}" :model-value="draft.related || ''"
          :selected-name="draft.relatedName" :disabled="locked" @select="draft.related = $event.id; draft.relatedName = $event.name" />
      </template>
      <view v-for="row in replies" :key="str(row.id)" class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__detail">{{ row.author_name }} · {{ dateLabel(row.create_time) }}</text>
            <text class="mobile-row__label transport-value">{{ row.content }}</text>
          </view>
        </view>
        <BusinessAttachments v-if="attachmentImages(row.attachments).length" :model-value="attachmentImages(row.attachments)" readonly />
      </view>
      <template v-if="entry.status !== 'closed' && (!entry.id ? can('Add') : can('Reply'))">
        <MobileField v-model="draft.note" :label="entry.id ? '回复内容' : '问题描述'" field="case-note" required multiline
          :maxlength="3000" :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
        <BusinessAttachments v-model="files" :tenant-id="tenant" :limit="10" :disabled="locked" @busy="uploading = $event" />
        <MobileAction tone="primary" block :disabled="locked" :loading="pendingAction === (entry.id ? 'Reply' : 'Add')"
          @click="entry.id ? reply() : saveCase()">{{ entry.id ? '发布回复' : '提交服务单' }}</MobileAction>
      </template>
      <template v-if="entry.id && entry.status !== 'closed' && can('Edit')">
        <MobileAction v-if="entry.status === 'pending' && replies.length" variant="link" block :disabled="locked"
          :loading="pendingAction === 'replied'" @click="caseStatus('replied')">标记已回复</MobileAction>
        <MobileAction block variant="link" :disabled="locked" :loading="pendingAction === 'closed'" @click="caseStatus('closed')">结案</MobileAction>
      </template>
    </template>
    <template v-if="business === 'companyCertification'">
      <CompanyForm ref="company" :tenant="tenant" :section="str(entry.raw.section)" :payload="companyData"
        :disabled="locked" @busy="uploading = $event" @keyboard="emit('keyboard',$event)" />
      <MobileAction v-if="!entry.id && can('Submit')" block tone="primary" :disabled="locked" :loading="submitting" @click="applyCompany">提交认证</MobileAction>
      <text v-for="item in history" :key="str(item.id)" class="shipper-copy">{{ dateLabel(item.submitted_at) }} · {{ item.status === 'pending' ? '待审核' : item.status === 'approved' ? '已通过' : '已驳回' }} {{ item.review_note }}</text>
    </template>
    <template v-if="business === 'driverCertification'">
      <text class="mobile-row__label">{{ driver.certified ? '认证通过' : driver.required ? '待认证' : '无需认证' }}</text>
      <text v-if="driver.reason" class="shipper-copy">{{ driver.reason }}</text>
      <text class="shipper-copy">身份证{{ certLabel(driver.identityStatus) }} · 驾驶证{{ certLabel(driver.licenseStatus) }} · 从业资格证{{ certLabel(driver.qualificationStatus) }}</text>
      <DriverDocuments :id="entry.id" :disabled="locked" @busy="uploading = $event" @keyboard="emit('keyboard',$event)"
        @editing="editingDocuments = $event" @save="perform('Edit','保存司机证件','tms_update_driver_secure',{p_id:entry.id,p_payload:$event})" />
      <view v-for="item in certificates" :key="str(item.id)">
        <text class="shipper-copy">{{ certificateTypeName(str(item.certificateType)) }} · {{ item.expiresOn || '未登记到期日' }}</text>
        <BusinessAttachments v-if="attachmentImages(item.attachments).length" :model-value="attachmentImages(item.attachments)" readonly />
      </view>
    </template>
    <template v-if="(business === 'companyCertification' && entry.status === 'pending' && companyReviewer && can('Review')) ||
      (business === 'driverCertification' && !editingDocuments && driver.required && driver.canReview && can('Audit'))">
      <MobileField v-model="draft.note" label="审核意见" field="audit-note" multiline :maxlength="500"
        :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
      <MobileAction v-if="!driver.certified" block tone="primary" :disabled="locked"
        :loading="submitting && !dangerous" @click="review(true)">审核通过</MobileAction>
      <MobileAction v-if="business === 'companyCertification' || driver.certified" block tone="danger" variant="link" :disabled="locked"
        :loading="submitting && dangerous" @click="review(false)">
        {{ business === 'companyCertification' ? '驳回申请' : '撤销认证' }}
      </MobileAction>
    </template>
    <MobileAction v-if="canArchiveReceipt && receiptImages?.length" block variant="link" :disabled="receiptDisabled"
      :aria-expanded="showReceiptForm" @click="toggleReceipt">{{ showReceiptForm ? '返回查看回单' : '编辑归档回单' }}</MobileAction>
    <template v-if="showReceiptForm">
      <MobileField v-model="draft.amount" field="sign-cod" label="实收代收货款（元）" inputmode="decimal" :disabled="receiptDisabled"
        :adjust-position="false" @keyboard="emit('keyboard',$event)" />
      <BusinessAttachments v-model="files" label="归档回单" :tenant-id="tenant" images-only :limit="9"
        :disabled="receiptDisabled" @busy="uploading = $event" />
      <MobileAction block tone="primary" :disabled="receiptDisabled || !receiptDirty" :loading="submitting" @click="archive">归档回单</MobileAction>
    </template>
    <template v-if="kind && !editing">
      <view v-for="item in appointments" :key="item.id" class="mobile-group">
        <view class="mobile-row mobile-row--static">
          <view class="mobile-row__body">
            <text class="mobile-row__label transport-value">{{ item.appointmentNo }} · {{ appointmentLabels[item.status] }}</text>
            <text class="mobile-row__detail">{{ dateLabel(item.scheduledAt) }} · {{ item.driverName }} {{ item.plateNo }}</text>
            <text v-if="item.arrivedAt" class="mobile-row__detail">进场 {{ dateLabel(item.arrivedAt) }} {{ item.dockName }}</text>
            <text v-if="item.remark" class="mobile-row__detail transport-value">{{ item.remark }}</text>
          </view>
        </view>
        <template v-for="option in appointmentOptions" :key="option.id">
          <MobileAction v-if="can(option.id) && appointmentAction(item,option.id)" variant="link" block :disabled="locked"
            :loading="pendingAction === item.id + ':' + option.id"
            @click="option.form ? edit(option.id,item) : change(item,option.id)">{{ option.name }}</MobileAction>
        </template>
      </view>
      <MobileAction v-if="can('Add')" block tone="primary" :disabled="locked" @click="edit('Add')">新增预约</MobileAction>
    </template>
    <template v-if="kind && editing">
      <MobileDateField v-model="date" field="appointment-date" :label="editing === 'Arrival' ? '到场日期' : '预约日期'" :disabled="locked" @keyboard="emit('keyboard',$event)" />
      <MobilePickerTrigger id="appointment-time" label="时间（北京时间）" :value="time" placeholder="选择时间" :expanded="timeOpen" :disabled="locked" @click="timeOpen = true" />
      <MobileTimePicker v-model="time" v-model:visible="timeOpen" title="选择时间" trigger-id="appointment-time" />
      <MobileField v-for="field in appointmentFields" :key="field.id" v-model="draft[field.id]" :label="field.name"
        :field="'appointment-'+field.id" :maxlength="field.max" :disabled="locked" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
      <MobileAction block tone="primary" :disabled="locked" :loading="submitting" @click="saveAppointment">{{ editing === 'Arrival' ? '登记到场' : '保存预约' }}</MobileAction>
      <MobileAction block variant="link" :disabled="locked" @click="editing = ''; warning = ''">取消编辑</MobileAction>
    </template>
    <text v-if="warning" class="shipper-copy" role="alert">{{ warning }}</text>
    <MobileConfirmDialog v-model="confirm" :title="'确认' + title + '？'" :message="draft.relatedName || entry.title" :confirm-text="title"
      :destructive="dangerous" root-portal @confirm="execute" />
    <MobileConfirmDialog v-if="business === 'delivery'" v-model="discardOpen" root-portal title="放弃回单修改？"
      message="本次修改的代收金额和回单图片将不会保存。" cancel-text="继续编辑" confirm-text="放弃修改" @confirm="discardChanges" />
  </view>
</template>
<style scoped>
.receipt-preview { margin-top: var(--mobile-space-3, 12px); }
.receipt-amount { margin-top: var(--mobile-space-2, 8px); }
.transport-value { white-space:normal; overflow-wrap:anywhere; }
</style>
