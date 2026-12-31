import assert from 'node:assert/strict'
import test from 'node:test'
import * as domain from '../src/utils/order/staff-booking.ts'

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

