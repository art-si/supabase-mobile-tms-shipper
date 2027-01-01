import assert from 'node:assert/strict'
import test from 'node:test'
import { archivePayload } from '../src/utils/order/transport.ts'
import { workspace } from '../src/utils/workspace.ts'
import { controls, core, section, settled, source, vue } from './page-controls.mjs'

const { readScalarText: str } = await core('api-values.ts')
const detail = 'pages/business/modules/BusinessDetail.vue'
const actions = 'pages/business/modules/transport/TransportActions.vue'
const script = section('api/supabase.ts', 'export class ApiError', 'export function userMessage') +
  section(actions, 'const uid =') +
  section(detail, 'function requestVisibility(', 'function transportDone(')

function mount(t, images = ['original'], patch = {}) {
  const auth = vue.reactive({
    session: { user: { id: 'owner' } }, staffButtons: ['TmsDeliveryManagement:ArchiveReceipt'],
    permits: () => true, checkWorkspaceAccess: () => true, authenticated: write => write()
  })
  const raw = { tenant_id: 'tenant', signed_cod_amount: 5, receipt_image_urls: images, ...patch }
  const events = [], attempts = []
  const effect = {}
  const open = vue.ref(true)
  const transportActions = vue.shallowRef()
  const page = controls(t, script, `
    showReceiptForm, toggleReceipt, canArchiveReceipt, receiptDirty, receiptResult,
    draft, files, uploading, discardOpen, discardChanges, requestVisibility,
    confirm, archive, execute, busy: submitting, warning, ApiError`, {
    auth, archivePayload, workspace, str, open, transportActions, saving: vue.ref(false),
    props: { business: 'delivery', entry: { id: 'order', raw }, receiptImages: images },
    defineExpose: exposed => { transportActions.value = exposed },
    onBeforeUnmount: dispose => { effect.unmount = dispose },
    onMounted() {}, showMobileNotice() {}, userMessage: (_, text) => text,
    emit: (...args) => events.push(args),
    // Observe the UI's outgoing intent only. No session or network requests.
    rpc: (_, name, params) => {
      attempts.push({ name, params })
      if (effect.error) throw effect.error
    }
  })
  function confirmSave() {
    page.confirm.value = false
    page.execute()
    return settled(page)
  }
  return { ...page, auth, events, attempts, effect, open, confirmSave }
}

test('editing is permission-gated and an unchanged preview transition releases the keyboard', t => {
  assert.match(source(detail), /:receipt-images="business === 'delivery' \? data.images : undefined"/)
  assert.match(source(actions), /<MobileEvidence readonly :images="receiptImages"/)
  const page = mount(t)
  assert.equal(page.showReceiptForm.value, false)
  page.toggleReceipt()
  assert.equal(page.showReceiptForm.value, true)
  page.toggleReceipt()
  assert.deepEqual(page.events, [['keyboard', 0]])
  page.auth.staffButtons = []
  page.toggleReceipt()
  assert.equal(page.showReceiptForm.value, false)
})

test('only a complete delivery with no receipts starts in the archive form', t => {
  assert.equal(mount(t, []).showReceiptForm.value, true)
  for (const patch of [{ receipt_image_urls: null }, { receipt_image_urls: ['missing'] },
    { frozen: true }, { is_demo: true }, { tenant_id: '' }]) {
    assert.equal(mount(t, [], patch).canArchiveReceipt.value, false)
  }
  assert.equal(mount(t, Array(10).fill('photo')).canArchiveReceipt.value, false)
})

test('discarding a preview switch restores amount and same-count replacements, cancelling preserves both', t => {
  const page = mount(t)
  page.toggleReceipt()
  page.files.value[0] = 'replacement'
  assert.equal(page.receiptDirty.value, true)
  page.draft.value.amount = '6'
  page.toggleReceipt()
  assert.equal(page.discardOpen.value, true)
  page.discardOpen.value = false
  assert.equal(page.draft.value.amount, '6')
  assert.deepEqual(page.files.value, ['replacement'])
  page.toggleReceipt()
  page.discardOpen.value = false
  page.discardChanges()
  assert.equal(page.draft.value.amount, '5')
  assert.deepEqual(page.files.value, ['original'])
  assert.equal(page.showReceiptForm.value, false)
  assert.deepEqual(page.events, [['keyboard', 0]])
})

test('sheet dismiss and system back share the same guarded close, including a new receipt', async t => {
  assert.match(source(detail), /@update:model-value="requestVisibility"/)
  const page = mount(t, [])
  page.files.value = ['new']
  page.requestVisibility(false)
  assert.equal(page.open.value, true)
  await Promise.resolve()
  assert.equal(page.discardOpen.value, true)
  assert.deepEqual(page.events, [])
  page.discardOpen.value = false
  page.discardChanges()
  assert.deepEqual(page.events.at(-1), ['close'])
})

test('the same Back cannot cancel the discard prompt for a cleared zero amount', async t => {
  const page = mount(t, ['original'], { signed_cod_amount: 0 })
  page.toggleReceipt()
  assert.equal(page.draft.value.amount, '0')
  page.draft.value.amount = ''
  page.requestVisibility(false)
  page.requestVisibility(false)
  // The already-mounted dialog also receives this Back synchronously.
  assert.equal(page.discardOpen.value, false)
  await Promise.resolve()
  assert.equal(page.discardOpen.value, true)
  page.discardOpen.value = false
  assert.equal(page.draft.value.amount, '')
  page.toggleReceipt()
  assert.equal(page.discardOpen.value, true)
  page.discardOpen.value = false
  page.discardChanges()
  assert.equal(page.draft.value.amount, '0')
  assert.deepEqual(page.events, [['keyboard', 0]])
})

test('a pending discard cannot outlive the owner, permission, component or idle state', async t => {
  for (const interrupt of [
    page => page.effect.unmount(),
    page => { page.auth.session.user.id = 'other' },
    page => { page.auth.staffButtons = [] },
    page => { page.uploading.value = true }
  ]) {
    const page = mount(t, [])
    page.files.value = ['new']
    page.requestVisibility(false)
    interrupt(page)
    await Promise.resolve()
    assert.equal(page.discardOpen.value, false)
    assert.ok(!page.events.some(([event]) => event === 'close' || event === 'done'))
  }
})

test('a hidden draft after permission loss does not trap the sheet behind a discard dialog', async t => {
  const page = mount(t, [])
  page.files.value = ['new']
  page.requestVisibility(false)
  await Promise.resolve()
  assert.equal(page.discardOpen.value, true)
  page.auth.staffButtons = []
  await vue.nextTick()
  assert.equal(page.discardOpen.value, false)
  page.requestVisibility(false)
  assert.deepEqual(page.events.at(-1), ['close'])
})

test('revoking permission before confirmation or during token refresh prevents a write', async t => {
  for (const beforeConfirm of [true, false]) {
    const page = mount(t, [])
    page.files.value = ['new']
    page.archive()
    assert.equal(page.confirm.value, true)
    if (beforeConfirm) {
      page.auth.staffButtons = []
      await vue.nextTick()
      assert.equal(page.confirm.value, false)
    } else {
      page.auth.authenticated = write => { page.auth.staffButtons = []; return write() }
    }
    await page.confirmSave()
    assert.deepEqual(page.attempts, [])
  }
})

test('revoking permission releases the upload lock when the picker is unmounted', async t => {
  const page = mount(t, [])
  page.uploading.value = true
  page.requestVisibility(false)
  assert.deepEqual(page.events, [['busy', true]])
  page.auth.staffButtons = []
  await vue.nextTick()
  assert.equal(page.uploading.value, false)
  page.requestVisibility(false)
  assert.deepEqual(page.events.at(-1), ['close'])
})

test('an uncertain save is never retried locally and closing requests a fresh list', async t => {
  const page = mount(t, [])
  page.files.value = ['new']
  page.effect.error = new Error('interrupted')
  page.archive()
  await page.confirmSave()
  assert.equal(page.receiptResult.value, 'unknown')
  page.archive()
  assert.equal(page.confirm.value, false)
  assert.equal(page.attempts.length, 1)
  page.requestVisibility(false)
  assert.deepEqual(page.events.at(-1), ['done'])
})

test('a known validation rejection preserves the draft and allows a corrected save', async t => {
  const page = mount(t, [])
  page.files.value = ['new']
  page.effect.error = new page.ApiError(400, '23514')
  page.archive()
  await page.confirmSave()
  assert.equal(page.receiptResult.value, 'ready')
  assert.ok(page.warning.value)
  assert.deepEqual(page.files.value, ['new'])
  page.effect.error = undefined
  page.draft.value.amount = '6.50'
  page.archive()
  await page.confirmSave()
  assert.equal(page.attempts.length, 2)
  assert.equal(page.attempts[1].name, 'tms_archive_order_delivery_receipt')
  assert.equal(page.attempts[1].params.p_signed_cod_amount, 6.5)
  assert.equal(page.receiptResult.value, 'saved')
})
