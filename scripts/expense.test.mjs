import assert from 'node:assert/strict'
import test from 'node:test'
import { numberRuleMessage } from '../src/domain/number-rule.ts'
import {
  cents, draftRequest, expenseProblem, newDraft, newLine, newRecipient, paymentAllowed, paymentFundAllowed,
  paymentMode, taxIncluded, totals
} from '../src/domain/expense.ts'

const today = '2026-12-26'
test('specific missing number rules are actionable without leaking raw diagnostics', () => {
  assert.match(numberRuleMessage({message:'未找到已启用的编号规则：fms.travel_loan'}),/借款单编号/)
  assert.match(numberRuleMessage({message:'未找到已启用的编号规则：fms.travel_loan_payment'}),/借款付款单编号/)
  for (const message of [null, '未找到已启用的编号规则：secret.detail', '未找到已启用的编号规则：fms.travel_loan\nsecret']) {
    assert.equal(numberRuleMessage({message}),undefined)
  }
})
const loan = { id: 'loan-1', available: 35000, items: [{ id: 'item-1', maximum: 25000 }, { id: 'item-2', maximum: 15000 }] }
const accounts = [{ id: 'first' }, { id: 'second' }]
const testBank = { bank_account: 'TEST-FMS-QA', bank_name: '模拟银行（不可用于实际付款）' }
const normalBank = { bank_account: '123456', bank_name: '普通银行' }
const firstLoan = { is_demo: false, paid_amount: null, payments: [], payees: [testBank] }

test('infer demo only on first loan payment, never fall through to Pay', () => {
  const menu = 'FinanceLoanApplication'
  const mode = paymentMode('loan', firstLoan)
  assert.equal(mode, 'demo')
  assert.equal(paymentMode('loan', { ...firstLoan, paid_amount: '0.00' }), 'demo')
  assert.equal(paymentAllowed(menu, mode, [menu + ':View', menu + ':SimulatePayment']), true)
  assert.equal(paymentAllowed(menu, mode, [menu + ':View', menu + ':Pay']), false)
  assert.equal(paymentAllowed(menu, mode, [menu + ':SimulatePayment']), false)
  assert.equal(paymentAllowed(menu, null, [menu + ':View', menu + ':Pay', menu + ':SimulatePayment']), false)
  assert.equal(paymentMode('loan', { ...firstLoan, payees: [normalBank] }), 'live')
  assert.equal(paymentAllowed(menu, 'live', [menu + ':View', menu + ':SimulatePayment']), false)
  const partial = { ...firstLoan, paid_amount: '10', is_demo: true, payments: [{ is_demo: true }] }
  assert.equal(paymentMode('loan', partial), 'demo')
  for (const invalid of [
    { paid_amount: '10' }, { paid_amount: undefined }, { payments: undefined }, { payments: [{ is_demo: false }] },
    { payments: [{ is_demo: true }] }, { payees: [] }, { payees: [testBank, normalBank] },
    { payees: [{ ...testBank, bank_account: 'TEST-QA' }] }, { payees: [{ ...testBank, bank_name: '普通银行' }] },
    { payees: [{ ...normalBank, bank_account: ' test-fms-QA' }] }, { payees: [{ ...normalBank, bank_name: testBank.bank_name }] },
    { ...partial, payees: [normalBank] }, { ...partial, payments: [{ is_demo: false }] }
  ]) assert.equal(paymentMode('loan', { ...firstLoan, ...invalid }), null)
})

test('match active fund in same tenant and keep demo and live funds separate', () => {
  const fund = { id: 'cash', tenant_id: 'qa', status: 'active', account_name: '界面验收出纳' }
  assert.equal(paymentFundAllowed(fund, 'qa', 'demo'), true)
  assert.equal(paymentFundAllowed(fund, 'qa', 'live'), false)
  for (const invalid of [{ status: 'disabled' }, { tenant_id: 'other' }, { account_name: '普通出纳' },
    { account_name: ' 界面验收出纳' }, { account_name: '' }]) {
    assert.equal(paymentFundAllowed({ ...fund, ...invalid }, 'qa', 'demo'), false)
  }
})

test('reimbursement uses the linked loan mode, its own payee snapshot and field permissions', () => {
  const access = { reimbursementAmounts: 'read', payeeDetails: 'read', paymentExecution: 'edit' }
  const claim = { is_demo: true, field_access: access,
    payees: [{ bank_account_snapshot: testBank.bank_account, bank_name_snapshot: testBank.bank_name }] }
  assert.equal(paymentMode('reimbursement', claim), 'demo')
  assert.equal(paymentMode('reimbursement', { ...claim, field_access: undefined }), null)
  assert.equal(paymentMode('reimbursement', { ...claim, is_demo: false }), null)
  for (const denied of [{ payeeDetails: 'masked' }, { reimbursementAmounts: 'hidden' }, { paymentExecution: 'read' }]) {
    assert.equal(paymentMode('reimbursement', { ...claim, field_access: { ...access, ...denied } }), null)
  }
})

function claim() {
  const d = newDraft(today)
  Object.assign(d, { id: 'draft', applicant: 'alice', loan: loan.id, offset: '350', reason: '设备运输', urls: ['a.pdf'] })
  d.lines = [ { ...newLine(today), id: 'a', amount: '113.00', taxRate: '13', tax: '13', item: 'parking', project: 'A' },
    { ...newLine(today), amount: '387.00', item: 'fare', project: 'B', employee: 'bob' } ]
  d.recipients = [{ ...newRecipient(), account: 'first', amount: '100.00' }, { ...newRecipient(), account: 'second', amount: '50' }]
  return d
}
test('same totals as Web Pro net reimbursement fixture, retains detail IDs, projects and attachments', () => {
  const d = claim()
  assert.deepEqual(totals(d), { sum: 50000, tax: 1300, offset: 35000, cash: 15000 })
  assert.equal(expenseProblem('reimbursement', d, loan, accounts), '')
  const req = draftRequest('reimbursement', d)
  assert.equal(req.p_payload.id, 'draft')
  assert.deepEqual(req.p_payload.attachment_urls, ['a.pdf'])
  assert.equal(req.p_payload.loan_offset_amount, '350.00')
  assert.equal(req.p_payload.travel_loan_id, loan.id)
  assert.equal(req.p_payload.multiple_reimbursees, true)
  assert.equal(req.p_lines[0].id, 'a')
  assert.deepEqual(req.p_lines.map(l => l.project_id), ['A', 'B'])
  assert.equal(req.p_payees.length, 2)
  assert.equal(req.p_payees[1].amount, '50')
  assert.ok(!('bank_account' in req.p_payees[0]))
})
test('fully offset claim carries no payees, rejects oversized and stale offsets', () => {
  const d = claim()
  d.lines[1].amount = '237'
  assert.equal(expenseProblem('reimbursement', d, loan, []), '')
  assert.deepEqual(draftRequest('reimbursement', d).p_payees, [])
  d.offset = '350.01'
  assert.match(expenseProblem('reimbursement', d, loan, accounts), /冲借款/)
  d.offset = '350'
  assert.match(expenseProblem('reimbursement', d, { ...loan, available: 34999 }, accounts), /冲借款/)
  d.offset = '200'
  d.recipients[1].amount = '49.99'
  assert.match(expenseProblem('reimbursement', d, loan, accounts), /分配/)
  assert.match(expenseProblem('reimbursement', d, loan, []), /收款账户/)
})
test('repayment respects per-line and total limits', () => {
  const d = claim()
  d.lines[0].item = 'item-1'
  d.lines[1].item = 'item-1'
  d.lines[1].amount = '137.01'
  assert.match(expenseProblem('repayment', d, loan, []), /明细金额/)
  d.lines[1].item = 'item-2'
  assert.equal(expenseProblem('repayment', d, loan, []), '')
  d.lines[0].amount = '249.99'
  assert.match(expenseProblem('repayment', d, loan, []), /余额/)
  const req = draftRequest('repayment', d)
  assert.equal(req.p_payload.loan_id, loan.id)
  assert.equal(req.p_items[1].loan_item_id, 'item-2')
})
test('do not silently coerce masked funds, excessive precision or invalid taxes', () => {
  for (const bad of [null, undefined, ' ', '***', '206.123', '1e3', -1, NaN]) assert.equal(cents(bad), null)
  assert.equal(cents('0.01'), 1)
  const d = claim()
  assert.equal(taxIncluded(d.lines[0]), '13.00')
  d.lines[0].tax = '113.01'
  assert.match(expenseProblem('reimbursement', d, loan, accounts), /税额/)
  d.lines[0].taxRate = '100.01'
  assert.match(expenseProblem('reimbursement', d, loan, accounts), /税率/)
})
