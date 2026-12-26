import assert from 'node:assert/strict'
import { resolve, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const site = 'http://localhost:5186'
const root = resolve(process.env.TMS_SMOKE_BUILD || 'dist/qa-business-h5')
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
page.setDefaultTimeout(30000)
const errors = []
const writes = []
const actions = {
  FinancePayableApplication: ['Add', 'Push'],
  FinancePayablePayment: ['Add', 'Edit', 'Confirm'],
  FinancePurchasePayable: ['Add'],
  FinanceReceipt: ['Add', 'Confirm'],
  FinanceFinancialReceivable: ['Add', 'Writeoff'],
  FinancePayableWriteoff: ['Writeoff'],
  FinanceReceiptWriteoff: ['Check', 'Writeoff']
}
const menu = Object.keys(actions)
const grants = menu.flatMap(m => ['View', ...actions[m]].map(b => m + ':' + b))
const checks = []
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const tenant = 'tenant-a'
const supplier = { id: 'supplier', name: '华东运输服务有限公司' }
const customer = { id: 'customer', name: '华南配送服务有限公司' }
const fund = { id: 'fund', name: '人民币账户', category: 'bank', account_set_id: 'book', currency_code: 'CNY' }
const scheme = { id: 'scheme', tenant_id: tenant, name: '同币种核销', enabled: true }
const options = {
  financial_type: [{ id: 'type', name: '一般单据', is_default: true }], organization: [{ id: 'org', name: '总公司' }],
  company: [{ id: 'org', name: '总公司' }], customer: [customer], supplier: [supplier], project: [],
  method: [{ id: 'method', name: '转账', category: 'bank' }], unit: [{ id: 'unit', name: '件' }],
  purpose: [{ id: 'purpose', name: '货款', payable_writeoff: true }], fund: [fund], scheme: [scheme],
  tax: [{ id: '13', name: '13%' }], currency: [{ id: 'CNY', name: '人民币' }]
}
const doc = { tenant_id: tenant, currency_code: 'CNY', amount: 130.15, business_date: '2024-01-01', status: 'approved', available_amount: 130.15 }
const line = { supplier_name: supplier.name, id: 'pl', settlement_method_id: 'method', fund_account_id: 'fund',
  fund_account_name: fund.name, amount: 130.15, unassigned_amount: 130.15, bank_account: '62200000001678' }
const ap = { ...doc, supplier_name: supplier.name, supplier_id: supplier.id, account_set_id: 'book', counterparty_key: supplier.id }
const ar = { ...doc, customer_id: customer.id, customer_name: customer.name, settlement_organization_id: 'org' }
const payment = { ...ap, id: 'payment', document_no: 'FK-1', lines: [line], version: 1 }
const application = { ...ap, id: 'application', document_no: 'SQ-1', lines: [line] }
const payable = { ...ap, id: 'payable', document_no: 'YF-1', total_amount: 130.15 }
const receipt = { ...ar, id: 'receipt', documentNo: 'SK-1', fund_account_id: 'fund', lines: [] }
const receivable = { ...ar, id: 'receivable', document_no: 'YS-1', total_amount: 130.15 }
let revoked = ''
let stale = false
let simulateFailure = false
page.on('pageerror', error => errors.push(error.message))
await page.route('**/*', async route => {
  const req = route.request()
  const url = new URL(req.url())
  if (url.origin === site) {
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (isAbsolute(relative(root, path)) || relative(root, path).startsWith('..')) return route.abort()
    return route.fulfill({ path })
  }
  if (!/^\/(auth|functions|rest)\/v1\//.test(url.pathname)) return route.abort()
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  const reply = (json, status = 200) => route.fulfill({ json, headers, status })
  const list = item => reply({ data: [item], total: 1 })
  const name = url.pathname.split('/').pop()
  const body = req.postDataJSON() || {}
  if (name === 'token') return reply({ access_token: 'employee-fixture', refresh_token: 'refresh-fixture', expires_in: 3600, user: { id: 'account-id', email: 'test@example.invalid' } })
  if (req.headers().authorization !== 'Bearer employee-fixture') return reply({}, 401)
  switch (name) {
    case 'user': return reply({ id: 'account-id', email: 'test@example.invalid' })
    case 'tms-shipper': return reply({ code: 'SHIPPER_NOT_BOUND' }, 403)
    case 'get_menus_for_current_applications': return reply({ fms: menu.map(name => ({ name, type: 'menu' })) })
    case 'get_current_user_button_permissions': return reply(grants.filter(item => item !== revoked).map(name => ({ name, type: 'button' })))
    case 'sys_user': return reply([{ id: 'staff-id', tenant_id: tenant }])
    case 'fms_payable_settlement_list_secure': return list(body.p_kind === 'payment' ? payment : application)
    case 'fms_purchase_payable_list_secure': return list(payable)
    case 'fms_receivable_workspace_secure': return list(body.p_kind === 'receipt' ? receipt : receivable)
    case 'fms_payable_settlement_options_secure': return reply({ ...options, tenant_id: tenant, document_type: options.financial_type,
      bank: [{ id: 'bank', supplier_id: supplier.id, bank_name: '测试银行', account_name: supplier.name, bank_account: line.bank_account }] })
    case 'fms_ar_options_secure': case 'fms_payable_options_secure': return reply(options[body.p_kind || body.p_type] || [])
    case 'fms_payable_currency_context_secure': return reply({ currencies: options.currency, configured: true })
    case 'fms_payable_writeoff_workspace_secure': return reply({ primary: [{ ...payable, document_id: payable.id }],
      secondary: [{ ...payment, id: line.id, document_id: payment.id }], schemes: [scheme] })
    case 'fms_receivable_writeoff_candidates_secure': {
      const base = { tenantId: tenant, customerId: customer.id, organizationId: 'org', currencyCode: 'CNY',
        businessDate: ar.business_date, availableAmount: stale ? 88 : 130.15 }
      return reply({ records: [
        { ...base, id: 'ar-line', sourceType: 'financial', status: 'approved', documentId: receivable.id, documentNo: receivable.document_no },
        { ...base, id: 'receipt', sourceType: 'receipt', status: 'confirmed', documentId: receipt.id, documentNo: receipt.documentNo },
        { ...base, id: 'other', sourceType: 'receipt', status: 'confirmed', documentId: 'other', documentNo: 'OTHER', customerId: 'other' }
      ] })
    }
    case 'fms_check_receivable_writeoff_secure':
      checks.push(body)
      return reply([{ availableAmount: 130.15 }, { availableAmount: 130.15 }])
    case 'fms_save_payable_settlement_secure': case 'fms_save_purchase_payable_secure':
    case 'fms_push_payable_settlement_secure': case 'fms_save_receipt_secure': case 'fms_save_receivable_document_secure':
    case 'fms_act_payable_settlement_secure': case 'fms_act_receipt_secure':
    case 'fms_execute_receivable_writeoff_secure': case 'fms_payable_writeoff_secure':
      writes.push({ name, body })
      if (simulateFailure) return reply({ code: 'result_unavailable' }, 503)
      if (name === 'fms_act_payable_settlement_secure') payment.status = 'confirmed'
      if (name === 'fms_act_receipt_secure') receipt.status = 'confirmed'
      if (name === 'fms_payable_writeoff_secure') return reply(['record-id'])
      return reply(name.includes('receiv') || name.includes('receipt') ? 'saved-id' : { id: 'saved-id' })
    default: errors.push(name); return reply({}, 404)
  }
})
const text = name => page.getByText(name, { exact: true }).last()
const tap = name => text(name).tap()
const button = name => page.getByRole('button', { name, exact: true }).last()
const field = id => page.locator('#' + id + ' input, input#' + id + '-input').last()
async function select(id, label) {
  await page.locator('#' + id).last().tap()
  await page.getByRole('dialog').last().getByRole('button', { name: label }).last().tap()
}
async function capture(name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.evaluate(() => {
    document.activeElement?.blur()
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await page.waitForTimeout(450)
  await page.screenshot({ path: 'dist/finance-' + name + '.png', fullPage: true })
}
async function list(key) {
  await page.goto(site + '/#/pages/business/index?key=' + key)
  await page.waitForURL(/business\/index/)
}
async function open(key, number, action) {
  await list(key)
  await tap(number)
  await button(action).tap()
  await page.waitForURL(/finance\/index/)
}
async function confirm(action) {
  await page.getByRole('dialog', { name: action + '？' }).waitFor({ state: 'hidden' })
  await button(action).tap()
  await page.getByRole('dialog', { name: action + '？' }).getByRole('button', { name: action, exact: true }).tap()
  await page.getByRole('dialog', { name: action + '？' }).waitFor({ state: 'hidden' })
}
async function saved(length, name) {
  await page.waitForURL(/business\/index/)
  assert.equal(writes.length, length)
  assert.equal(writes.at(-1).name, name)
  return writes.at(-1).body
}
try {
  await page.goto(site)
  await page.locator('input[autocomplete=username], input[name=username], input[placeholder="手机号或邮箱"]').first().fill('test@example.invalid')
  await page.locator('input[autocomplete=current-password], input[type=password]').first().fill('fixture-password')
  await button('登录').tap()
  await text('付款申请单').waitFor()
  for (const [key, title] of [['paymentRequest', '付款申请单'], ['payment', '付款单'], ['payable', '财务应付单'], ['receipt', '收款单'], ['receivable', '财务应收单']]) {
    await page.setViewportSize({ width: key === 'payment' ? 320 : key === 'receivable' ? 440 : 375, height: 800 })
    await list(key)
    await tap('新建' + title)
    await button('保存草稿').waitFor()
    const n = writes.length
    await capture(key)
    if (key.startsWith('payment')) {
      await field('reason').fill('补付货款')
      await select('supplier-0', supplier.name)
      await select('bank-0', /尾号 1678/)
      await select('fund-0', fund.name)
    } else {
      await select('party', key === 'payable' ? supplier.name : customer.name)
      if (key === 'receipt') await select('account', fund.name)
      else {
        await field('description-0').fill('干线运输服务')
        if (key === 'payable') {
          await select('unit-0', '件')
          await select('tax-0', '13%')
        } else await field('tax-0').fill('6')
      }
    }
    await field('amount-0').fill('0')
    await button('保存草稿').tap()
    const invalidAmount = page.getByText(/请输入大于零/).last()
    await invalidAmount.waitFor()
    assert.equal(writes.length, n)
    await field('amount-0').fill('130.15')
    await field('amount-0').blur()
    await invalidAmount.waitFor({ state: 'hidden' })
    if (key === 'receipt') {
      await button('增加明细').tap()
      await field('amount-1').fill('0.01')
      await field('amount-1').blur()
    }
    await button('保存草稿').tap()
    const body = await saved(n + 1, 'fms_save_' + (key === 'receipt' ? 'receipt' : key === 'receivable' ? 'receivable_document' : key === 'payable' ? 'purchase_payable' : 'payable_settlement') + '_secure')
    if (key === 'receipt') assert.equal(body.p_payload.lines[1].amount, 0.01)
    else if (key === 'receivable') assert.equal(body.p_payload.lines[0].enteredGrossAmount, 130.15)
    else if (key === 'payable') assert.equal(body.p_document.payment_plans[0].amount, 130.15)
    else {
      assert.equal(body.p_document.lines[0].bank_account, line.bank_account)
      assert.equal(body.p_document.kind, key === 'paymentRequest' ? 'application' : 'payment')
    }
  }
  await open('paymentRequest', 'SQ-1', '生成付款单')
  await confirm('生成付款单')
  assert.equal((await saved(6, 'fms_push_payable_settlement_secure')).p_source, 'application')
  payment.status = 'draft'
  await open('payment', 'FK-1', '填写付款账户')
  await field('reference-0').fill('TEST')
  await button('保存账户').tap()
  assert.equal((await saved(7, 'fms_save_payable_settlement_secure')).p_document.lines[0].bank_reference, 'TEST')
  payment.status = 'approved'
  await open('payment', 'FK-1', '登记付款')
  await button('登记付款').waitFor()
  await capture('confirm')
  assert.doesNotMatch(await page.locator('body').innerText(), /62200000001678/)
  await button('登记付款').tap()
  await page.getByRole('dialog', { name: '登记付款？' }).getByRole('button', { name: '取消' }).tap()
  assert.equal(writes.length, 7)
  await confirm('登记付款')
  assert.equal((await saved(8, 'fms_act_payable_settlement_secure')).p_action, 'confirm')
  await open('receipt', 'SK-1', '确认到账')
  await confirm('确认到账')
  assert.equal((await saved(9, 'fms_act_receipt_secure')).p_action, 'confirm')
  for (const [key, number, label, target] of [['receivable', 'YS-1', '收款核销', /SK-1/], ['payment', 'FK-1', '应付核销', /YF-1/]]) {
    await open(key, number, label)
    await select('target', target)
    await field('amount').fill('130.16')
    await button('确认核销').tap()
    await page.getByText(/不超过双方/).waitFor()
    await field('amount').fill('110.15')
    await capture(key + '-writeoff')
    if (key === 'receivable') {
      stale = true
      await confirm('确认核销')
      await page.getByText(/余额已变化/).waitFor()
      assert.equal(writes.length, 9)
      stale = false
      await field('amount').fill('120.15')
      revoked = 'FinanceReceiptWriteoff:Check'
      await confirm('确认核销')
      await page.getByText(/暂无此项权限/).last().waitFor()
      assert.equal(writes.length, 9)
      assert.equal(checks.length, 0)
      revoked = ''
    }
    await confirm('确认核销')
    if (key === 'receivable') {
      const payload = (await saved(10, 'fms_execute_receivable_writeoff_secure')).p_payload
      assert.deepEqual(checks, [{ p_payload: payload }])
      assert.deepEqual(payload.sides.map(row => row.id), ['ar-line', receipt.id])
    } else {
      const items = (await saved(11, 'fms_payable_writeoff_secure')).p_items
      assert.deepEqual(items, [{ payable_id: payable.id, payment_line_id: line.id, amount: 110.15 }])
    }
  }
  receipt.status = 'approved'
  await open('receipt', 'SK-1', '确认到账')
  await text('SK-1').waitFor()
  await button('确认到账').waitFor()
  revoked = 'FinanceReceipt:Confirm'
  await confirm('确认到账')
  await page.getByText(/暂无此项权限/).last().waitFor()
  assert.equal(writes.length, 11)
  revoked = ''
  simulateFailure = true
  await confirm('确认到账')
  await page.getByText(/结果暂未确认/).waitFor()
  assert.equal(writes.length, 12)
  assert.equal(await button('确认到账').getAttribute('aria-disabled'), 'true')
  assert.deepEqual(errors, [])
  console.log('PASS finance H5: five draft types, payment push, funding, confirmation, AR/AP writeoff, changed balance, revoked Check and Confirm, matching AR check/execute payloads and uncertain result.')
} catch (error) {
  console.log(page.url(), await page.locator('body').innerText().catch(() => ''), errors)
  await page.screenshot({ path: 'dist/finance-failure.png' }).catch(() => undefined)
  throw error
} finally {
  await browser.close()
}
