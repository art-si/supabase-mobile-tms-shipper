<script setup lang="ts">
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import { computed, nextTick, reactive, ref } from 'vue'
import { onBackPress, onLoad, onShow } from '@dcloudio/uni-app'
// #ifndef H5
import { onReachBottom } from '@dcloudio/uni-app'
// #endif
import { useLocalList } from '@mobile-core/local-list'
import { usePullDownRefresh } from '@mobile-core/pull-down-refresh'
import type { SavedItem, SavedItemKind, ShipmentContact } from '@/api/types'
import { userMessage } from '@/api/supabase'
import { usePageTheme } from '@/composables/usePageTheme'
import { usePageResource, useShipper } from '@/composables/useShipper'
import { isContactPhone, normalizeContact } from '@/utils/orders'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileIcon from '@mobile-core/components/MobileIcon.vue'
import MobileListFooter from '@mobile-core/components/MobileListFooter.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { revealControl, revealField, usePageFieldKeyboard } from '@mobile-core/form-focus'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'

const { theme, themeName } = usePageTheme()
const { auth, savedItems, saveItem, deleteItem } = useShipper()
const kind = ref<SavedItemKind>('cargo')
const title = computed(() => kind.value === 'cargo' ? '常用货物' : '地址')
const isAddress = computed(() => kind.value === 'address')
const { data, busy, error, load, reset } = usePageResource(
  () => savedItems(kind.value), '资料加载失败，请重新加载。'
)
const { rows: visibleItems, more: hasMore, autoKey, append } = useLocalList(() => data.value ?? [])
const editing = ref(false)
const id = ref('')
const itemTitle = ref('')
const contact = reactive<ShipmentContact>({ name: '', phone: '', address: '' })
const validated = ref(false)
const errors = computed<Record<string, string>>(() => {
  const next: Record<string, string> = {}
  if (!validated.value) return next
  if (!itemTitle.value.trim()) next.title = isAddress.value ? '请输入地址名称。' : '请输入货物名称。'
  if (isAddress.value) {
    const normalized = normalizeContact(contact)
    if (!normalized.name) next.name = '请输入联系人。'
    if (!isContactPhone(normalized.phone)) next.phone = '请输入有效联系电话。'
    if (!normalized.address) next.address = '请输入详细地址。'
  }
  return next
})
const focused = ref('')
const { adjustPosition, keyboardInset, fieldKeyboard } = usePageFieldKeyboard(() => editing.value)
const saving = ref(false)
const editorError = ref('')
const deleteError = ref<{ id: string; message: string }>()
const discardOpen = ref(false)
const deleteOpen = ref(false)
const pendingDelete = ref<SavedItem>()
const addControlId = 'saved-add'
const editControlId = (id: string) => `saved-edit-${id}`
const retryControlId = (id: string) => `saved-retry-${id}`
let editorBaseline = ''
let discardedEditorOpener = ''
let deleteReturnControl = ''
let contextVersion = 0

function readQuery(query?: Record<string, unknown>) {
  const next = query?.kind === 'address' ? 'address' : 'cargo'
  if (kind.value === next) return false
  contextVersion++
  kind.value = next
  editing.value = false
  saving.value = false
  discardOpen.value = false
  discardedEditorOpener = ''
  deleteOpen.value = false
  pendingDelete.value = undefined
  deleteReturnControl = ''
  editorError.value = ''
  deleteError.value = undefined
  reset()
  return true
}

onLoad(readQuery)
watchMobilePageQuery('/pages/mine/Saved', (query) => {
  if (readQuery(query)) refresh()
})
onShow(refresh)
function refresh() {
  if (auth.guard() && !auth.staff) return load()
}
function listReady() {
  return !auth.staff && !editing.value && !saving.value && !discardOpen.value && !deleteOpen.value && !busy.value
}
usePullDownRefresh(refresh, listReady)
// #ifndef H5
onReachBottom(() => { if (listReady()) append() })
// #endif
function start(item?: SavedItem) {
  if (saving.value) return
  id.value = item?.id || ''
  itemTitle.value = item?.title || ''
  Object.assign(contact, item?.contact || { name: '', phone: '', address: '' })
  validated.value = false
  focused.value = ''
  editorError.value = ''
  editorBaseline = editorSnapshot()
  editing.value = true
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}

function editorSnapshot() {
  return JSON.stringify([itemTitle.value.trim(), isAddress.value ? normalizeContact(contact) : null])
}

function editorOpener() { return id.value ? editControlId(id.value) : addControlId }

function resetEditor() {
  editing.value = false
  editorError.value = ''
}

function closeEditor(returnId = editorOpener()) {
  resetEditor()
  void revealControl(returnId)
}

function discardEditor() {
  discardedEditorOpener = editorOpener()
  resetEditor()
}

function restoreDiscardFocus() {
  const target = discardedEditorOpener
  discardedEditorOpener = ''
  if (target && !editing.value) void revealControl(target)
}

function cancelEditing() {
  if (saving.value || discardOpen.value) return
  if (editorSnapshot() !== editorBaseline) discardOpen.value = true
  else closeEditor()
}

async function confirmBack() {
  if (saving.value || discardOpen.value || deleteOpen.value) return false
  if (!editing.value) return true
  cancelEditing()
  return false
}

// #ifdef H5
onBackPress(() => {
  if (saving.value) return true
  if (discardOpen.value) {
    discardOpen.value = false
    return true
  }
  if (deleteOpen.value) {
    deleteOpen.value = false
    return true
  }
  if (!editing.value) return false
  cancelEditing()
  return true
})
// #endif

async function save() {
  if (saving.value) return
  validated.value = true
  const firstError = Object.keys(errors.value)[0]
  if (firstError) {
    focused.value = ''
    await nextTick()
    focused.value = firstError
    await revealField(`saved-${firstError}`)
    return
  }
  saving.value = true
  editorError.value = ''
  const version = contextVersion
  try {
    const item = await saveItem(kind.value, {
      id: id.value || undefined, title: itemTitle.value.trim(), contact: isAddress.value ? normalizeContact(contact) : null
    })
    if (version === contextVersion) {
      data.value = [item, ...(data.value || []).filter((row) => row.id !== item.id)]
      closeEditor(editControlId(item.id))
    }
  } catch (cause) {
    if (version === contextVersion) editorError.value = userMessage(cause, '保存失败，已保留填写内容。请重试。')
  } finally {
    if (version === contextVersion) saving.value = false
  }
}

function requestDelete(item: SavedItem) {
  if (saving.value) return
  deleteReturnControl = ''
  pendingDelete.value = item
  deleteOpen.value = true
}

async function remove() {
  const item = pendingDelete.value
  if (!item || saving.value) return
  saving.value = true
  deleteError.value = undefined
  const version = contextVersion
  try {
    await deleteItem(kind.value, item.id)
    if (version !== contextVersion) return
    data.value = (data.value || []).filter((row) => row.id !== item.id)
    deleteReturnControl = addControlId
  } catch (cause) {
    if (version === contextVersion) {
      deleteError.value = { id: item.id, message: userMessage(cause, '删除失败，资料仍保留。') }
      deleteReturnControl = retryControlId(item.id)
    }
  } finally {
    if (version === contextVersion) {
      saving.value = false
      deleteOpen.value = false
    }
  }
}

function restoreDeleteFocus() {
  if (deleteOpen.value) return
  pendingDelete.value = undefined
  const target = deleteReturnControl
  deleteReturnControl = ''
  if (target) void revealControl(target)
}
</script>

<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact', 'page shipper-page', themeName, editing ? 'mobile-operation-form' : '']">
    <MobileTopBar capsule="always" :title="title" show-back back-fallback="/pages/mine/index" guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <text v-if="auth.staff" class="shipper-copy">请从「我的」打开所属业务工作台。</text>
      <template v-else>
        <view v-if="editing" class="card shipper-card shipper-stack">
          <view class="shipper-heading">
            <text class="section-title" role="heading" aria-level="2">{{ id ? '编辑' : '新增' }}{{ isAddress ? '地址' : '货物' }}</text>
            <MobileAction variant="link" class="shipper-inline" :disabled="saving" @click="cancelEditing">取消</MobileAction>
          </view>
          <MobileField
            v-model="itemTitle" field="saved-title" :label="isAddress ? '地址名称' : '货物名称'"
            :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'saved-title')"
            :placeholder="isAddress ? '例如临平发货仓…' : '例如包装纸箱…'"
            :disabled="saving" :error="errors.title" :focus="focused === 'title'" required
          />
          <template v-if="isAddress">
            <view class="saved-contact shipper-contact-fields">
              <MobileField class="mobile-form-pair__full shipper-contact-name"
                v-model="contact.name" field="saved-name" label="联系人" placeholder="姓名…" :maxlength="60"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'saved-name')"
                :disabled="saving" :error="errors.name" :focus="focused === 'name'" required
              />
              <MobileField class="mobile-form-pair__full"
                v-model="contact.phone" field="saved-phone" label="联系电话" inputmode="tel" placeholder="手机或座机…"
                :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'saved-phone')"
                :maxlength="24" :disabled="saving" :error="errors.phone" :focus="focused === 'phone'" required
              />
            </view>
            <MobileField
              v-model="contact.address" field="saved-address" label="详细地址" placeholder="省市区、街道及门牌…"
              :adjust-position="adjustPosition" @keyboard="fieldKeyboard($event, 'saved-address')"
              :maxlength="240" :disabled="saving" :error="errors.address" :focus="focused === 'address'" multiline :multiline-rows="2" :multiline-min-height="68" required
            />
          </template>
          <text v-if="editorError" class="shipper-error" role="alert">{{ editorError }}</text>
          <MobileAction class="tms-primary-action saved-edit-save" tone="primary" block :aria-busy="saving" :disabled="saving" @click="save">
            {{ saving ? '正在保存…' : '保存' }}
          </MobileAction>
        </view>
        <MobilePageSkeleton v-else-if="busy || error" label="正在加载资料…" :error="error" @retry="refresh" />
        <template v-else>
          <MobileAction :id="addControlId" variant="link" :disabled="saving" @click="start()">
            {{ isAddress ? '新增地址' : '新增货物' }}
          </MobileAction>
          <view v-if="data?.length" class="mobile-group">
            <view v-for="item in visibleItems" :key="item.id" class="mobile-row mobile-row--static saved-item">
              <MobileAction :id="editControlId(item.id)" class="saved-entry" :disabled="saving" :aria-label="`编辑 ${item.title}`" @click="start(item)">
                <view class="mobile-row__icon"><MobileIcon :name="isAddress ? 'location' : 'box'" size="17px" /></view>
                <view class="mobile-row__body">
                  <text class="mobile-row__label">{{ item.title }}</text>
                  <template v-if="item.contact">
                    <text class="mobile-row__detail">{{ item.contact.name }} · {{ item.contact.phone }}</text>
                    <text class="mobile-row__detail">{{ item.contact.address }}</text>
                  </template>
                </view>
                <MobileIcon class="mobile-row__chevron" name="chevron" size="13px" />
              </MobileAction>
              <MobileAction class="saved-delete" tone="danger" variant="link" :disabled="saving" :aria-label="`删除 ${item.title}`" @click="requestDelete(item)">删除</MobileAction>
              <view v-if="deleteError?.id === item.id" class="saved-delete-error">
                <text class="shipper-error saved-delete-error__message" role="alert">{{ deleteError.message }}</text>
                <MobileAction
                  :id="retryControlId(item.id)" variant="link" class="shipper-inline saved-delete-error__retry" :disabled="saving"
                  :aria-label="`重试删除 ${item.title}`" @click="requestDelete(item)"
                >重试删除</MobileAction>
              </view>
            </view>
          </view>
          <MobileListFooter v-if="hasMore" auto-load can-load-more :auto-load-key="autoKey"
            :count="visibleItems.length" :total="data?.length" @more="append" />
          <MobileEmptyState
            v-if="!data?.length" class="shipper-card" :icon="isAddress ? 'location' : 'box'" :title="`暂无${title}`"
            description="保存后可在发货时快速选用。"
          />
        </template>
      </template>
    </view>
    <!-- #ifdef APP-HARMONY && VUE3-VAPOR -->
    <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
    <!-- #endif -->
    <MobileConfirmDialog
      v-model="deleteOpen" :title="isAddress ? '删除常用地址' : '删除常用货物'"
      :confirm-text="saving ? '正在删除…' : '删除'" :busy="saving" keep-open-on-confirm
      :message="pendingDelete ? `确认删除「${pendingDelete.title}」？` : undefined"
      @confirm="remove" @after-close="restoreDeleteFocus"
    />
    <MobileConfirmDialog
      v-model="discardOpen" title="放弃未保存的修改？" message="本次填写的内容不会保存。"
      cancel-text="继续编辑" confirm-text="放弃修改" @confirm="discardEditor" @after-close="restoreDiscardFocus"
    />
  </MobileWorkspace>
</template>

<style scoped lang="scss">
@use '@mobile-core/styles/native-layout';
.mobile-row.saved-item {
  @include native-layout.grid-flow(row);
  flex-wrap: wrap;
  grid-template-columns: minmax(0, 1fr) auto;
  padding-block: 4px;
}
.saved-entry {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 48px;
  align-items: center;
  padding-block: 8px;
}
.saved-delete {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: var(--mobile-touch-min);
  min-height: var(--mobile-touch-min);
  color: var(--tms-red-strong);
  font-size: var(--mobile-type-label);
}
.saved-delete-error {
  display: flex;
  grid-column: 1 / -1;
  flex-wrap: wrap;
  align-items: center;
  padding: 2px 8px 2px 10px;
  border-radius: var(--mobile-control-radius);
  background: var(--tms-red-soft);
}
.saved-delete-error__message { flex: 1 1 120px; min-width: 0; overflow-wrap: anywhere; }
.saved-delete-error__retry { padding-inline: 8px; }

/* #ifndef APP && VUE3-VAPOR */
.mobile-row.saved-item { gap: 4px 8px; }
.saved-entry { gap: 10px; }
.saved-delete-error { gap: 4px 12px; }
/* #endif */
/* #ifdef APP && VUE3-VAPOR */
.saved-contact { margin-top: 8px; margin-bottom: 8px; }
.saved-edit-save { margin-top: 12px; }
.saved-delete { margin-left: 8px; }
.saved-delete-error { width: 100%; margin-top: 4px; }
.saved-delete-error__retry { margin-left: 12px; }
/* #endif */
</style>
