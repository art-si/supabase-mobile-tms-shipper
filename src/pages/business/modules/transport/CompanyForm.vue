<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import { selectMobileFile } from '@mobile-core/mobile-file-picker'
import { useAuthStore } from '@/stores/auth'
import { uploadCertificateFile, certificatePreview } from '@/api/attachments'
import { userMessage } from '@/api/supabase'
import { certificationFields, certificationOptions, certificationPayload } from '@/utils/records/company-certification'

defineOptions({ options: { styleIsolation: 'apply-shared' } })
const props = defineProps<{ tenant: string; disabled: boolean; section?: string; payload?: Record<string, unknown> }>()
const emit = defineEmits<{ busy:[value:boolean]; keyboard:[height:number] }>()
const auth = useAuthStore()
const selected = ref(props.section || 'enterprise')
const fields = computed(() => certificationFields(selected.value))
const draft = ref<Record<string,string>>({})
const paths = ref<Record<string,string[]>>({})
const error = ref('')
const uid = auth.session?.user.id
const periods = [{ id:'no', name:'指定日期' },{ id:'yes', name:'长期有效' }]
watch(selected, () => {
  draft.value = {}
  paths.value = {}
  error.value = ''
  for (const f of fields.value) {
    const value = props.payload?.[f.key]
    if (f.file) paths.value[f.key] = (Array.isArray(value) ? value : [value]).filter(v => typeof v === 'string' && v)
    else if (value != null) draft.value[f.key] = typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value)
    if (f.expiry) draft.value[f.expiry] = props.payload?.[f.expiry] === true ? 'yes' : 'no'
  }
}, { immediate:true })
function read() {
  const result = certificationPayload(selected.value, draft.value, paths.value)
  error.value = result.error || ''
  if (result.payload) return {p_section:selected.value, p_payload:result.payload, p_tenant_id:props.tenant}
}
defineExpose({read})
async function add(key:string, document:boolean) {
  if (!uid || props.disabled || props.section || !props.tenant) return
  emit('busy',true)
  error.value = ''
  try {
    const file = await selectMobileFile({accept:'.jpg,.jpeg,.png,.webp' + (document ? ',.pdf' : ''), imagesOnly:!document, maxBytes:15*1024*1024})
    if (!file || uid !== auth.session?.user.id) return
    const path = await auth.authenticated(token => uploadCertificateFile(token, props.tenant, uid, file, document), {retryUnauthorized:false})
    if (uid === auth.session?.user.id) paths.value[key].push(path)
  } catch (cause) { error.value = userMessage(cause, '上传失败，请检查证件格式和网络后重试。') }
  finally { emit('busy',false) }
}
async function preview(path:string) {
  error.value = ''
  const fail = () => { error.value = '预览失败，请检查查看权限后重试。' }
  try {
    const url = await auth.authenticated(token => certificatePreview(token, props.tenant, path))
    if (uid !== auth.session?.user.id) return
    if (!path.endsWith('.pdf')) { uni.previewImage({ urls:[url], fail }); return }
    // #ifdef H5
    window.open(url,'_blank','noopener,noreferrer')
    // #endif
    // #ifndef H5
    uni.downloadFile({url,fail,success:res => {
      if (res.statusCode !== 200) return fail()
      uni.openDocument({filePath:res.tempFilePath,fileType:'pdf',fail})
    }})
    // #endif
  } catch { fail() }
}
</script>
<template>
  <MobileSelect v-if="!section" v-model="selected" label="认证类型" field="cert-type" placeholder="选择认证类型"
    :options="certificationOptions" :disabled="disabled" :clearable="false" />
  <view v-for="f in fields" :key="f.key">
    <template v-if="f.file">
      <text class="mobile-row__detail">{{ f.label }}</text>
      <view v-for="(path,i) in paths[f.key]" :key="path" class="mobile-row">
        <MobileAction variant="link" @click="preview(path)">预览{{ f.label }} {{ i+1 }}</MobileAction>
        <MobileAction v-if="!section" variant="link" tone="danger" :disabled="disabled" @click="paths[f.key].splice(i,1)">移除</MobileAction>
      </view>
      <MobileAction v-if="!section && paths[f.key].length < (f.multiple ? 3 : 1)" block variant="link" :disabled="disabled" @click="add(f.key,f.multiple)">上传{{ f.label }}</MobileAction>
      <text v-if="section && !paths[f.key].length" class="shipper-copy">未提供或无权查看</text>
    </template>
    <template v-else-if="f.expiry">
      <MobileSelect v-model="draft[f.expiry]" :field="f.expiry" :label="f.label" :options="periods" placeholder="选择有效期"
        :disabled="!!section || disabled" :clearable="false" />
      <MobileDateField v-if="draft[f.expiry] !== 'yes'" v-model="draft[f.key]" :field="f.key" :label="f.label"
        :disabled="!!section || disabled" @keyboard="emit('keyboard',$event)" />
    </template>
    <MobileSelect v-else-if="f.choices.length" v-model="draft[f.key]" :field="f.key" :label="f.label" :options="f.choices"
      :placeholder="f.label" :disabled="!!section || disabled" />
    <MobileField v-else v-model="draft[f.key]" :field="f.key" :label="f.label" :disabled="!!section || disabled"
      :placeholder="section ? '未提供或无权查看' : '填写' + f.label" :adjust-position="false" @keyboard="emit('keyboard',$event)" />
  </view>
  <text v-if="error" role="alert" class="shipper-copy">{{ error }}</text>
</template>
