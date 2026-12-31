import assert from 'node:assert/strict'
import test from 'node:test'
import { numberRuleMessage } from '../src/utils/records/number-rule.ts'
import {
  cents, draftRequest, expenseProblem, newDraft, newLine, newRecipient, paymentAllowed, paymentFundAllowed,
  canRegisterPayment, taxIncluded, totals
} from '../src/utils/finance/expense.ts'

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

test('first and partial payments require real payees, a consistent ledger and current grants', () => {
  const menu = 'FinanceLoanApplication'
  const payable = { ...firstLoan, payees: [normalBank] }
  assert.equal(canRegisterPayment('loan', payable), true)
  assert.equal(canRegisterPayment('loan', { ...payable, paid_amount: '10', payments: [{ is_demo: false }] }), true)
  assert.equal(paymentAllowed(menu, [menu + ':View', menu + ':Pay']), true)
  assert.equal(paymentAllowed(menu, [menu + ':View', menu + ':SimulatePayment']), false)
  assert.equal(paymentAllowed(menu, [menu + ':Pay']), false)
  for (const invalid of [
    firstLoan, { is_demo: true }, { is_demo: undefined }, { paid_amount: undefined }, { payments: undefined },
    { payments: [{ is_demo: true }] }, { payments: [{ is_demo: false, bank_reference: 'DEMO-100' }] },
    { payees: [] }, { payees: [testBank, normalBank] },
    { payees: [{ ...normalBank, bank_account: ' test-fms-3' }] },
    { payees: [{ ...normalBank, bank_name: testBank.bank_name }] }
  ]) assert.equal(canRegisterPayment('loan', { ...payable, ...invalid }), false)
  assert.equal(canRegisterPayment('repayment', { is_demo: false }), true)
  assert.equal(canRegisterPayment('repayment', { is_demo: true }), false)
  assert.equal(canRegisterPayment('repayment', { is_demo: false, receipts: [{ is_demo: true }] }), false)
  assert.equal(canRegisterPayment('repayment', { is_demo: false, receipts: [{ is_demo: false, bank_reference: 'DEMO-101' }] }), false)
  assert.equal(canRegisterPayment('repayment', { is_demo: false, bank_reference: ' demo-1' }), false)
})

test('require an active, real fund in the same tenant', () => {
  const fund = { id: 'cash', tenant_id: 'tenant', status: 'active', account_name: '普通出纳' }
  assert.equal(paymentFundAllowed(fund, 'tenant'), true)
  for (const invalid of [{ status: 'disabled' }, { tenant_id: 'other' }, { is_demo: true },
    { account_name: ' 界面验收出纳' }, { account_name: '' }, { account_no_masked: 'TEST-FMS-001' },
    { account_code: 'DEMO-001' }, { name: '界面验收备用账户' }]) {
    assert.equal(paymentFundAllowed({ ...fund, ...invalid }, 'tenant'), false)
  }
})

test('reimbursement validates payee snapshots and field permissions', () => {
  const access = { reimbursementAmounts: 'read', payeeDetails: 'read', paymentExecution: 'edit' }
  const claim = { is_demo: false, field_access: access,
    payees: [{ bank_account_snapshot: normalBank.bank_account, bank_name_snapshot: normalBank.bank_name }] }
  assert.equal(canRegisterPayment('reimbursement', claim), true)
  assert.equal(canRegisterPayment('reimbursement', { ...claim, field_access: undefined }), false)
  assert.equal(canRegisterPayment('reimbursement', { ...claim, is_demo: true }), false)
  assert.equal(canRegisterPayment('reimbursement', { ...claim, payees: [
    { bank_account_snapshot: testBank.bank_account, bank_name_snapshot: testBank.bank_name }
  ] }), false)
  for (const denied of [{ payeeDetails: 'masked' }, { reimbursementAmounts: 'hidden' }, { paymentExecution: 'read' }]) {
    assert.equal(canRegisterPayment('reimbursement', { ...claim, field_access: { ...access, ...denied } }), false)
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
