<script setup lang="ts">
import { computed, ref, shallowRef, watch, onScopeDispose } from 'vue'
import { onLoad, onShow } from '@dcloudio/uni-app'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { watchMobilePageQuery } from '@mobile-core/watchMobilePageQuery'
import { usePageFieldKeyboard, revealControl, revealField } from '@mobile-core/form-focus'
import MobileWorkspace from '@mobile-core/components/MobileWorkspace.vue'
import MobileTopBar from '@mobile-core/components/MobileTopBar.vue'
import MobileAction from '@mobile-core/components/MobileAction.vue'
import MobileField from '@mobile-core/components/MobileField.vue'
import MobileSelect from '@mobile-core/components/MobileSelect.vue'
import MobileDateField from '@mobile-core/components/MobileDateField.vue'
import MobileEmptyState from '@mobile-core/components/MobileEmptyState.vue'
import MobileGlassCard from '@mobile-core/components/MobileGlassCard.vue'
import MobileConfirmDialog from '@mobile-core/components/MobileConfirmDialog.vue'
import MasterDataDeleteGuard from '@mobile-core/components/MasterDataDeleteGuard.vue'
import MobilePageSkeleton from '@mobile-core/components/MobilePageSkeleton.vue'
import { usePageTheme } from '@/composables/usePageTheme'
import { useAuthStore } from '@/stores/auth'
import { staffTenant } from '@/api/finance/settlement'
import { ApiError, userMessage } from '@/api/supabase'
import type { Row } from '@/api/business'
import { getMaster, masterDictionary, oldLookupLabel, saveMaster, deleteReferences, deleteMaster } from '@/api/directory/master-data'
import { fieldError, fieldValue, isMasterKind, masterFields, masterNames, hasMasterButton, recordTitle, valueText,
  type MasterAction, type MasterKind, type MasterOption, type Field } from '@/utils/records/master-data'
import MasterLookup from '@/components/business/records/MasterLookup/index.vue'

const auth = useAuthStore()
const { theme, themeName } = usePageTheme()
const kind = ref<MasterKind>()
const id = ref('')
const create = ref(false)
const invite = ref(false)
const editing = ref(false)
const ready = ref(false)
const denied = ref(false)
const error = ref('')
const warning = ref('')
const busy = ref(false)
const saving = ref(false)
const removing = ref(false)
const deleting = ref(false)
const uncertain = ref(false)
const leaveOpen = ref(false)
let resolveLeave: ((allowed: boolean) => void) | undefined
const tenant = ref('')
const record = shallowRef<Row>({})
const values = ref<Record<string,string>>({})
const selections = ref<Record<string, MasterOption>>({})
const original = ref<Record<string,string>>({})
const tractors = ref<MasterOption[]>([])
const initialTractors = ref('')
const defaultTractor = ref('')
const waypoints = ref<MasterOption[]>([])
const originalWaypoints = ref('')
const changedWaypoints = computed(() => kind.value === 'route' && JSON.stringify(waypoints.value.map(stop => stop.id)) !== originalWaypoints.value)
const options = ref<Record<string, MasterOption[]>>({})
const validated = ref(false)
const { adjustPosition, keyboardInset, fieldKeyboard } = usePageFieldKeyboard(() => editing.value)
let serial = 0
const fields = computed(() => kind.value ? masterFields(kind.value, create.value, values.value, record.value, invite.value, !editing.value) : [])
const name = computed(() => kind.value ? masterNames[kind.value] : '资料')
const title = computed(() => invite.value ? '邀请司机' : create.value ? '新增' + name.value : editing.value ? '编辑' + name.value : name.value + '详情')
const scope = computed(() => ({ tenant: tenant.value, kind: kind.value, ownership: values.value.vehicle_ownership,
  carrier: values.value.vehicle_ownership === 'carrier' ? values.value.carrier_id : undefined, recordId: id.value }))
function permission(action: MasterAction) {
  if (!kind.value || !auth.staff || !auth.permits(kind.value)) return false
  return hasMasterButton(kind.value, action, auth.staffButtons)
}
function readQuery(query?: Record<string, unknown>) {
  const nextKind = isMasterKind(query?.key) ? query.key : undefined
  const nextId = typeof query?.id === 'string' && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(query.id) ? query.id : ''
  const nextInvite = nextKind === 'driver' && query?.invite === '1' && !query.id
  const nextCreate = !query?.id && (query?.create === '1' || nextInvite)
  if (nextKind === kind.value && nextId === id.value && nextCreate === create.value && nextInvite === invite.value) return false
  serial++; settleLeave(false); leaveOpen.value = removing.value = uncertain.value = false
  kind.value = nextKind; id.value = nextId; create.value = nextCreate; invite.value = nextInvite
  ready.value = false; record.value = {}; tractors.value = []; waypoints.value = []
  return true
}
onLoad(readQuery)
watchMobilePageQuery('/pages/mine/MasterRecord', query => { if (readQuery(query)) void load() })
watch(() => auth.session?.user.id, () => { serial++; ready.value = false; values.value = {}; record.value = {}; denied.value = true }, {flush:'sync'})
onScopeDispose(() => { serial++; settleLeave(false) })
function confirmBack() {
  if (saving.value || deleting.value || leaveOpen.value) return Promise.resolve(false)
  const changed = editing.value && (Object.keys(values.value).some(k => (values.value[k] || '') !== (original.value[k] || '')) || changedTractors.value || changedWaypoints.value)
  if (!changed || uncertain.value) return Promise.resolve(true)
  return new Promise<boolean>(resolve => { resolveLeave = resolve; leaveOpen.value = true })
}
function settleLeave(allowed: boolean) { resolveLeave?.(allowed); resolveLeave = undefined }
async function cancelEdit() { if (await confirmBack()) void load() }
function fieldLabel(f: Field) {
  if (f.lookup) return selections.value[f.key]?.name || (values.value[f.key] ? '已选' + f.label : '')
  return options.value[f.key]?.find(option => option.id === values.value[f.key])?.name || values.value[f.key] || ''
}
const heading = computed(() => kind.value ? recordTitle(kind.value, record.value) : '')
const headingFields = ['address_short_name', 'driver_name', 'route_name', 'plate_no']
const facts = computed(() => fields.value
  .map(field => ({ key: field.key, label: field.label, value: fieldLabel(field) }))
  .filter(f => f.value && !(headingFields.includes(f.key) && f.value === heading.value)))
const changedTractors = computed(() => kind.value === 'trailer' && JSON.stringify([tractors.value.map(row => row.id), defaultTractor.value]) !== initialTractors.value)
function addTractor(option: MasterOption) {
  if (!option.id || tractors.value.some(row => row.id === option.id)) return
  if (tractors.value.length >= 100) { warning.value = '每辆挂车最多关联 100 辆牵引车。'; return }
  tractors.value.push(option)
  if (!defaultTractor.value) defaultTractor.value = option.id
}
function focusRelated(field: string, count: number, index: number) {
  // #ifdef H5
  void revealControl(count ? field + '-' + Math.min(index, count - 1) : field)
  // #endif
}
function unlinkTractor(id: string, index: number) {
  tractors.value = tractors.value.filter(row => row.id !== id)
  if (defaultTractor.value === id) defaultTractor.value = tractors.value[0]?.id || ''
  focusRelated('master-tractors', tractors.value.length, index)
}
function addStop(stop: MasterOption) {
  if (waypoints.value.length < 3 && !waypoints.value.some(existing => existing.id === stop.id)) waypoints.value.push(stop)
}
function moveStop(index: number) {
  if (index <= 0) return
  waypoints.value.splice(index - 1, 2, waypoints.value[index], waypoints.value[index - 1])
  focusRelated('master-waypoints', waypoints.value.length, index - 1)
}
function removeStop(index: number) {
  waypoints.value.splice(index, 1)
  focusRelated('master-waypoints', waypoints.value.length, index)
}
function select(f: Field, option: MasterOption) {
  values.value[f.key] = option.id
  selections.value[f.key] = option
  if (kind.value === 'vehicle' && f.key === 'carrier_id') { values.value.primary_driver_id = ''; delete selections.value.primary_driver_id }
}
function validation(f: Field) {
  if (!validated.value || (!create.value && values.value[f.key] === original.value[f.key])) return ''
  const value = values.value[f.key] || ''
  if (value && (f.choices || f.dict) && !options.value[f.key]?.some(option => option.id === value && !option.disabled)) return '请重新选择有效的' + f.label
  return fieldError(f, value)
}
async function load() {
  if (!auth.guard()) return
  const seq = ++serial
  const target = kind.value
  busy.value = true; ready.value = false; error.value = warning.value = ''; denied.value = false
  try {
    if (auth.staff) await auth.loadStaffAccess(true)
    if (seq !== serial) return
    if (!target || (!id.value && !create.value) || !permission(invite.value ? 'Invite' : create.value ? 'Add' : 'View')) { denied.value = true; return }
    const uid = auth.session?.user.id
    if (!uid) throw new ApiError(401,'')
    const row = id.value ? await auth.authenticated(token => getMaster(token, target, id.value)) : {}
    const currentTenant = valueText(row.tenant_id) || await auth.authenticated(token => staffTenant(token, uid))
    if (seq !== serial) return
    tenant.value = currentTenant; record.value = row
    if (target === 'route') {
      waypoints.value = (Array.isArray(row.waypoints) ? row.waypoints : []).map((stop: Row) => ({id:valueText(stop.id),name:valueText(stop.name)}))
      originalWaypoints.value = JSON.stringify(waypoints.value.map(stop => stop.id))
    }
    if (target === 'trailer') {
      tractors.value = (Array.isArray(row.tractors) ? row.tractors : []).flatMap((item: Row) => valueText(item.id) ? [{id:valueText(item.id),name:valueText(item.plate_no) || '牵引车'}] : [])
      defaultTractor.value = valueText(row.default_tractor_id)
      initialTractors.value = JSON.stringify([tractors.value.map(option => option.id), defaultTractor.value])
    }
    values.value = {}; selections.value = {}; options.value = {}; validated.value = false
    editing.value = create.value
    const visible = masterFields(target, create.value, { driver_ownership: 'carrier', vehicle_ownership: 'carrier', ownership: 'carrier' }, row, invite.value, true)
    for (const f of visible) {
      values.value[f.key] = fieldValue(row, f, create.value)
      if (f.lookup) selections.value[f.key] = { id: values.value[f.key], name: oldLookupLabel(f, row) }
    }
    const picks = await auth.authenticated(token => Promise.all(visible.filter(f => f.choices || f.dict).map(async f =>
      [f.key, await masterDictionary(token, f, create.value ? '' : values.value[f.key])] as const)))
    if (seq !== serial) return
    options.value = Object.fromEntries(picks)
    if (create.value) for (const [key, items] of picks) {
      if (values.value[key] && !items.some(option => option.id === values.value[key] && !option.disabled)) values.value[key] = ''
    }
    original.value = { ...values.value }
    ready.value = true
  } catch (cause) { if (seq === serial) error.value = userMessage(cause, '资料加载失败，请重新加载。') }
  finally { if (seq === serial) busy.value = false }
}
onShow(() => { if (!ready.value && !busy.value) void load() })
async function check(action: MasterAction) {
  if (!kind.value || !auth.staff || !await auth.checkWorkspaceAccess(kind.value) || !permission(action)) throw new ApiError(403,'')
}
function leave() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else uni.redirectTo({ url: '/pages/mine/Master?key=' + kind.value })
}
async function submit() {
  if (saving.value || uncertain.value || !editing.value || !kind.value) return
  const target = kind.value, seq = serial
  validated.value = true
  warning.value = ''
  const invalid = fields.value.find(validation)
  if (invalid) {
    void revealField('master-' + invalid.key)
    return
  }
  const payload: Row = {}
  for (const f of fields.value) {
    const value = (values.value[f.key] || '').trim()
    if (!(create.value ? value : value !== (original.value[f.key] || ''))) continue
    payload[f.key] = f.type === 'bool' ? value === 'true' : f.type === 'number' && value ? Number(value) : value || null
  }
  if (!create.value && (payload.ownership || payload.vehicle_ownership) && !fields.value.some(f => f.key === 'carrier_id')) {
    payload.carrier_id = null
    if (target === 'vehicle') payload.primary_driver_id = null
  }
  if (target === 'address' && !create.value && ('address_detail' in payload || 'region' in payload)) {
    Object.assign(payload, { longitude: null, latitude: null, region_adcode: null, coordinate_status: 'pending', coordinate_source: null, geocoded_at: null, geocode_provider: null })
  }
  if (changedTractors.value) {
    payload.tractor_ids = tractors.value.map(row => row.id)
    payload.default_tractor_id = defaultTractor.value || null
  }
  if (changedWaypoints.value) payload.waypoint_station_ids = waypoints.value.map(stop => stop.id)
  if (!Object.keys(payload).length) { editing.value = false; return }
  saving.value = true
  let sent = false
  try {
    await check(invite.value ? 'Invite' : create.value ? 'Add' : 'Edit')
    if (seq !== serial) return
    await auth.authenticated(token => {
      if (seq !== serial) throw new ApiError(401,'')
      sent = true
      return saveMaster(token, target, tenant.value, id.value, payload, invite.value)
    }, { retryUnauthorized: false })
    if (seq !== serial) return
    showMobileNotice({ title: invite.value ? '司机邀请已登记' : '资料已保存', kind: 'success' })
    if (create.value) leave()
    else await load()
  } catch (cause) {
    if (seq !== serial) return
    uncertain.value = create.value && sent && (!(cause instanceof ApiError) || !cause.status || cause.status >= 500)
    warning.value = uncertain.value ? '保存结果尚未确认，请返回列表核对后再操作。' : cause instanceof ApiError && cause.code === '23505' ? '资料已存在，请核对名称、编码或车牌。'
      : userMessage(cause,'保存未完成，请核对必填资料、所属租户和关联记录后再试。')
  } finally { saving.value = false }
}
async function inspectDelete() {
  const target = kind.value
  await check('Delete')
  if (!target) throw new ApiError(403,'')
  return auth.authenticated(token => deleteReferences(token, target, id.value))
}
async function remove() {
  const target = kind.value
  await check('Delete')
  if (!target) throw new ApiError(403,'')
  await auth.authenticated(token => deleteMaster(token, target, tenant.value, id.value), { retryUnauthorized: false })
}
</script>
<template>
  <MobileWorkspace :workbench-preset="theme.preset" :container-class="['mobile-compact','page shipper-page mobile-page mobile-operation-form',themeName]">
    <MobileTopBar capsule="always" :title="title" show-back back-fallback="/pages/mine/index" guard-system-back :confirm-back="confirmBack" />
    <view class="shipper-content" role="main">
      <MobileEmptyState v-if="denied" icon="lock" title="暂无此项权限" description="请联系管理员核对资料权限。" />
      <MobilePageSkeleton v-else-if="busy || error || !ready" :error="error" label="正在加载资料…" @retry="load" />
      <template v-else-if="editing">
        <view class="card shipper-card shipper-stack">
          <template v-for="f in fields" :key="f.key">
            <MobileField v-if="f.lookup || f.choices || f.dict" :field="'master-' + f.key" :label="f.label" :required="f.required" :error="validation(f)">
              <MasterLookup v-if="f.lookup" :field="'master-' + f.key" :label="f.label" :source="f.lookup" :scope="scope" :model-value="values[f.key] || ''"
                :selected-name="selections[f.key]?.name" :selected-detail="selections[f.key]?.detail" :required="f.required" :disabled="saving" @select="select(f,$event)" />
              <MobileSelect v-else v-model="values[f.key]" :field="'master-' + f.key" :options="options[f.key] || []" :label="f.label" :placeholder="'选择' + f.label" :clearable="!f.required" :disabled="saving" />
            </MobileField>
            <MobileDateField v-else-if="f.type === 'date'" v-model="values[f.key]" :field="'master-' + f.key" :label="f.label" :required="f.required" :error="validation(f)" :disabled="saving" />
            <MobileField v-else v-model="values[f.key]" :field="'master-' + f.key" :label="f.label" :required="f.required" :maxlength="f.max || 120"
              :placeholder="'填写' + f.label" :error="validation(f)" :multiline="f.key === 'remark' || f.key === 'address_detail'"
              :inputmode="f.type === 'number' ? 'decimal' : f.type === 'tel' ? 'tel' : 'text'" :adjust-position="adjustPosition" :disabled="saving" @keyboard="fieldKeyboard($event, 'master-' + f.key)" />
          </template>
          <template v-if="kind === 'route'">
            <MobileField field="master-waypoints" label="途经站" hint="按行车顺序，最多选择三站。">
              <MasterLookup field="master-waypoints" label="途经站" source="waypoint" :scope="scope" :added="waypoints" model-value="" :disabled="saving || waypoints.length >= 3" @select="addStop" />
            </MobileField>
            <view v-if="waypoints.length" class="mobile-group">
              <view v-for="(stop,i) in waypoints" :key="stop.id" class="mobile-row mobile-row--static">
                <view class="mobile-row__body">
                  <text :id="'master-waypoints-' + i" tabindex="-1" class="mobile-row__label master-label">{{ i + 1 }}. {{ stop.name }}</text>
                  <text v-if="stop.detail" class="mobile-row__detail master-label">{{ stop.detail }}</text>
                </view>
                <MobileAction v-if="i > 0" variant="link" :disabled="saving" :aria-label="'上移' + stop.name" @click="moveStop(i)">上移</MobileAction>
                <MobileAction tone="danger" variant="link" :disabled="saving" :aria-label="'移除' + stop.name" @click="removeStop(i)">移除</MobileAction>
              </view>
            </view>
          </template>
          <template v-if="kind === 'trailer'">
            <MobileField field="master-tractors" label="关联牵引车">
              <MasterLookup field="master-tractors" label="牵引车" source="tractor" :scope="scope" :added="tractors" model-value="" :disabled="saving" @select="addTractor" />
            </MobileField>
            <view v-if="tractors.length" class="mobile-group">
              <view v-for="(tractor,i) in tractors" :key="tractor.id" class="mobile-row mobile-row--static">
                <text :id="'master-tractors-' + i" tabindex="-1" class="mobile-row__body mobile-row__label master-label">{{ tractor.name }}</text>
                <MobileAction tone="danger" variant="link" :disabled="saving" :aria-label="'移除' + tractor.name" @click="unlinkTractor(tractor.id,i)">移除</MobileAction>
              </view>
            </view>
            <MobileField v-if="tractors.length" field="master-default-tractor" label="默认牵引车">
              <MobileSelect v-model="defaultTractor" field="master-default-tractor" :options="tractors" label="默认牵引车" placeholder="选择默认牵引车" :clearable="false" :disabled="saving" />
            </MobileField>
          </template>
        </view>
        <text v-if="warning" role="alert" class="shipper-error">{{ warning }}</text>
        <MobileAction v-if="uncertain" block variant="link" @click="leave">返回列表核对</MobileAction>
        <MobileAction v-else block tone="primary" :disabled="saving" :aria-busy="saving" @click="submit">{{ saving ? '正在保存…' : invite ? '登记邀请' : '保存' }}</MobileAction>
        <MobileAction v-if="!create" block variant="link" :disabled="saving" @click="cancelEdit">取消编辑</MobileAction>
      </template>
      <template v-else-if="kind">
        <MobileGlassCard grouped>
          <view class="mobile-row mobile-row--static"><text class="mobile-row__label master-label" role="heading" aria-level="2">{{ heading }}</text></view>
          <view v-for="fact in facts" :key="fact.key" class="mobile-row mobile-row--static">
            <view class="mobile-row__body"><text class="mobile-row__detail">{{ fact.label }}</text><text class="mobile-row__label master-label">{{ fact.value }}</text></view>
          </view>
          <view v-for="tractor in tractors" :key="tractor.id" class="mobile-row mobile-row--static">
            <view class="mobile-row__body"><text class="mobile-row__detail">{{ tractor.id === defaultTractor ? '默认牵引车' : '关联牵引车' }}</text><text class="mobile-row__label master-label">{{ tractor.name }}</text></view>
          </view>
          <view v-for="(stop,i) in waypoints" :key="stop.id" class="mobile-row mobile-row--static">
            <view class="mobile-row__body"><text class="mobile-row__detail">途经站 {{ i + 1 }}</text><text class="mobile-row__label master-label">{{ stop.name }}</text></view>
          </view>
        </MobileGlassCard>
        <MobileAction v-if="permission('Edit')" block tone="primary" :disabled="deleting" @click="editing = true">编辑资料</MobileAction>
        <MobileAction v-if="permission('Delete')" block tone="danger" variant="link" @click="removing = true">删除资料</MobileAction>
      </template>
      <!-- #ifdef APP-HARMONY && VUE3-VAPOR -->
      <view v-if="keyboardInset" :style="{ height: keyboardInset + 'px' }" aria-hidden="true" />
      <!-- #endif -->
    </view>
    <MasterDataDeleteGuard v-model="removing" :target="id" :title="'删除' + name" :message="kind ? '确认删除「' + recordTitle(kind,record) + '」？' : ''"
      :inspect="inspectDelete" :remove="remove" @busy="deleting = $event" @done="leave" />
    <MobileConfirmDialog v-model="leaveOpen" title="放弃未保存的资料？" confirm-text="放弃" cancel-text="继续填写" @confirm="settleLeave(true)" @cancel="settleLeave(false)" />
  </MobileWorkspace>
</template>
<style scoped>
.master-label { white-space: normal; overflow-wrap: anywhere; }
</style>
