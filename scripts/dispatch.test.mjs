import assert from 'node:assert/strict'
import test from 'node:test'
import { dispatchPlan, newPart, planError, selectionError } from '../src/utils/order/dispatch.ts'

const row = {
  id: 'o1', tenant_id: 'tenant', dispatch_status: 'pending', order_config: { allow_consolidation: true },
  cargo_items: [{ cargo_name: '配件', quantity: 10, weight_kg: 25, volume_m3: 8 }],
  departure_at: '2026-12-28T08:00:00+08:00', arrival_at: '2026-12-28T11:00:00+08:00'
}
const part = (amount = '', id = 1) => ({ ...newPart(id, row, 'self_operated'), vehicle: { id: 'vehicle' }, amounts: [amount] })

test('merge selection explains known conflicts before navigation and agrees with review', () => {
  const first = { ...row, origin_station_id: 'a', destination_station_id: 'b' }
  const second = { ...first, id: 'o2' }
  assert.match(selectionError([first], 'merge', 'list'), /至少两张/)
  assert.equal(selectionError([first, second], 'merge', 'list'), '')
  for (const [change, reason] of [
    [{ tenant_id: 'other' }, /同一企业/],
    [{ origin_station_id: 'c' }, /始发站和目的站/],
    [{ destination_station_id: 'c' }, /始发站和目的站/],
    [{ order_config: { allow_consolidation: false } }, /允许合单/],
    [{ dispatch_status: 'partial' }, /待配载/]
  ]) {
    const rows = [first, { ...second, ...change }]
    const message = selectionError(rows, 'merge', 'list')
    assert.match(message, reason)
    assert.equal(planError(rows, 'merge', [part()], 'quantity'), message)
  }
  assert.equal(planError([first, { ...second, destination_station_id: 'c' }], 'batch', [part()], 'quantity'), '')
})

test('missing list IDs do not block merging or hide conflicts between other known IDs', () => {
  const summary = { ...row, tenant_id: undefined, destination_station_id: '', origin_station: '站名简称' }
  const full = { ...row, id: 'o2', origin_station_id: 'a', destination_station_id: 'b' }
  assert.equal(selectionError([summary, full], 'merge', 'list'), '')
  assert.equal(selectionError([full, summary], 'merge', 'list'), '')
  assert.match(selectionError([summary, full, { ...full, id: 'o3', origin_station_id: 'c' }], 'merge', 'list'), /始发站和目的站/)
  assert.match(planError([summary, full], 'merge', [part()], 'quantity'), /同一企业/)
  assert.match(planError([row, full], 'merge', [part()], 'quantity'), /始发站和目的站/)
})

test('ordinary dispatch and merge allocate only the remaining cargo for each selected order', () => {
  const orders = [row, { ...row, id: 'o2', remaining_cargo_items: [{ quantity: 1 }] }]
  assert.equal(planError(orders, 'merge', [part()], 'quantity'), '')
  const [execution] = dispatchPlan(orders, 'merge', [part()], 'quantity').executions
  assert.deepEqual(execution.allocations.map(a => [a.order_id, a.lines[0].quantity]), [['o1', 10], ['o2', 1]])
  const batch = dispatchPlan(orders, 'batch', [part()], 'quantity')
  assert.equal(batch.kind, 'single')
  assert.deepEqual(batch.executions.map(e => e.allocations.map(a => a.order_id)), [['o1'], ['o2']])
  assert.match(planError(Array(13).fill(row), 'batch', [part()], 'quantity'), /最多生成 12 张/)
  assert.equal(execution.dispatch_vehicle_id, 'vehicle')
  assert.equal(execution.planned_departure_time, '2026-12-28T00:00:00.000Z')
  assert.match(planError([row, { ...row, order_config: {} }], 'merge', [part()], 'quantity'), /允许合单/)
  assert.match(planError([row, { ...row, tenant_id: 'other' }], 'merge', [part()], 'quantity'), /同一企业/)
})

test('split preserves source line numbers, scales weight and volume and allows a partial follow-up', () => {
  const parts = [part('3'), part('5', 2)]
  assert.equal(planError([row], 'split', parts, 'quantity'), '')
  const plan = dispatchPlan([row], 'split', parts, 'quantity')
  assert.deepEqual(plan.executions[0].allocations[0].lines, [{ line_index: 0, quantity: 3, weight_kg: 7.5, volume_m3: 2.4 }])
  assert.match(planError([row], 'split', [part('3')], 'quantity'), /至少两个/)
  assert.match(planError([row], 'split', [part('7'), part('4')], 'quantity'), /超过/)
  assert.match(planError([row], 'split', [part('-1'), part('4')], 'quantity'), /非负/)
  const partial = { ...row, dispatch_status: 'partial', remaining_cargo_items: [{ quantity: 0 }, { quantity: 2, weight_kg: 20 }] }
  const batch = { ...part(), amounts: ['', '15'] }
  assert.equal(planError([partial], 'split', [batch], 'weight'), '')
  assert.deepEqual(dispatchPlan([partial], 'split', [batch], 'weight').executions[0].allocations[0].lines,
    [{ line_index: 1, quantity: 1.5, weight_kg: 15, volume_m3: 0 }])
})

test('invalid time and mismatched carrier never reach review', () => {
  assert.match(planError([row], 'single', [{ ...part(), arriveDate: '' }], 'quantity'), /填写计划/)
  assert.match(planError([row], 'single', [{ ...part(), mode: 'carrier', carrier: { id: 'a' }, driver: { id: 'd', carrier_id: 'b' } }], 'quantity'), /不匹配/)
})

