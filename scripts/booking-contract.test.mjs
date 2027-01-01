import assert from 'node:assert/strict'
import test from 'node:test'
import * as domain from '../src/utils/order/staff-booking.ts'
import { controls, core, section, settled, vue } from './page-controls.mjs'

const { usePickerSearch } = await core('picker-search.ts')
const picker = section('pages/order/modules/staff/StaffContractPicker.vue', 'const session = orderSession()')
const apply = section('pages/order/StaffCreate.vue', 'function applyContract(', 'function openContract(')

test('defaults apply only when the corresponding dictionary includes the configured choice', () => {
  const draft = domain.draftOrder()
  const empty = Object.fromEntries(domain.orderFields.map(([key]) => [key, []]))
  assert.deepEqual(Object.keys(draft.fields).sort(), Object.keys(empty).sort())
  domain.initFields(draft, empty)
  assert.ok(Object.values(draft.fields).every(value => value === ''))

  const defaults = Object.fromEntries(domain.orderFields.map(([key, label, , initial]) => [
    key, initial ? [{ id: initial, name: label }] : [],
  ]))
  domain.initFields(draft, defaults)
  for (const [key, , , initial] of domain.orderFields) assert.equal(draft.fields[key], initial)
})

const customer = '10000000-0000-4000-8000-000000000001', otherCustomer = '10000000-0000-4000-8000-000000000002'
const id = '20000000-0000-4000-8000-000000000001'
const contract = { id, name: '华东配送合同', number: 'HT-001', customerId: customer }
const item = { id: id + ':1', name: '周转箱', unit: '箱', cargoId: null, cargoCode: 'C1', contractId: id, unitPrice: 1.005 }

test('changing contract or customer clears only imported cargo and its old price', () => {
  const draft = domain.draftOrder()
  let serial = 2
  const next = () => ++serial
  draft.shipping.customer = { id: customer }
  domain.changeContract(draft, contract, next)
  domain.addContractLines(draft, [item, item, { ...item, contractId: 'other' }], next)
  assert.equal(draft.lines.length, 1); assert.equal(draft.lines[0].name, '周转箱')
  draft.lines[0].quantity = '3'
  assert.equal(domain.contractFreight(draft.lines), 3.02)
  const manual = { ...domain.cargo(2), name: '手工货物', quantity: '1' }
  draft.lines.push(manual)
  draft.freight = '3.02'
  const payload = domain.writePayload(draft, { shipping: [], receiving: [] }, [])
  assert.equal(payload.transport_fee, 3.02)
  assert.equal(payload.cargo_items[0].source_contract_detail_key, item.id)
  assert.equal(payload.cargo_items[0].unit_price, 1.005)
  assert.equal(payload.cargo_items[0].freight, 3.02)
  assert.equal('source_contract_id' in payload.cargo_items[1], false)
  draft.shipping.customer = { id: otherCustomer }
  domain.changeContract(draft, null, next)
  assert.deepEqual(draft.lines, [manual]); assert.equal(draft.freight, ''); assert.equal(draft.contract, null)
  domain.changeContract(draft, contract, next)
  assert.equal(draft.contract, null)
})

test('a hidden price never becomes a free line or an inferred total', () => {
  const draft = domain.draftOrder()
  draft.shipping.customer = { id: customer }
  draft.contract = contract
  let serial = 1
  domain.addContractLines(draft, [item, { ...item, id: 'masked', unitPrice: null }], () => ++serial)
  assert.equal(domain.contractFreight(draft.lines), null)
  assert.equal(domain.lineFreight(draft.lines[1]), null)
  const line = domain.writePayload(draft, { shipping: [], receiving: [] }, []).cargo_items[1]
  assert.equal(line.unit_price, null); assert.equal(line.freight, null)
  draft.lines[1].source.unitPrice = 0
  assert.equal(domain.contractFreight(draft.lines), 1.01)
})

function contractSheet(t) {
  const form = vue.reactive(domain.draftOrder())
  form.shipping.customer = { id: customer }
  form.contract = contract
  form.lines = [{ ...domain.cargo(2), name: item.name, source: item, quantity: '7', weight: '3' }]
  form.freight = '8.00'
  const open = vue.ref(true)
  let serial = 2
  const { applyContract } = controls(t, apply, 'applyContract', {
    form, contractOpen: open, nextCargoId: () => ++serial, ...domain
  })
  const replacement = { ...contract, id: 'second', number: 'HT-002' }
  const next = { ...item, contractId: replacement.id, unitPrice: 10 }
  const props = vue.reactive({ tenant: 'A', customer, used: [item.id], mode: 'contracts', contract })
  const data = { lines: [next] }
  const sheet = controls(t, picker,
    'pick, toggle, add, options, details, available, canApply, reload, busy, keyword, search', {
      props, open, orderSession: () => ({}), bookingMessage: () => '读取失败', usePickerSearch,
      emit: (event, ...args) => { assert.equal(event, 'apply'); applyContract(...args) },
      bookingContracts: () => ({ records: [replacement], next: null }),
      bookingContractLines: () => ({ records: data.lines, next: null })
    })
  return { ...sheet, open, form, data, next }
}

async function previewReplacement(t) {
  const sheet = contractSheet(t)
  await settled(sheet)
  sheet.pick(sheet.options.value[0])
  await vue.nextTick()
  await settled(sheet)
  assert.equal(sheet.details.value[0].contractId, 'second')
  return sheet
}

test('closing a contract preview keeps the edited cargo, original contract and manual freight', async t => {
  const sheet = await previewReplacement(t)
  sheet.toggle(sheet.details.value[0])
  sheet.open.value = false
  sheet.add()
  assert.equal(sheet.form.contract.id, id)
  assert.equal(sheet.form.lines[0].quantity, '7')
  assert.equal(sheet.form.lines[0].weight, '3')
  assert.equal(sheet.form.freight, '8.00')
  await vue.nextTick()
  sheet.open.value = true
  await vue.nextTick()
  await settled(sheet)
  assert.equal(sheet.options.value.length, 1)
  assert.deepEqual(sheet.available.value, [])
})

test('the same line key in a different contract uses the latest visible price even after another search', async t => {
  const sheet = await previewReplacement(t)
  sheet.toggle(sheet.details.value[0])
  assert.equal(sheet.available.value.length, 1)
  sheet.data.lines = [{ ...sheet.next, unitPrice: 12 }]
  const pending = sheet.reload(true)
  assert.equal(sheet.canApply.value, false)
  sheet.add()
  assert.equal(sheet.open.value, true)
  await pending
  assert.equal(sheet.available.value[0].unitPrice, 12)
  sheet.data.lines = []
  sheet.keyword.value = '其他'
  assert.equal(sheet.canApply.value, false)
  await sheet.search('其他')
  sheet.add()
  assert.equal(sheet.open.value, false)
  assert.equal(sheet.form.contract.id, 'second')
  assert.equal(sheet.form.lines.length, 1)
  assert.equal(domain.contractFreight(sheet.form.lines), 12)
})

test('confirming a contract without selecting cargo preserves manual rows', async t => {
  const sheet = await previewReplacement(t)
  sheet.form.lines.push({ ...domain.cargo(4), name: '手工货物' })
  sheet.add()
  assert.equal(sheet.form.contract.id, 'second')
  assert.equal(sheet.form.freight, '')
  assert.deepEqual(sheet.form.lines.map(row => row.name), ['手工货物'])
})

test('a missing rate requires explicit freight but permits zero and does not change ordinary booking', () => {
  const form = domain.draftOrder()
  const errors = () => domain.issues(2, form, { payment: [] }, [])
  assert.equal(errors().freight, undefined)
  form.lines[0].source = { ...item, unitPrice: null }
  assert.match(errors().freight, /填写运费/)
  form.freight = '0'
  assert.equal(errors().freight, undefined)
  form.freight = '0.001'
  assert.ok(errors().freight)
  form.freight = '37.50'
  assert.equal(errors().freight, undefined)
})

test('partial coordinates indicate the missing side and distinguish an out-of-range coordinate', () => {
  const form = domain.draftOrder()
  const errors = () => domain.issues(0, form, { shipping: [], receiving: [] }, [])
  assert.equal(errors()['receiving-latitude'], undefined)
  form.shipping.longitude = '121'
  form.shipping.latitude = '31'
  assert.equal(errors()['receiving-longitude'], '请补齐收货地经度')
  form.receiving.longitude = '181'
  assert.match(errors()['receiving-longitude'], /180/)
  form.receiving.longitude = '113'
  form.receiving.latitude = '22'
  assert.equal(errors()['receiving-latitude'], undefined)
  assert.equal(errors()['receiving-longitude'], undefined)
})

