<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { selectMobileFile } from '@mobile-core/mobile-file-picker'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileActionPair from '@mobile-core/components/MobileActionPair.vue'
import MobileSectionHeading from '@mobile-core/components/MobileSectionHeading.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileImagePreview from '@mobile-core/components/MobileImagePreview.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import { useAuthStore } from '@/stores/auth'
import { userMessage } from '@/api/supabase'
import { uploadAttachment, attachmentPreview, attachmentNames, fileLimit, fileAccept, photoAccept } from '@/api/attachments'

defineOptions({ options: { styleIsolation: 'apply-shared' }, name: 'BusinessAttachments' })
const props = withDefaults(defineProps<{
  modelValue: string[]; tenantId?: string; label?: string; limit?: number
  disabled?: boolean; imagesOnly?: boolean; readonly?: boolean
}>(), { limit: 8, label: '附件' })
const emit = defineEmits<{ 'update:modelValue': [value: string[]]; busy: [busy: boolean] }>()
const auth = useAuthStore()
const pending = ref(false)
const error = ref('')
const names = ref<Record<string, string>>({})
const removing = ref(false)
const removal = ref('')
const viewer = ref<InstanceType<typeof MobileImagePreview>>()
const isPhoto = (url: string) => /\.(jpe?g|png|webp|gif)$/i.test(url)
const nameOf = (url: string, index: number) => names.value[url] || (isPhoto(url) ? '图片' : '附件') + ' ' + (index + 1) + (/\.[a-z0-9]{2,5}$/i.exec(url)?.[0] || '')
let revision = 0
watch([() => auth.session?.user.id, () => props.tenantId], () => {
  revision++
  viewer.value?.close()
  names.value = {}
  removing.value = false
  error.value = ''
})
onBeforeUnmount(() => { revision++ })
watch(() => props.modelValue, async urls => {
  const missing = urls.filter(url => !names.value[url])
  if (!auth.staff || !missing.length) return
  const start = revision
  try {
    const result = await auth.authenticated(token => attachmentNames(token, missing))
    if (start === revision) Object.assign(names.value, result)
  } catch { /* Keep the indexed labels if the original name is unavailable. */ }
}, { immediate: true })

async function add(imagesOnly: boolean) {
  const tenant = props.tenantId
  const uid = auth.session?.user.id
  if (pending.value || props.disabled || props.readonly || !tenant || !auth.staff || !uid || props.modelValue.length >= props.limit) return
  const start = revision
  const current = () => start === revision && auth.staff && auth.session?.user.id === uid && tenant === props.tenantId
  error.value = ''
  pending.value = true
  emit('busy', true)
  try {
    const file = await selectMobileFile({ accept: imagesOnly ? photoAccept : fileAccept, imagesOnly, maxBytes: fileLimit })
    if (!current() || !file) return
    const saved = await auth.authenticated(token => uploadAttachment(token, uid, tenant, file, imagesOnly, current), { retryUnauthorized: false })
    if (!current()) return
    if (props.modelValue.includes(saved.url)) {
      showMobileNotice({ title: '此文件已在附件中' })
      return
    }
    names.value[saved.url] = saved.name
    emit('update:modelValue', [...props.modelValue, saved.url])
  } catch (cause) {
    if (current()) error.value = userMessage(cause, '未能添加，请检查文件大小和网络后重试。')
  } finally {
    pending.value = false
    emit('busy', false)
  }
}
function remove() {
  const urls = props.modelValue.slice()
  const index = urls.indexOf(removal.value)
  if (index < 0 || pending.value || props.disabled || props.readonly) return
  urls.splice(index, 1)
  emit('update:modelValue', urls)
}
function preview(raw: string) {
  const url = attachmentPreview(raw)
  const fail = () => showMobileNotice({ title: '无法打开此附件' })
  if (!url) return fail()
  if (isPhoto(url)) {
    const photos = props.modelValue.filter(isPhoto).map(attachmentPreview).filter(Boolean)
    const index = photos.indexOf(url)
    if (index < 0 || !viewer.value) return fail()
    void viewer.value.open(photos, props.label, index)
    return
  }
  if (!/\.(pdf|docx?|xlsx?)$/i.test(url)) return fail()
  // #ifdef H5
  window.open(url, '_blank', 'noopener,noreferrer')
  // #endif
  // #ifndef H5
  uni.downloadFile({ url, fail, success(result) {
    if (result.statusCode !== 200) return fail()
    uni.openDocument({ filePath: result.tempFilePath, fileType: url.split('.').pop() as 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx', fail })
  } })
  // #endif
}
</script>

<template>
  <view class="shipper-stack">
    <MobileSectionHeading :title="label + '　' + (readonly ? modelValue.length + ' 份' : modelValue.length + ' / ' + limit)" />
    <view v-if="modelValue.length" class="mobile-group">
      <view v-for="(url, i) in modelValue" :key="url" class="mobile-row mobile-row--static">
        <MobileAction class="file-preview" :aria-label="'查看' + nameOf(url, i)" @click="preview(url)">
          <image v-if="isPhoto(url) && attachmentPreview(url)" :src="attachmentPreview(url)" class="file-thumb" mode="aspectFill" />
          <MobileIcon v-else name="document" size="20px" tone="accent" />
          <text class="mobile-row__label file-name">{{ nameOf(url, i) }}</text>
        </MobileAction>
        <MobileAction v-if="!readonly" variant="link" :aria-label="'移除' + nameOf(url, i)" :disabled="disabled || pending"
          @click="removal = url; removing = true">
          <MobileIcon name="close" size="16px" tone="muted" />
        </MobileAction>
      </view>
    </view>
    <template v-if="!readonly">
      <MobileActionPair v-if="modelValue.length < limit" :single="imagesOnly" compact>
        <template #leading>
          <MobileAction block variant="link" aria-label="添加图片"
            :disabled="disabled || !tenantId" :loading="pending" @click="add(true)">添加图片</MobileAction>
        </template>
        <template #trailing>
          <MobileAction block variant="link" aria-label="选择文件"
            :disabled="disabled || pending || !tenantId" @click="add(false)">选择文件</MobileAction>
        </template>
      </MobileActionPair>
      <text v-if="pending" class="shipper-copy" role="status">正在添加附件…</text>
      <text v-else-if="error" class="shipper-copy" role="alert">{{ error }}</text>
      <text class="shipper-copy">{{ imagesOnly ? '图片' : '图片、PDF、Word、Excel' }}，每份最多 20 MB。上传后持链接可查看，请先遮挡敏感信息。</text>
      <MobileConfirmDialog v-model="removing" title="移除此附件？" message="仅从当前单据移除，资源库保留原文件。" confirm-text="移除" @confirm="remove" />
    </template>
    <MobileImagePreview ref="viewer" />
  </view>
</template>

<style scoped>
.file-preview { display:flex; flex:1; min-width:0; flex-direction:row; align-items:center; justify-content:flex-start; min-height:44px; text-align:left; }
.file-thumb { width:40px; height:40px; flex-shrink:0; border-radius:8px; }
.file-name { flex:1; min-width:0; margin-left:10px; white-space:normal; overflow-wrap:anywhere; text-align:left; }
</style>
