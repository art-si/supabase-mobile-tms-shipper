import assert from 'node:assert/strict'
import { resolve, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const site = 'http://localhost:5186'
const root = resolve(process.env.TMS_SMOKE_BUILD || 'dist/qa-business-h5')
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const page = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
page.setDefaultTimeout(60000)
const errors = []
const writes = []
const menus = ['WaybillCost', 'CustomerSettlement', 'CarrierSettlement', 'InvoiceManagement', 'ExpenseReimbursement'].map(name => 'Finance' + name)
const grants = menus.flatMap(menu => ['View', 'Add', 'Edit', 'Pay', 'Convert', 'Submit'].map(action => menu + ':' + action))
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const tenant = 'ffffffff-ffff-4fff-8fff-aaaaaaaaaaaa'
const cost = { id: 'cost-id', tenant_id: tenant, cost_no: 'FY-001', waybill_id: 'wb-id', waybill_no_snapshot: 'YD-001', amount: 40,
  field_access: { costAmounts: 'read', paymentDetails: 'edit' }, audit_status: 'approved', settlement_status: 'unsettled' }
const pay = { id: 'bx-id', tenant_id: tenant, reimbursement_no: 'BX-01', source_type: 'waybill', status: 'partially_paid',
  total_amount: 50, remaining_amount: 12.34, payee_name: '徐师傅', payee_bank: '测试银行', payee_account: '621234567890',
  payment_method: 'bank_transfer', field_access: { reimbursementAmounts: 'read', payeeDetails: 'read', paymentExecution: 'edit' } }
const customer = { id: 'customer-id', tenant_id: tenant, customer_name: '华东综合运输及配送有限公司杭州分公司', customer_code: 'KH-01' }
const carrier = { id: 'carrier-id', company_name: '华东货运', carrier_code: 'CYS-01' }
const invoice = { id: 'fp-id', invoice_no: 'FP-100', status: 'draft', invoice_type: 'electronic', direction: 'output',
  issue_date: '2026-01-01', customer_id: customer.id, counterparty_name_snapshot: customer.customer_name, tax_rate: 9,
  amount_excluding_tax: 100, tax_amount: 9, total_amount: 109, field_access: { invoiceAmounts: 'edit', invoiceAttachments: 'edit' } }
let stale = false
let revoked = false
let uncertain = false
page.on('pageerror', err => errors.push(err.message))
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
  const list = (...records) => reply({ records, total: records.length })
  const name = url.pathname.split('/').pop()
  const body = req.postDataJSON() || {}
  if (name === 'token') return reply({ access_token: 'employee-fixture', refresh_token: 'refresh-fixture', expires_in: 3600, user: { id: 'account-id', email: 'test@example.invalid' } })
  if (req.headers().authorization !== 'Bearer employee-fixture') return reply({}, 401)
  switch (name) {
    case 'user': return reply({ id: 'account-id', email: 'test@example.invalid' })
    case 'tms-shipper': return reply({ code: 'SHIPPER_NOT_BOUND' }, 403)
    case 'get_menus_for_current_applications': return reply({ fms: menus.map(name => ({ name, type: 'menu' })) })
    case 'get_current_user_button_permissions': return reply(grants.filter(item => !revoked || !item.endsWith(':Pay')).map(name => ({ name, type: 'button' })))
    case 'sys_user': return reply([{ id: 'staff-id', tenant_id: tenant }])
    case 'tms_list_customer_statements_secure': case 'tms_list_carrier_statements_secure': return list()
    case 'tms_list_invoices_secure': return list(invoice)
    case 'tms_get_invoice_secure': return reply(invoice)
    case 'tms_list_invoice_statement_links_secure': return reply([{ statement_id: 'prior', statement_no: 'DZ-002', linked_amount: 9 }])
    case 'tms_list_customer_selector_secure': return list(customer)
    case 'tms_list_carrier_options_secure': return reply([carrier])
    case 'tms_list_customer_statement_eligible_waybills_secure':
      return list({ id: 'wb-id', order_id: 'order-id', waybill_no: 'YD-001', order_no: 'YS-001', receivable_amount: 500 })
    case 'tms_list_carrier_statement_eligible_costs_secure': return list({ id: cost.id, waybill_no: 'YD-002', cost_amount: 180.5 })
    case 'tms_list_invoiceable_statements_secure': return list({ statement_id: 'statement-id', statement_no: 'DZ-001', uninvoiced_amount: 109 })
    case 'tms_expense_item': return reply([{ id: 'item-id', item_name: '路桥费' }])
    case 'tms_list_waybill_cost_options_secure': return list({ id: 'wb-id', waybill_no: 'YD-001', tenant_id: tenant })
    case 'tms_list_waybill_cost_leg_options_secure': return reply([{ id: '', name: '主单 / 共用费用' }])
    case 'tms_list_waybill_costs_secure': return list(cost)
    case 'tms_get_waybill_cost_secure': return reply(cost)
    case 'tms_list_expense_reimbursements_secure': return list(pay, { ...pay, id: 'invalid', source_type: 'travel', reimbursement_no: 'CC-01' })
    case 'tms_get_expense_reimbursement_secure': return reply(stale ? { ...pay, remaining_amount: 9 } : pay)
    case 'fms_list_fund_account_options_secure': return reply([{ id: 'fund-id', tenant_id: tenant, status: 'active', account_name: '测试付款账户' }])
    case 'tms_create_customer_statement_by_orders_secure': case 'tms_create_carrier_statement_secure':
    case 'save_tms_invoice_secure': case 'tms_save_waybill_cost_classified_secure': case 'tms_save_waybill_cost_batch_secure':
    case 'create_tms_expense_reimbursement_with_driver_secure': case 'execute_fms_expense_reimbursement_secure': case 'start_workflow':
      writes.push({ name, body })
      if (uncertain) return reply({}, 503)
      if (body.p_lines) return reply(body.p_lines.map((_, i) => ({ id: String(i) })))
      return reply('saved-id')
    default: errors.push(name); return reply({}, 404)
  }
})
const text = name => page.getByText(name, { exact: true }).last()
const tap = name => text(name).tap()
const button = name => page.getByRole('main').last().getByRole('button', { name, exact: true }).last()
const field = id => page.locator('#' + id + ' input, input#' + id + '-input').last()
async function choice(label, value, multiple = false) {
  await tap('选择' + label)
  const dialog = page.getByRole('dialog', { name: '选择' + label })
  await dialog.getByText(value, { exact: true }).tap()
  if (multiple) {
    const selected = dialog.getByRole('button', { pressed: true }).filter({ hasText: value })
    await selected.locator('.mobile-selection-mark--selected').waitFor()
    await selected.tap()
    await dialog.getByText('确定（0）', { exact: true }).waitFor()
    await dialog.getByText(value, { exact: true }).tap()
    await dialog.getByText('确定（1）', { exact: true }).tap()
  }
  await dialog.waitFor({ state: 'hidden' })
}
async function select(id, value) {
  await page.locator('#' + id).last().tap()
  await page.getByRole('dialog').last().getByRole('button', { name: value }).last().tap()
}
async function open(key, label) {
  await page.goto(site + '/#/pages/business/index?key=' + key)
  await button(label).tap()
  await page.waitForURL(/settlement\//)
}
async function saved(n, name) {
  await page.waitForURL(/business\/index/)
  assert.equal(writes.length, n)
  assert.equal(writes.at(-1).name, name)
  return writes.at(-1).body
}
async function confirm(action) {
  await button(action).tap()
  await page.locator('[role=dialog],[role=alertdialog]').filter({ hasText: '确认' + action + '？' })
    .getByRole('button', { name: action, exact: true }).tap()
}
async function capture(name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.evaluate(() => {
    document.activeElement?.blur()
    window.scrollTo({ top: 0, behavior: 'instant' })
  })
  await page.waitForTimeout(450)
  await page.screenshot({ path: 'dist/settlement-' + name + '.png', fullPage: true })
}
try {
  await page.goto(site)
  await page.locator('input[autocomplete=username], input[name=username], input[placeholder="手机号或邮箱"]').first().fill('test@example.invalid')
  await page.locator('input[autocomplete=current-password], input[type=password]').first().fill('fixture-password')
  await page.getByRole('button', { name: '登录', exact: true }).tap()
  await text('客户对账').waitFor()
  await open('customerSettlement', '新建客户对账单')
  await choice('客户', customer.customer_name)
  await choice('待对账订单', 'YS-001', true)
  await capture('statement-320')
  await tap('保存草稿')
  assert.deepEqual((await saved(1, 'tms_create_customer_statement_by_orders_secure')).p_order_ids, ['order-id'])
  await open('carrierSettlement', '新建承运商对账单')
  await choice('承运商', carrier.company_name)
  await choice('待对账费用', 'YD-002', true)
  await tap('保存草稿')
  assert.deepEqual((await saved(2, 'tms_create_carrier_statement_secure')).p_cost_ids, ['cost-id'])
  await page.setViewportSize({ width: 375, height: 812 })
  await open('invoice', '登记发票')
  await choice('客户', customer.customer_name)
  await field('invoiceNo').fill('FP-100')
  await field('net').fill('100')
  await choice('关联对账单', 'DZ-001', true)
  await field('allocation-statement-id').fill('109.01')
  await tap('保存草稿')
  await page.getByText(/不能超过可用金额/).waitFor()
  assert.equal(writes.length, 2)
  await field('allocation-statement-id').fill('109')
  await capture('invoice-375')
  await tap('保存草稿')
  const savedInvoice = await saved(3, 'save_tms_invoice_secure')
  assert.equal(savedInvoice.p_total_amount, '109.00')
  assert.deepEqual(savedInvoice.p_statement_links, [{ statementId: 'statement-id', linkedAmount: '109' }])
  await page.goto(site + '/#/pages/settlement/index?key=invoice&id=fp-id')
  await field('invoiceNo').fill('FP-101')
  await tap('保存草稿')
  const edited = await saved(4, 'save_tms_invoice_secure')
  assert.equal(edited.p_invoice_id, 'fp-id')
  assert.equal(edited.p_statement_links[0].linkedAmount, '9.00')
  await page.setViewportSize({ width: 440, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await open('expenses', '新增运单费用')
  await choice('运单', 'YD-001')
  await select('item-0', '路桥费')
  await field('amount-0').fill('10.11')
  await tap('添加明细')
  await select('item-1', '路桥费')
  await field('amount-1').fill('20.22')
  await button('补充支付信息、单价和地点').tap()
  await field('qty-1').fill('2')
  await field('price-1').fill('10.11')
  await button('收起补充信息').tap()
  await capture('cost-440')
  await tap('保存草稿')
  const batch = await saved(5, 'tms_save_waybill_cost_batch_secure')
  assert.deepEqual(batch.p_lines.map(line => line.amount), ['10.11', '20.22'])
  assert.deepEqual(batch.p_lines.map(line => [line.quantity, line.unit_price]), [[null, null], ['2', '10.11']])
  await open('expenses', '费用报销')
  await tap('费用转报销')
  await choice('运单费用', 'FY-001', true)
  await field('payee').fill('徐师傅')
  await field('bank').fill('测试银行')
  await field('account').fill('621234567890')
  await confirm('生成报销单')
  assert.deepEqual((await saved(6, 'create_tms_expense_reimbursement_with_driver_secure')).p_cost_ids, ['cost-id'])
  await open('expenses', '费用报销')
  await choice('报销单', 'BX-01')
  await select('fund', '测试付款账户')
  await field('amount').fill('12.35')
  await button('登记付款').tap()
  const overpaid = page.getByText(/不能超过待付余额/)
  await overpaid.waitFor()
  await field('amount').fill('10.00')
  await field('amount').blur()
  await overpaid.waitFor({ state: 'hidden' })
  await button('登记付款').tap()
  await page.getByText(/银行转账请填写交易流水号/).waitFor()
  await field('reference').fill('BANK-100')
  await capture('payment-440')
  assert.equal(await page.getByText('621234567890').count(), 0)
  stale = true
  await confirm('登记付款')
  await page.getByText(/数据已变更/).waitFor()
  assert.equal(writes.length, 6)
  stale = false
  await confirm('登记付款')
  assert.equal((await saved(7, 'execute_fms_expense_reimbursement_secure')).p_amount, '10.00')
  await open('expenses', '费用报销')
  await choice('报销单', 'BX-01')
  await select('fund', '测试付款账户')
  await field('reference').fill('BANK-101')
  revoked = true
  await confirm('登记付款')
  await page.getByText(/账号暂无此项权限/).waitFor()
  assert.equal(writes.length, 7)
  revoked = false
  pay.status = 'draft'
  await open('expenses', '费用报销')
  await choice('报销单', 'BX-01')
  await confirm('提交审批')
  const flow = await saved(8, 'start_workflow')
  assert.equal(flow.p_business_type, 'tms_expense_reimbursement')
  assert.equal(flow.p_business_id, pay.id)
  pay.status = 'partially_paid'
  await open('expenses', '新增运单费用')
  await choice('运单', 'YD-001')
  await select('item-0', '路桥费')
  await field('amount-0').fill('33.33')
  await tap('保存草稿')
  const single = await saved(9, 'tms_save_waybill_cost_classified_secure')
  assert.equal(single.p_payload.amount, '33.33')
  assert.equal(single.p_payload.waybill_id, 'wb-id')
  uncertain = true
  await open('expenses', '费用报销')
  await choice('报销单', 'BX-01')
  await select('fund', '测试付款账户')
  await field('reference').fill('BANK-102')
  await confirm('登记付款')
  await page.getByText(/结果未确认/).waitFor()
  assert.equal(writes.length, 10)
  assert.equal(await button('登记付款').getAttribute('aria-disabled'), 'true')
  assert.deepEqual(errors, [])
  console.log('PASS settlement H5: both statement sources, invoice allocation/edit, cost batch, reimbursement, payment, overpayment, stale balance, revoked permission and uncertain outcome.')
} catch (e) {
  console.error(page.url(), errors, writes.map(w => w.name), (await page.locator('body').innerText()).slice(-420))
  await capture('failure').catch(() => undefined)
  throw e
} finally {
  await browser.close()
}
