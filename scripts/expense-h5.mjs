import assert from 'node:assert/strict'
import { resolve, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const site = 'http://localhost:5186'
const root = resolve(process.env.TMS_SMOKE_BUILD || 'dist/qa-business-h5')
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const page = await browser.newPage({ viewport: { width: 320, height: 720 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
page.setDefaultTimeout(60000)
const errors = []
page.on('pageerror', err => errors.push(err.message))
const writes = []
const menus = ['FinanceTravelApplication', 'FinanceLoanApplication', 'FinanceExpenseReimbursement', 'FinanceRepayment']
let canPay = true
let canSimulate = false
let demoFund = true
const tenant = 'ffffffff-ffff-4fff-8fff-aaaaaaaaaaaa'
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const base = { tenant_id: tenant, applicant_employee_id: 'employee', applicant_name: '王师傅', reason: '外地装货', is_demo: false }
const loan = { ...base, id: 'loan', status: 'paid', loan_no: 'JK-001', available_amount: 350, remaining_balance: 350,
  items: [{ id: 'item', expense_item_id: 'fare', purpose: '进站', amount: 500 }], payees: [] }
const repayment = { ...base, id: 'payback', status: 'awaiting_collection', repayment_no: 'HK-001', amount: 300, received_amount: 50 }
const claim = { ...base, id: 'claim', status: 'rejected', source_type: 'travel', reimbursement_no: 'BX-001',
  reimbursement_date: '2026-10-22', planned_payment_date: '2026-10-31', total_amount: 500, basis_urls: [],
  travel_loan_id: 'loan', loan_offset_amount: 350,
  travel_lines: [{ id: 'a', expense_item_id: 'fare', occurred_on: '2026-10-15', gross_amount: 500, tax_rate: 0, tax_amount: 0 }],
  payees: [{ id: 'payee', payee_information_id: 'account', bank_account_snapshot: '123456', amount: 150 }] }
const fund = { id: 'fund', tenant_id: tenant, account_name: '交通银行', account_no_masked: '****8821', status: 'active' }
const paidClaim = { ...claim, id: 'partial', status: 'partially_paid', remaining_amount: 75,
  field_access: { payeeDetails: 'read', reimbursementAmounts: 'read', paymentExecution: 'edit' },
  payees: [{ id: 'payee', bank_account_snapshot: '123456', bank_name_snapshot: '普通银行', payee_name_snapshot: '王师傅', remaining_amount: 25 }] }
const payable = { ...loan, id: 'approved', status: 'approved', paid_amount: 10, approved_amount: 100,
  payees: [{ id: 'payee', payee_name: '王师傅', bank_name: '普通银行', bank_account: '123456', amount: 30 }],
  payments: [{ loan_payee_id: 'payee', amount: 10, is_demo: false }] }
const firstLoan = { ...payable, id: 'first', loan_no: 'JK-DEMO-001', paid_amount: null, payments: [], approved_amount: 30,
  payees: [{ ...payable.payees[0], bank_account: 'TEST-FMS-QA001', bank_name: '模拟银行（不可用于实际付款）' }] }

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
  const list = item => reply({ records: [item], total: 1 })
  const name = url.pathname.split('/').pop()
  const body = req.postDataJSON() || {}
  if (name === 'token') return reply({ access_token: 'employee-fixture', refresh_token: 'refresh-fixture', expires_in: 3600, user: { id: 'account-id', email: 'test@example.invalid' } })
  if (req.headers().authorization !== 'Bearer employee-fixture') return reply({}, 401)
  switch (name) {
    case 'user': return reply({ id: 'account-id', email: 'test@example.invalid' })
    case 'tms-shipper': return reply({ code: 'SHIPPER_NOT_BOUND' }, 403)
    case 'get_menus_for_current_applications': return reply({ fms: menus.map(name => ({ name, type: 'menu' })) })
    case 'get_current_user_button_permissions': return reply(menus.flatMap(menu => ['View','Add','Edit','PushReimbursement','PushRepayment','Collect',
      ...(canPay ? ['Pay'] : []), ...(canSimulate ? ['SimulatePayment'] : [])].map(action => ({ type: 'button', name: menu + ':' + action }))))
    case 'sys_user': return reply([{ id: 'staff-id', tenant_id: tenant, user_name: 'fixture' }])
    case 'fms_list_expense_project_options_secure': return reply([{ id: 'p', project_name: '鄂西物流' }])
    case 'mdm_organization': return reply([{ id: 'org', organization_name: '运营一部' }])
    case 'mdm_employee_assignment': return reply([{ id: 'job', business_title: '调度员' }])
    case 'fms_list_reimbursement_loan_options_secure':
    case 'fms_list_repayable_loans_secure': return reply([loan])
    case 'fms_list_expense_applicants_secure': {
      const records = [{ id: 'employee', employeeName: '王师傅', tenantId: tenant }]
      if (body.p_kind === 'travel_application') records.push({ id: 'partner', employeeName: '张师傅', tenantId: tenant })
      return reply({ records, total: records.length })
    }
    case 'tms_expense_item': return reply([{ id: 'fare', item_name: '差旅费' }])
    case 'fms_list_reimbursement_payee_options_secure': return reply([{ id: 'account', payee_name: '王师傅', bank_name: '测试银行', bank_account: '123456' }])
    case 'fms_list_fund_account_options_secure': return reply([fund, { ...fund, id: 'x', tenant_id: 'other', account_name: '界面验收其他租户' },
      { ...fund, id: 'y', account_name: demoFund ? '界面验收银行' : '普通银行' }])
    case 'fms_list_expense_reimbursements_secure': return list(claim)
    case 'tms_get_expense_reimbursement_secure': return reply(body.p_id === 'claim' ? claim : paidClaim)
    case 'fms_travel_loan': {
      const search = url.searchParams
      if (search.has('id')) return reply([search.get('id') === 'eq.first' ? firstLoan : payable])
      const { payments, payees, ...summary } = firstLoan
      return reply([summary])
    }
    case 'fms_travel_loan_item': return reply(firstLoan.items)
    case 'prepare_fms_travel_loan_push_secure': return reply(loan)
    case 'fms_travel_repayment': return reply([repayment])
    case 'fms_save_travel_reimbursement_draft_secure': case 'save_fms_travel_repayment_draft_entry_secure':
    case 'record_fms_travel_repayment_collection_secure': case 'record_fms_travel_loan_payment_secure':
    case 'record_fms_travel_reimbursement_payment_secure':
      writes.push({ name, body })
      return reply({ id: 'result' })
    default: errors.push(name); return reply({}, 404)
  }
})
const text = value => page.getByText(value, { exact: true }).last()
const button = name => page.getByRole('button', { name, exact: true }).last()
const field = id => page.locator('#' + id + ' input, input#' + id + '-input').last()
async function open(key) {
  await page.goto(site + '/#/pages/business/expense?key=' + key)
  await field('amount').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
}
async function save() {
  await button('保存草稿').tap()
  await page.waitForURL(/business\/index/)
  return writes.at(-1).body
}
async function pay(key, amount, collection = false, revoked = false) {
  await open(key + '&action=pay')
  assert.equal(await field('amount').inputValue(), amount)
  if (!collection) {
    await text('选择付款账户').tap()
    await page.getByText(/交通银行/).last().waitFor()
    assert.doesNotMatch(await page.locator('body').innerText(), /其他租户|界面验收银行|123456/)
    await page.getByText(/交通银行/).last().tap()
    await field('reference').fill('BANK-20261226')
    await field('amount').fill('500')
    await button('登记付款').tap()
    await page.getByText(/未超过剩余金额/).last().waitFor()
    await field('amount').fill(amount)
  }
  await button(collection ? '确认收款' : '登记付款').tap()
  await button('确认登记').waitFor()
  const before = writes.length
  if (revoked) canPay = false
  else await page.screenshot({ path: 'dist/expense-' + before + '.png' })
  await button('确认登记').tap()
  if (revoked) {
    await page.getByText(/账号暂无此项权限/).last().waitFor()
    assert.equal(writes.length, before)
    return
  }
  await page.waitForURL(/business\/index/)
  assert.equal(writes.length, before + 1)
  assert.match(writes.at(-1).body.p_idempotency_key, /^[a-f0-9-]{36}$/)
  assert.equal(writes.at(-1).body.p_amount, amount)
}
async function firstPayment(change) {
  canPay = false
  canSimulate = true
  demoFund = true
  const before = writes.length
  await page.goto(site + '/#/pages/business/index?key=loan')
  await text('JK-DEMO-001').tap()
  await button('模拟付款').tap()
  await field('reference').waitFor()
  assert.match(page.url(), /demo=1/)
  assert.match(await field('reference').inputValue(), /^DEMO-/)
  await text('选择付款账户').tap()
  await page.getByText(/界面验收银行/).last().waitFor()
  assert.doesNotMatch(await page.locator('body').innerText(), /交通银行|其他租户|TEST-FMS-QA001|登记付款/)
  await page.getByText(/界面验收银行/).last().tap()
  await button('模拟付款').tap()
  await button('确认登记').waitFor()
  if (change === 'permission') { canSimulate = false; canPay = true }
  if (change === 'fund') demoFund = false
  if (!change) await page.screenshot({ path: 'dist/expense-first-simulation.png' })
  await button('确认登记').tap()
  if (change) {
    await page.getByText(change === 'permission' ? /账号暂无此项权限/ : /单据、账户或余额已变化/).last().waitFor()
    assert.equal(writes.length, before)
    return
  }
  await page.waitForURL(/business\/index/)
  assert.equal(writes.length, before + 1)
  const { name, body } = writes.at(-1)
  assert.equal(name, 'record_fms_travel_loan_payment_secure')
  assert.equal(body.p_demo, true)
  assert.equal(body.p_loan_id, 'first')
  assert.equal(body.p_fund_account_id, 'y')
  assert.equal(body.p_amount, '30.00')
  assert.match(body.p_bank_reference, /^DEMO-/)
}
try {
  await page.goto(site)
  await page.locator('input[autocomplete=username], input[name=username], input[placeholder="手机号或邮箱"]').first().fill('test@example.invalid')
  await page.locator('input[autocomplete=current-password], input[type=password]').first().fill('fixture-password')
  await button('登录').tap()
  await page.waitForURL(/home\/index/)
  await open('reimbursement&id=claim')
  await button('费用归属').tap()
  await text('同申请人所在部门').tap()
  await text('运营一部').tap()
  await text('使用默认职位').tap()
  await text('调度员').tap()
  await button('收起费用归属').tap()
  await field('tax-rate').fill('13')
  await field('offset').fill('351')
  await button('保存草稿').tap()
  await page.getByText(/冲借款金额须大于零/).last().waitFor()
  assert.equal(writes.length, 0)
  await field('offset').fill('350')
  await field('amount').fill('350')
  const offsetNotice = text('借款全额冲抵，无需另行付款。')
  await offsetNotice.waitFor()
  assert.equal(await button('分给多个收款账户').isVisible(), false)
  await field('amount').fill('500')
  await offsetNotice.waitFor({ state: 'hidden' })
  await button('分给多个收款账户').waitFor()
  await button('添加明细').tap()
  await text('选择费用项目').tap()
  await text('差旅费').tap()
  await field('amount').fill('20')
  await page.locator('#active-line').tap()
  await page.getByRole('dialog').last().getByText(/^1 · 差旅费/).tap()
  assert.equal(await field('amount').inputValue(), '500')
  await page.locator('#active-line').tap()
  await page.getByRole('dialog').last().getByText(/^2 · 差旅费/).tap()
  assert.equal(await field('amount').inputValue(), '20')
  await button('项目、报销人和备注').tap()
  await text('选择项目').tap()
  await text('鄂西物流').tap()
  const edited = await save()
  assert.equal(edited.p_payload.id, 'claim')
  assert.equal(edited.p_payload.expense_department_id, 'org')
  assert.equal(edited.p_payload.assignment_id, 'job')
  assert.equal(edited.p_lines[0].id, 'a')
  assert.equal(edited.p_lines[0].tax_amount, '57.52')
  assert.equal(edited.p_lines[1].project_id, 'p')
  assert.equal(edited.p_payees[0].amount, '170.00')
  await open('repayment&loan=loan')
  assert.equal(await field('amount').inputValue(), '350.00')
  const pushed = await save()
  assert.equal(pushed.p_payload.loan_id, 'loan')
  assert.equal(pushed.p_items[0].loan_item_id, 'item')
  await open('travel')
  await button('项目、同行人和备注').tap()
  await button('换乘交通工具').tap()
  const transfers = page.getByRole('dialog', { name: '换乘交通工具' })
  assert.equal(await transfers.getByText('高铁').count(), 0)
  await transfers.getByText('飞机').tap()
  await transfers.getByText('汽车').tap()
  await transfers.getByText('完成（2）').tap()
  await button('换乘交通工具').locator('.mobile-picker-trigger__value').filter({ hasText: '飞机、汽车' }).waitFor()
  await button('出差人').tap()
  const people = page.getByRole('dialog', { name: '出差人' })
  await people.getByText('张师傅').tap()
  await people.getByText('完成（1）').tap()
  await button('收起补充信息').tap()
  await button('项目、同行人和备注').tap()
  await button('出差人').locator('.mobile-picker-trigger__value').filter({ hasText: '张师傅' }).waitFor()
  await page.screenshot({ path: 'dist/expense-travel-320.png', fullPage: true })
  await button('返回上一页').tap()
  await button('放弃').tap()
  await field('amount').waitFor({ state: 'hidden' })
  assert.equal(writes.length, 2)
  await page.setViewportSize({ width: 375, height: 812 })
  await pay('loan&id=approved', '20.00')
  assert.equal(writes.at(-1).body.p_loan_payee_id, 'payee')
  assert.equal(writes.at(-1).body.p_demo, false)
  await page.emulateMedia({ colorScheme: 'dark' })
  await pay('reimbursement&id=partial', '25.00')
  assert.equal(writes.at(-1).body.p_payee_id, 'payee')
  await pay('repayment&id=payback', '250.00', true)
  assert.equal(writes.at(-1).body.p_repayment_id, 'payback')
  await pay('loan&id=approved', '20.00', false, true)
  await firstPayment()
  await firstPayment('permission')
  await firstPayment('fund')
  assert.deepEqual(errors, [])
  console.log('PASS expense H5: edit, switch lines, travel participants and transfers, tax, project, offset, loan push, repayment, partial payments, first simulated payment, tenant isolation, fund changes and permission withdrawal')
} catch (error) {
  console.error(errors, page.url(), await page.locator('body').innerText())
  throw error
} finally {
  await browser.close()
}
