<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileLoadError from '@mobile-core/components/MobileLoadError.vue'
import { selectMobileFile } from '@mobile-core/mobile-file-picker'
import { readWebDictionary } from '@mobile-core/web-dictionary'
import { useAuthStore } from '@/stores/auth'
import { uploadCertificateFile, certificatePreview } from '@/api/attachments'
import { request, userMessage } from '@/api/supabase'
import { rpc } from '@/api/staff/staff'
import { object, type Row } from '@/api/business'
import { str } from '@/utils/order/business'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ id:string; disabled:boolean }>()
const emit = defineEmits<{ busy:[value:boolean]; keyboard:[height:number]; save:[data:Row]; editing:[value:boolean] }>()
const auth = useAuthStore()
const uid = auth.session?.user.id
const tenant = ref('')
const kinds = ref<{id:string;name:string}[]>([])
const documents = [
  {key:'id_card_front_url',label:'身份证人像面'}, {key:'id_card_back_url',label:'身份证国徽面'},
  {key:'driver_license_front_url',label:'驾驶证正页'}, {key:'driver_license_back_url',label:'驾驶证副页'},
  {key:'qualification_front_url',label:'从业资格证'}
]
const values = ref<Record<string,string>>({})
const allowed = ref(false)
const canEdit = ref(false)
const editing = ref(false)
const error = ref('')
const failed = ref('')
const typeLabel = computed(() => kinds.value.find(k => k.id === values.value.qualification_type)?.name || '未登记')
const current = () => !!uid && auth.session?.user.id === uid && auth.permits('driverCertification')
function toggle(value:boolean) { editing.value = value; emit('editing',value) }
async function load() {
  failed.value = error.value = ''
  allowed.value = canEdit.value = false
  toggle(false)
  try {
    await auth.authenticated(async token => {
      const row = await rpc<Row>(token,'tms_get_driver_secure',{p_id:props.id})
      const access = object(row.field_access).identityDocuments
      if (!current() || !['view','read','edit'].includes(str(access))) return
      const profile = object(await rpc(token,'tms_get_driver_profile_secure',{p_driver_id:props.id}))
      kinds.value = await readWebDictionary(path => request(path,{},token,'GET'),'tmsDriverQualificationType')
      if (!current()) return
      tenant.value = str(row.tenant_id)
      const next:Record<string,string> = {}
      for (const doc of documents) next[doc.key] = str(row[doc.key] ?? profile[doc.key])
      for (const key of ['qualification_type','qualification_no','qualification_valid_to']) next[key] = str(profile[key])
      values.value = next
      allowed.value = true
      canEdit.value = access === 'edit' && auth.staffButtons.includes('TmsDriver:UploadDocument') && auth.staffButtons.includes('TmsDriver:Edit')
    })
  } catch (cause) { failed.value = userMessage(cause,'证件读取失败，请重试。') }
}
onMounted(load)
async function operate(key:string, upload:boolean) {
  if (!uid || !current() || props.disabled || !allowed.value || (upload && !canEdit.value)) return
  emit('busy',true)
  error.value = ''
  try {
    if (upload) {
      const file = await selectMobileFile({accept:'.jpg,.jpeg,.png,.webp',imagesOnly:true,maxBytes:15*1024*1024})
      if (!file || !current()) return
      const path = await auth.authenticated(token => uploadCertificateFile(token,tenant.value,uid,file,false,'tms-driver-private'),{retryUnauthorized:false})
      if (current()) values.value[key] = path
    } else {
      const url = await auth.authenticated(token => certificatePreview(token,tenant.value,values.value[key],'tms-driver-private'))
      if (current()) uni.previewImage({ urls:[url], fail:() => { error.value = '预览失败，请检查查看权限。' } })
    }
  } catch (cause) { error.value = userMessage(cause,'证件处理失败，请核对权限和文件。') }
  finally { emit('busy',false) }
}
function save() {
  if (!current() || !canEdit.value || props.disabled) return
  const {qualification_type,qualification_no,qualification_valid_to,qualification_front_url,...files} = values.value
  if (!qualification_no?.trim() || !qualification_type || !qualification_valid_to || documents.some(doc => !values.value[doc.key])) {
    error.value = '请补全五份影像、资格类别、证号和有效期。'
    return
  }
  emit('save',{...files,profile:{qualification_type,qualification_no:qualification_no.trim(),qualification_valid_to,qualification_front_url}})
}
</script>
<template>
  <MobileLoadError v-if="failed" inline :message="failed" @retry="load" />
  <view v-else-if="allowed" class="shipper-stack">
    <text v-if="!editing" class="shipper-copy">从业资格 · {{ typeLabel }} · {{ values.qualification_valid_to || '未登记到期日' }}</text>
    <template v-else>
      <MobileSelect v-model="values.qualification_type" field="qualification-kind" label="从业资格类别" placeholder="选择类别" :options="kinds" :disabled="disabled" />
      <MobileField v-model="values.qualification_no" field="qualification-number" label="从业资格证号" required
        :maxlength="80" :disabled="disabled" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
      <MobileDateField v-model="values.qualification_valid_to" field="qualification-date" label="从业资格证有效期至"
        :disabled="disabled" @keyboard="emit('keyboard',$event)" />
    </template>
    <view class="mobile-group">
      <view v-for="doc in documents" :key="doc.key" class="mobile-row mobile-row--static">
        <view class="mobile-row__body"><text class="mobile-row__label">{{ doc.label }}</text></view>
        <MobileAction v-if="values[doc.key]" variant="link" :disabled="disabled" @click="operate(doc.key,false)">查看</MobileAction>
        <text v-else class="mobile-row__detail">缺失</text>
        <MobileAction v-if="editing" variant="link" :disabled="disabled" @click="operate(doc.key,true)">{{ values[doc.key] ? '替换' : '上传' }}</MobileAction>
      </view>
    </view>
    <text v-if="error" class="shipper-copy" role="alert">{{ error }}</text>
    <template v-if="editing">
      <MobileAction block tone="primary" :disabled="disabled" @click="save">保存证件资料</MobileAction>
      <MobileAction block variant="link" :disabled="disabled" @click="load">取消修改</MobileAction>
    </template>
    <MobileAction v-else-if="canEdit" variant="link" block :disabled="disabled" @click="toggle(true)">补充或更新证件</MobileAction>
  </view>
</template>
