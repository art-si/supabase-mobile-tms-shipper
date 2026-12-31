import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

const source = file => stripTypeScriptTypes(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'))
const moduleUrl = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
const workspace = moduleUrl(source('utils/workspace').replaceAll('import.meta.env', '{}'))
const finance = moduleUrl(source('utils/finance/finance')
  .replace(/import .* from '@\/api\/business'/, 'const object = value => value || {}')
  .replace('@/utils/workspace', workspace))
const { cents, choices, financeActions, newDraft, newLine, validateMatch } = await import(finance)
const { validateDraft } = await import(moduleUrl(source('utils/finance/finance-validation')
  .replace('@mobile-core/iso-calendar-date', new URL('../src/_mobile-core/iso-calendar-date.ts', import.meta.url).href)
  .replace('./finance', finance)))

test('customer and supplier choices separate the code without splitting names or changing other menus', () => {
  const name = '华东 · 供应链管理有限公司物流运输分公司'
  const rows = [{ id: '1', name, code: ' KH-000123 ' }, { id: '2', name, code: 407 },
    { id: '3', name: '自营', code: '自营' }, { id: '4', name: '分部' }, { id: '5', code: 'missing' }]
  assert.deepEqual(choices(rows, 'secondary'), [
    { id: '1', name, secondaryLabel: 'KH-000123' }, { id: '2', name, secondaryLabel: '407' },
    { id: '3', name: '自营' }, { id: '4', name: '分部' }
  ])
  assert.deepEqual(choices(rows.slice(0, 1)), [{ id: '1', name: name + ' · KH-000123' }])
})

test('money stays in cents, rejects hidden, exponent, sign and fractional-cent values', () => {
  assert.equal(cents('999999999999.99'), 99999999999999)
  assert.equal(cents(0.1) + cents('0.20'), 30)
  for (const value of [null, undefined, false, '1e2', '-20', '1.005', 'NaN', '∞', '0.', ' 4']) assert.equal(cents(value), 0)
})
test('cash confirmation needs an approved document, a visible amount and explicit permission', () => {
  const grants = ['FinancePayablePayment:View', 'FinancePayablePayment:Confirm']
  const payment = { id: 'p', amount: 2, status: 'approved' }
  assert.equal(financeActions('payment', grants, payment)[0].action, 'confirm')
  for (const restriction of [{ frozen: true }, { status: 'draft' }, { status: 'confirmed' }, { amount: null }]) {
    assert.deepEqual(financeActions('payment', grants, { ...payment, ...restriction }), [])
  }
  assert.deepEqual(financeActions('payment', grants.slice(0, 1), payment), [])
  assert.deepEqual(financeActions('payment', grants.slice(1), payment), [])
})
test('AR writeoff requires document check and execution grants, independently of AP', () => {
  const ar = ['FinanceReceiptWriteoff:View', 'FinanceReceiptWriteoff:Check', 'FinanceReceiptWriteoff:Writeoff']
  for (const [key, status, source] of [
    ['receipt', 'confirmed', ['FinanceReceipt:View']],
    ['receivable', 'approved', ['FinanceFinancialReceivable:View', 'FinanceFinancialReceivable:Writeoff']]
  ]) {
    const row = { id: 'ar', status, customerId: 'party', availableAmount: 5 }
    const grants = [...source, ...ar]
    assert.equal(financeActions(key, grants, row)[0].action, 'writeoff')
    for (const missing of grants) {
      assert.deepEqual(financeActions(key, grants.filter(grant => grant !== missing), row), [], missing)
    }
  }
  const ap = ['FinancePayablePayment:View', 'FinancePayableWriteoff:View', 'FinancePayableWriteoff:Writeoff']
  assert.equal(financeActions('payment', ap, { id: 'ap', status: 'confirmed' })[0].action, 'writeoff')
})
test('writeoff rejects cross-party, cross-book, wrong-source, currency, early date and overpayment', () => {
  const row = { id: '1', document: 'doc', date: '2026-01-02', currency: 'CNY', book: 'a', party: 'x', available: 101 }
  const match = { source: [row], target: [{ ...row, id: '2' }], schemes: [{ id: 'rule' }] }
  const form = { source: '1', target: '2', amount: '1.01', date: '2026-01-03', scheme: 'rule' }
  assert.equal(validateMatch(match, form, false), '')
  for (const invalid of [{ book: 'b' }, { currency: 'USD' }, { linked: 'other' }, { date: '2026-01-04' }, { party: 'y' }, { available: 100 }]) {
    assert.ok(validateMatch({ ...match, target: [{ ...row, ...invalid, id: '2' }] }, form, false))
  }
  assert.ok(validateMatch(match, { ...form, scheme: '' }, false))
})
test('payments from several lines share source allowance and must stay in one account set', () => {
  const draft = newDraft('2026-12-26')
  const task = { key: 'payment', action: 'create' }
  const records = [{ id: 'id', currency_code: 'CNY', amount: 1.01, payable_writeoff: true, category: 'bank' }]
  const options = { purpose: records, method: records, bank: [], type: records, organization: records,
    currency: [{ id: 'CNY' }], payable: records, fund: [{ ...records[0], account_set_id: 'a' }, { ...records[0], id: 'other', account_set_id: 'b' }] }
  Object.assign(draft, { organization: 'id', type: 'id', reason: '服务费' })
  const line = { ...newLine(), amount: '1', method: 'id', purpose: 'id', source: 'id', fund: 'id' }
  draft.lines = [line, { ...line, amount: '0.01' }]
  assert.equal(validateDraft(task, draft, options), '')
  draft.lines[1].amount = '0.02'
  assert.match(validateDraft(task, draft, options), /超过来源/)
  draft.lines[1].amount = '0.01'
  draft.lines[1].fund = 'other'
  assert.match(validateDraft(task, draft, options), /不同账套/)
})
