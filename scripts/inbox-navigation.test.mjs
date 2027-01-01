import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, source, vue } from './page-controls.mjs'

const { isRecordId } = await core('record-id.ts')
const { createLatestRequest } = await core('latest-request.ts')
const path = 'pages/message/index.vue'
const script = section('stores/inbox.ts', 'export function messageKey(', 'export function isTodo(') +
  section('api/messages/message-links.ts', 'function recordId(', 'export function relatedWorkspace(') +
  section('api/messages/message-links.ts', 'export function certificateTarget(', 'export type CertificateTarget') +
  section(path, 'const selected =')

const certificateId = '10000000-0000-4000-8000-000000000001'
const subjectId = '20000000-0000-4000-8000-000000000002'
const reminder = {
  id: 'a', staff: { category: 'notice', routePath: '/vms/certificate-center',
    routeQuery: { certificateId, subjectType: 'driver', subjectId } }
}

function mount(t) {
  const { ref, reactive } = vue
  const auth = reactive({
    staff: true, guard: () => true,
    staffButtons: ['CertificateCenter:View', 'CertificateCenter:Add']
  })
  const navigations = [], appends = [], onShow = []
  const data = ref([reminder]), cursor = ref(), moreError = ref(''), unreadOnly = ref(false)
  const inbox = reactive({ owner: 'first', append: () => appends.push(cursor.value.id) })
  const page = controls(t, script, `
    category, pageShown, selected, detailOpen, expandedDetail, actionError,
    showList, renewCertificate, resumeReminder, pause`, {
    auth, inbox, cursor, moreError, unreadOnly, data, createLatestRequest, isRecordId,
    busy: ref(false), loadingMore: ref(false), error: ref(''),
    uni: { navigateTo: options => navigations.push(options), getWindowInfo: () => ({ windowHeight: 640 }) },
    onShow: fn => onShow.push(fn), onHide() {}, onReachBottom() {},
    useShipmentRefresh: () => ({ invalidate() {} }), usePullDownRefresh() {},
    useDisplaySettings() {}, useDetailSheetHeight: () => ({})
  })
  function renew() {
    page.selected.value = reminder
    page.detailOpen.value = true
    page.renewCertificate()
    assert.equal(page.detailOpen.value, false)
    assert.equal(navigations.length, 0)
    assert.ok(onShow.includes(page.resumeReminder))
    page.showList()
    assert.equal(navigations.length, 1)
    assert.equal(page.selected.value, undefined)
  }
  return { ...page, data, cursor, moreError, unreadOnly, auth, inbox, renew, navigations, appends }
}

test('renewal returns to the same detail without reinserting a read row into the unread filter', t => {
  assert.match(source(path), /@after-leave="showList"/)
  const page = mount(t)
  page.unreadOnly.value = true
  page.renew()
  assert.equal(page.navigations[0].url,
    `/pages/message/RenewCertificate?id=${certificateId}&subjectType=driver&subjectId=${subjectId}`)
  page.data.value = []
  page.resumeReminder()
  assert.equal(page.detailOpen.value, true)
  assert.equal(page.expandedDetail.value, true)
  assert.deepEqual(page.selected.value, reminder)
  assert.deepEqual(page.data.value, [])
  page.detailOpen.value = false
  page.resumeReminder()
  assert.equal(page.detailOpen.value, false)
})

test('return uses refreshed data and discards pending reminders on owner, access or list reset', t => {
  const page = mount(t)
  page.renew()
  page.data.value = [
    { ...reminder, staff: { ...reminder.staff, category: 'todo' } },
    { ...reminder, isRead: true }
  ]
  page.resumeReminder()
  assert.equal(page.selected.value, page.data.value[1])
  for (const reset of [
    p => { p.inbox.owner = 'second' },
    p => { p.auth.staffButtons = [] },
    p => { p.data.value = undefined; p.data.value = [reminder] },
    p => { p.data.value = [] }
  ]) {
    const other = mount(t)
    other.renew()
    reset(other)
    other.resumeReminder()
    assert.equal(other.detailOpen.value, false)
    assert.equal(other.selected.value, undefined)
  }
})

test('failed renewal navigation reopens the reminder and reports the error', t => {
  const page = mount(t)
  page.renew()
  page.navigations[0].fail()
  assert.equal(page.detailOpen.value, true)
  assert.deepEqual(page.selected.value, reminder)
  assert.ok(page.actionError.value)
})

test('short filtered native pages request a new cursor once and stop at a full screen, error or hide', async t => {
  const page = mount(t)
  page.pageShown.value = true
  page.cursor.value = { createdAt: '1', id: 'a' }
  await vue.nextTick()
  assert.deepEqual(page.appends, [])
  page.category.value = 'notice'
  await vue.nextTick()
  page.data.value = [...page.data.value]
  await vue.nextTick()
  assert.deepEqual(page.appends, ['a'])
  page.cursor.value = { createdAt: '2', id: 'b' }
  await vue.nextTick()
  assert.deepEqual(page.appends, ['a', 'b'])
  page.data.value = Array.from({ length: 10 }, (_, i) => ({ ...reminder, id: String(i) }))
  page.cursor.value = { createdAt: '3', id: 'c' }
  await vue.nextTick()
  page.moreError.value = 'unavailable'
  page.data.value = []
  await vue.nextTick()
  page.pause()
  page.moreError.value = ''
  await vue.nextTick()
  assert.deepEqual(page.appends, ['a', 'b'])
})
