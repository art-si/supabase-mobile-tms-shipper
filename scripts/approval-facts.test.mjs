import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'
import { coreUrl } from './page-controls.mjs'

const code = stripTypeScriptTypes(readFileSync(new URL('../src/utils/finance/approval-facts.ts', import.meta.url), 'utf8'))
  .replace(/@mobile-core\/(money|record-id|api-values)\b/g, (_, name) => coreUrl(name + '.ts'))
const { approvalFacts } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
const fact = (label, value) => ({ label, value })

test('loan approval translates context keys and decodes JSON string scalars exactly once', () => {
  const fields = [fact('amount', '"10.00"'), fact('loanNo', '"JK202612-001"'), fact('itemCount', '1'), fact('payeeCount', '"2"')]
  assert.deepEqual(approvalFacts({ businessType: 'fms_travel_loan', metrics: [], fields }), [
    fact('金额', '¥10.00'), fact('借款单号', 'JK202612-001'), fact('明细数', '1'), fact('收款账户数', '2')
  ])
  assert.equal(fields[1].value, '"JK202612-001"')
})

test('expense approval supports dedicated Chinese metrics and business fields without duplicate numbers', () => {
  assert.deepEqual(approvalFacts({
    businessType: 'tms_expense_reimbursement', businessNo: 'BX-001',
    metrics: [fact('报销金额', '¥ 1,234.50'), fact('费用笔数', '3 笔')],
    fields: [fact('reimbursementNo', '"BX-001"'), fact('total_amount', '"1234.5"'), fact('loanOffsetAmount', '0'),
      fact('cashAmount', 1234.5), fact('waybill_count', 0), fact('plannedPaymentDate', '"2026-12-01"'), fact('费用归属', '华南运输部')]
  }), [
    fact('报销单号', 'BX-001'), fact('报销金额', '¥1,234.50'), fact('费用笔数', '3 笔'),
    fact('冲借款金额', '¥0.00'), fact('应付现金', '¥1,234.50'), fact('运单数量', '0'),
    fact('计划付款日期', '2026-12-01'), fact('费用归属', '华南运输部')
  ])
})

test('travel, repayment and currency formatting preserve literal identifiers and legitimate zero values', () => {
  assert.deepEqual(approvalFacts({ business_type: 'fms_travel_application', fields: [
    fact('application_no', '"000012"'), fact('itemCount', 2), fact('预计天数', '5 天'), fact('申请金额', '￥0.00')
  ] }), [fact('申请单号', '000012'), fact('行程段数', '2'), fact('预计天数', '5 天'), fact('申请金额', '¥0.00')])
  assert.deepEqual(approvalFacts({ businessType: 'fms_travel_repayment', currencyCode: 'USD', fields: [
    fact('repaymentNo', '"HK-1"'), fact('amount', '"10.30"'), fact('loanId', '"internal-id"')
  ] }), [fact('还款单号', 'HK-1'), fact('金额', 'USD 10.30')])
})

test('hidden values, private fields, IDs and nested payloads never enter the displayed facts', () => {
  const secret = 'private-value'
  const fields = [fact('bankAccount', secret), fact('收款账户', secret), fact('收款账号', secret),
    fact('付款流水', secret), fact('手机号', secret), fact('futureProperty', secret), fact('employeeId', secret),
    fact('申请人', '00000000-1111-2222-3333-444444444444'), fact('reason', { data: secret }),
    fact('purpose', JSON.stringify([secret])), fact('amount', 'null'), fact('amount', 'bad'),
    { label: '借款单号', value: secret, access: 'hidden' }, { label: '付款方式', value: secret, visible: false },
    { label: '申请人', value: secret, hidden: true }, { label: '申请人', value: secret, sensitive: true },
    { label: '付款方式', key: 'bank_account', value: secret }, { label: 'amount', value: '1024', access: 'masked' },
    fact('报销金额', '***')]
  assert.deepEqual(approvalFacts({ fields, warnings: ['请核对单据'] }),
    [fact('金额', '***'), fact('报销金额', '***'), fact('提示', '请核对单据')])
})
