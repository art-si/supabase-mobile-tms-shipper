import assert from 'node:assert/strict'
import test from 'node:test'
import { controls, core, section, settled, vue } from './page-controls.mjs'
import { cents, conversionError, decimal } from '../src/utils/finance/settlement.ts'

const { createLatestRequest } = await core('latest-request.ts')
const { mergePageRows } = await core('list-rows.ts')
const script = section('components/business/records/RecordPicker/index.vue', 'const opened = ref(false)')
const row = (id, name = id) => ({ id, name })
const full = Array.from({ length: 20 }, (_, i) => row(String(i)))

function openPicker(t, read, source = 'reimburse') {
  const calls = []
  const props = vue.reactive({ label: '报销单', scope: { source, tenant: 'A' }, multiple: true })
  const picker = controls(t, script,
    'opened, keyword, busy, moreBusy, more, manualMore, pending, offset, shown, error, moreError, search, load, append, choose, finish, selected, validation, showFooter, finishLabel, hasSelection, emptyHint', {
      props, selected: vue.ref([]), createLatestRequest, mergePageRows, conversionError,
      auth: { authenticated: run => run('local') },
      uni: { getWindowInfo: () => ({ windowHeight: 800 }) },
      userMessage: (_cause, fallback) => fallback,
      choices: (_token, _scope, term, from) => {
        calls.push([term, from])
        return read(from, term)
      }
    })
  picker.opened.value = true
  return { ...picker, calls, props }
}

test('long identifiers cannot push the last digit of an expense date to another line', async t => {
  const code = section('api/finance/settlement.ts', 'function joined(', 'export type Scope')
  const { option } = controls(t, code, 'option', {
    str: v => String(v ?? ''), object: v => v || {}, cents, decimal,
  })
  const selected = option('convert', {
    id: '1', cost_no: 'A1', waybill_no_snapshot: 'W'.repeat(23), expense_item: { item_name: '停车费' },
    occurred_on: '2026-12-05', amount: '1234.50',
  })
  const picker = openPicker(t, () => ({ items: [selected], more: false, next: 1 }))
  await settled(picker)
  const row = picker.shown.value[0]
  assert.equal(row.detail, 'W'.repeat(23) + ' · 停车费')
  assert.equal(row.date, '2026-12-05')
  assert.equal(row.amount, '1234.50')
  assert.equal(option('reimburse', { planned_payment_date: '2027-01-02' }).date, '2027-01-02')
  assert.equal(option('cost', { occurred_on: '2026-12-08' }).date, '2026-12-08')
})

test('refund choices keep the original currency, refundable amount and business date separate from a long customer', async t => {
  const { readField: field } = await core('api-values.ts')
  const code = section('utils/finance/finance.ts', 'export function value(', 'export function financeActions') +
    section('utils/finance/finance.ts', 'export function money(', 'export function refundable') +
    section('api/finance/settlement.ts', 'function joined(', 'export type Scope')
  const { option } = controls(t, code, 'option', { str: v => String(v ?? ''), field, cents, decimal })
  const receipt = { id: 'one', receipt_no: 'R1', customer_name: '客户'.repeat(20), business_date: '2026-12-09',
    currency_code: 'USD', refundable_amount: '123456.78' }
  const selected = option('receipt', receipt)
  assert.equal(selected.row, receipt)
  const picker = openPicker(t, () => ({ items: [selected], more: false, next: 1 }))
  await settled(picker)
  const [item] = picker.shown.value
  assert.equal(item.name, 'R1')
  assert.equal(item.detail, receipt.customer_name)
  assert.equal(item.date, '2026-12-09')
  assert.equal(item.amountLabel, '可退 USD 123,456.78')
  assert.equal(item.amount, '')
})

test('uses raw offsets across filtered pages, short results and duplicate-only appends', async t => {
  const picker = openPicker(t, from => ({
    0: { items: [], next: 20, more: true },
    20: { items: [row('0', 'old')], next: 40, more: true },
    40: { items: full, next: 60, more: true },
    60: { items: [row('0', 'updated')], next: 80, more: true },
    80: { items: [row('last')], next: 81, more: false }
  })[from])
  await settled(picker)
  assert.equal(picker.shown.value.length, 20)
  assert.equal(picker.shown.value[0].name, '0')
  picker.choose('0')
  await Promise.all([picker.append(true), picker.append(true)])
  assert.deepEqual(picker.calls.map(([, from]) => from), [0, 20, 40, 60, 80])
  assert.deepEqual(picker.shown.value.map(item => item.id), [...full.map(item => item.id), 'last'])
  assert.equal(picker.shown.value[0].name, 'updated')
  assert.equal(picker.shown.value[0].checked, true)
  assert.equal(picker.more.value, false)
  picker.finish()
  assert.equal(picker.selected.value[0].name, 'updated')
})

function cost(id, amount, waybill = 'w1') {
  return { id, name: id, amount, row: { id, amount, tenant_id: 'A', waybill_id: waybill,
    field_access: { costAmounts: 'read' }, audit_status: 'approved', settlement_status: 'unsettled' } }
}

test('a pending search cannot confirm stale amounts, matching costs refresh without losing other selections', async t => {
  const initial = { items: [cost('1', '680'), cost('2', '560')], next: 2, more: false }
  const refresh = Promise.withResolvers()
  const picker = openPicker(t, (_, term) => term ? refresh.promise : initial, 'convert')
  await settled(picker)
  picker.choose('1')
  picker.choose('2')
  picker.keyword.value = '1'
  picker.finish()
  assert.equal(picker.opened.value, true)
  const loading = picker.search('1')
  picker.finish()
  assert.deepEqual(picker.selected.value, [])
  refresh.resolve({ items: [cost('1', '700')], next: 1, more: false })
  await loading
  assert.equal(picker.shown.value[0].checked, true)
  picker.finish()
  assert.deepEqual(picker.selected.value.map(item => item.row.amount), ['700', '560'])
  assert.equal(decimal(picker.selected.value.reduce((sum, item) => sum + cents(item.amount), 0)), '1260.00')
})

test('a refreshed waybill mismatch keeps the sheet open until corrected, and cancellation leaves the form untouched', async t => {
  let replacement = cost('2', '560')
  const picker = openPicker(t, () => ({ items: [cost('1', '680'), replacement], next: 2, more: false }), 'convert')
  await settled(picker)
  picker.choose('1')
  picker.choose('2')
  picker.finish()
  replacement = cost('2', '561', 'w2')
  picker.opened.value = true
  await settled(picker)
  picker.finish()
  assert.equal(picker.opened.value, true)
  assert.match(picker.validation.value, /同一运单/)
  picker.opened.value = false
  assert.equal(picker.selected.value[1].amount, '560')
  picker.opened.value = true
  await settled(picker)
  picker.choose('2')
  picker.finish()
  assert.deepEqual(picker.selected.value.map(item => item.id), ['1'])
})

test('empty choices suggest only filters available for the current record type and search', async t => {
  for (const [source, hint] of [['order', /客户和对账日期/], ['cost', /承运商和对账日期/], ['receipt', /^$/]]) {
    const picker = openPicker(t, () => ({ items: [], more: false, next: 0 }), source)
    await settled(picker)
    assert.match(picker.emptyHint.value, hint)
    picker.keyword.value = '2026'
    await picker.search('2026')
    assert.match(picker.emptyHint.value, /清空搜索关键词/)
    assert.equal(picker.showFooter.value, false)
    picker.keyword.value = ''
    await picker.search('')
    assert.match(picker.emptyHint.value, hint)
  }
})

test('empty pickers omit the zero-count action while existing selections can still be cleared', async t => {
  let items = []
  const picker = openPicker(t, () => ({ items, more: false, next: items.length }))
  await settled(picker)
  assert.equal(picker.showFooter.value, false)
  picker.finish()
  assert.equal(picker.opened.value, true)
  items = [row('A')]
  await picker.load()
  assert.equal(picker.showFooter.value, true)
  assert.equal(picker.hasSelection.value, false)
  picker.choose('A')
  assert.equal(picker.finishLabel.value, '确定（1）')
  picker.finish()
  picker.opened.value = true
  await settled(picker)
  picker.choose('A')
  items = []
  await picker.load()
  assert.equal(picker.showFooter.value, true)
  assert.equal(picker.finishLabel.value, '清空已选')
  picker.finish()
  assert.equal(picker.opened.value, false)
  assert.deepEqual(picker.selected.value, [])
})

test('an empty range pauses both automatic triggers after five pages and allows manual continuation', async t => {
  const picker = openPicker(t, from => from < 100
    ? { items: [], next: from + 20, more: true }
    : { items: [row('last')], next: 101, more: false })
  await settled(picker)
  assert.equal(picker.manualMore.value, true)
  assert.equal(picker.more.value, true)
  await picker.append(true)
  assert.equal(picker.calls.length, 5)
  await picker.append()
  assert.equal(picker.shown.value[0].id, 'last')
  assert.equal(picker.manualMore.value, false)
})

test('a stalled cursor and a failed append keep the last committed rows and retry from the correct offset', async t => {
  let stall = false, fail = true
  const picker = openPicker(t, from => {
    if (stall) return { items: [], next: from, more: true }
    if (from === 0) return { items: full, next: 20, more: true }
    if (from === 20) return { items: [], next: 40, more: true }
    if (fail) throw new Error('offline')
    return { items: [row('last')], next: 41, more: false }
  })
  await settled(picker)
  stall = true
  await picker.load()
  assert.ok(picker.error.value)
  assert.equal(picker.shown.value.length, 20)
  stall = false
  await picker.load()
  assert.equal(picker.error.value, '')
  await picker.append(true)
  assert.ok(picker.moreError.value)
  assert.equal(picker.offset.value, 20)
  assert.equal(picker.shown.value.length, 20)
  await picker.append(true)
  fail = false
  await picker.append()
  assert.deepEqual(picker.calls.map(([, from]) => from), [0, 0, 0, 20, 40, 20, 40])
  assert.equal(picker.moreError.value, '')
  assert.equal(picker.shown.value.at(-1).id, 'last')
})

test('changing keywords stops a running continuation and ignores a delayed search or result', async t => {
  const old = Promise.withResolvers()
  const picker = openPicker(t, (from, term) => {
    if (term) return { items: [row(term)], next: 1, more: false }
    return from === 0 ? { items: [], next: 20, more: true } : old.promise
  })
  await Promise.resolve()
  picker.keyword.value = ' new '
  assert.equal(picker.pending.value, true)
  await picker.search('')
  await picker.load()
  await picker.search('new')
  old.resolve({ items: [row('old')], next: 40, more: true })
  await Promise.resolve()
  assert.deepEqual(picker.calls, [['', 0], ['', 20], ['new', 0]])
  assert.deepEqual(picker.shown.value.map(item => item.id), ['new'])
})

test('closing or changing scope cancels a pending load even when it fails after reopening', async t => {
  const old = Promise.withResolvers()
  let first = true
  const picker = openPicker(t, () => first ? old.promise : { items: [row('new')], next: 1, more: false })
  picker.opened.value = false
  assert.equal(picker.busy.value, false)
  first = false
  picker.opened.value = true
  await settled(picker)
  old.reject(new Error('offline'))
  await Promise.resolve()
  assert.equal(picker.error.value, '')
  assert.equal(picker.shown.value[0].id, 'new')
  const refreshing = picker.load()
  picker.props.scope.tenant = 'B'
  await refreshing
  assert.equal(picker.opened.value, false)
  assert.deepEqual(picker.shown.value, [])
})
