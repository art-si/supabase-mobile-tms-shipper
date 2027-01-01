import assert from 'node:assert/strict'
import { test } from 'node:test'
import { controls, source } from './page-controls.mjs'
import { cents, costLine, conversionError, decimal, invoiceError, paymentError, reimbursementAction, taxAmount } from '../src/utils/finance/settlement.ts'

test('an uncertain settlement locks editable attachments while letting the user return and verify', async t => {
  const code = source('composables/useSettlement.ts').replace(/^import .*$/gm, '').replace('export function', 'function')
  const auth = { session: { user: { id: 'one' } }, staff: true, permits: () => true,
    authenticated: run => run('local'), loadStaffAccess: async () => {} }
  const { state } = controls(t, code + '\nconst state = useSettlement()', 'state', {
    useAuthStore: () => auth, usePageTheme: () => ({}), onUnload() {}, ApiError: class extends Error {},
    staffTenant: async () => 'tenant', userMessage: (_, label) => label
  })
  let writes = 0
  const simulate = () => state.commit('', async () => {}, async () => { writes++; throw Error('timeout') }, '', '')
  await simulate()
  assert.equal(state.saving.value, false)
  assert.equal(state.locked.value, true)
  assert.match(state.failure.value, /返回列表核对/)
  await simulate()
  assert.equal(writes, 1)
  assert.equal(await state.confirmBack(), true)
  for (const [file, flag] of [['index', 'locked'], ['Reimburse', 'locked'], ['modules/CostForm', 'disabled']]) {
    const view = source('pages/settlement/' + file + '.vue')
    const attachments = view.match(/<BusinessAttachments\b[^>]*v-model="urls"[^>]*>/)?.[0]
    assert.ok(attachments?.includes(':disabled="' + flag + '"'), file)
  }
  assert.match(source('pages/settlement/index.vue'), /<CostForm\b[^>]*:disabled="locked"/)
})

test('decimal totals and statement allocation limits are exact to one cent', () => {
  assert.equal(decimal(cents('0.1') + cents('0.2')), '0.30')
  for (const value of ['-9', '1.123', '*****', '1e9', '', '0.']) assert.ok(Number.isNaN(cents(value)))
  assert.equal(taxAmount('100.05', '9'), '9.00')
  assert.equal(taxAmount('0.01', '50'), '0.01')
  assert.equal(taxAmount('999999999999.99', '100'), '999999999999.99')
  const links = [{ id: '1', amount: '10', name: 'A' }, { id: '2', amount: '1', name: 'B' }]
  assert.equal(invoiceError('10', '0.9', '9', links, { 1: '10', 2: '0.9' }), '')
  assert.match(invoiceError('10', '0.9', '9', links, { 1: '10', 2: '0.91' }), /合计/)
  assert.match(invoiceError('10', '0.9', '9', links, { 1: '10.01', 2: '0.8' }), /A/)
  assert.match(invoiceError('10', '0', '101', [], {}), /税率/)
})

test('cost conversion enforces scope, status, field grants and a single waybill', () => {
  const first = { id: 'a', tenant_id: 't', waybill_id: 'w', amount: '0.1', audit_status: 'approved',
    settlement_status: 'unsettled', field_access: { costAmounts: 'read' } }
  const second = { ...first, id: 'b' }
  assert.equal(conversionError([first, second], 't'), '')
  for (const override of [{ id: 'a' }, { tenant_id: 't2' }, { waybill_id: 'w2' }, { audit_status: 'draft' },
    { settlement_status: 'paid' }, { field_access: { costAmounts: 'masked' } }, { field_access: {} },
    { reimbursement_id: 'r' }, { expense_item: { reimbursement_allowed: false } }]) {
    assert.ok(conversionError([first, { ...second, ...override }], 't'))
  }
  assert.deepEqual(costLine({ item: 'i', date: '2026-01-01', classification: 'normal', quantity: '5', price: '2.02',
    amount: '10.1', number: '', remark: ' ' }), {
    expense_item_id: 'i', occurred_on: '2026-01-01', expense_classification: 'normal', quantity: '5', unit_price: '2.02',
    amount: '10.10', cost_no: null, remark: null
  })
})

test('reimbursement payment requires editable execution, approved balance and transfer reference', () => {
  const pay = ['FinanceWaybillCost:Pay']
  const payment = { id: 'r', is_demo: false, source_type: 'waybill', status: 'partially_paid', remaining_amount: '1.50',
    payment_method: 'bank_transfer', field_access: { paymentExecution: 'edit', reimbursementAmounts: 'read', payeeDetails: 'read' } }
  assert.equal(reimbursementAction(payment, pay), 'Pay')
  assert.equal(reimbursementAction(payment, []), '')
  assert.equal(reimbursementAction({ ...payment, status: 'draft' }, ['FinanceWaybillCost:Submit']), 'Submit')
  for (const override of [{ source_type: 'travel' }, { is_demo: true }, { is_demo: undefined },
    { payee_account: 'TEST-FMS-0001' }, { payments: [{ is_demo: true }] }, { status: 'draft' }, { remaining_amount: 0 },
    { field_access: { ...payment.field_access, paymentExecution: 'read' } }, { field_access: { ...payment.field_access, payeeDetails: 'masked' } }]) {
    assert.equal(reimbursementAction({ ...payment, ...override }, pay), '')
  }
  assert.match(paymentError(payment, '1.51', 'abc'), /余额/)
  assert.match(paymentError(payment, '1.50', '  '), /流水/)
  assert.match(paymentError(payment, '1.50', ' demo-123 '), /流水/)
  assert.match(paymentError({ ...payment, is_demo: true }, '1.50', '123'), /不能登记/)
  assert.equal(paymentError(payment, '1.50', '123'), '')
})
