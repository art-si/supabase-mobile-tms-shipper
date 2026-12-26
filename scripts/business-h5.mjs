import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { resolve, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const site = 'http://localhost:5186'
const root = resolve(process.env.TMS_SMOKE_BUILD || 'dist/qa-business-h5')
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
page.setDefaultTimeout(60000)
const errors = []
page.on('pageerror', err => errors.push(err.message))
const requests = []
const writes = []
const menus = {
  platform: ['WorkflowWorkbench'],
  tms: ['TmsDriverQuery', 'TmsDeliveryManagement', ...['MonthlyOverview', 'Receivables', 'DriverProductivity', 'RouteProfit', 'OrderProfit', 'CustomerProfit', 'VehicleProfit', 'BusinessRisk'].map(name => 'TmsReport' + name)],
  fms: ['TravelApplication', 'LoanApplication', 'ExpenseReimbursement', 'Repayment', 'PayableApplication', 'PayablePayment', 'PurchasePayable', 'Receipt', 'FinancialReceivable', 'WaybillCost', 'CustomerSettlement', 'CarrierSettlement', 'InvoiceManagement', 'WaybillProfit'].map(name => 'Finance' + name)
}
let grants = [...menus.fms, ...menus.tms.slice(0, 2)].map(name => name + ':View').concat('FinanceLoanApplication:Add', 'FinanceTravelApplication:Add', 'FinanceExpenseReimbursement:Add', 'FinanceLoanApplication:Submit', 'FinancePayablePayment:Approve')
const tenant = 'ffffffff-ffff-4fff-8fff-aaaaaaaaaaaa'
const pdf = Buffer.from('%PDF-1.4\n%Test\n%%EOF')
const hash = createHash('sha256').update(pdf).digest('hex')
const attachments = []
const repaymentSubmissions = []
grants.push('FinanceRepayment:Submit')
const uploads = []
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,authorization,content-type,x-upsert', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const instance = { id: 'flow-id', business_title: '运输费用报销申请', initiator_name_snapshot: '李师傅', status: 'running', started_at: '2026-12-03T02:00:00Z' }
let pending = true
const longId = 'JK-20261226-' + '7654321'.repeat(6)
const loan = { id: 'loan-id', status: 'draft', loan_no: longId, applicant_name: '运输管理分公司长途车队借款申请人', loan_amount: 1234567890.99 }
const row = { id: 'doc-id', document_no: 'F-001', amount: 901, status: 'submitted', total_amount: 905 }
await page.route('**/*', async route => {
  const req = route.request()
  const url = new URL(req.url())
  if (url.origin === site) {
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (isAbsolute(relative(root, path)) || relative(root, path).startsWith('..')) return route.abort()
    return route.fulfill({ path })
  }
  if (!/^\/(auth|functions|rest|storage)\/v1\//.test(url.pathname)) return route.abort()
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  const reply = (json, status = 200) => route.fulfill({ json, headers, status })
  const list = item => reply({ records: [item], total: 1 })
  const name = url.pathname.split('/').pop()
  if (url.pathname.startsWith('/storage/v1/object/attachments/')) {
    uploads.push({ path: url.pathname, token: req.headers().authorization, bytes: req.postDataBuffer() })
    return reply({ Key: url.pathname })
  }
  const body = req.postDataJSON() || {}
  requests.push({ name, body })
  if (name === 'token') return reply({ access_token: 'employee-fixture', refresh_token: 'refresh-fixture', expires_in: 3600, user: { id: 'account-id', email: 'test@example.invalid' } })
  if (req.headers().authorization !== 'Bearer employee-fixture') return reply({}, 401)
  switch (name) {
    case 'logout': return route.fulfill({ status: 204, headers })
    case 'user': return reply({ id: 'account-id', email: 'test@example.invalid' })
    case 'tms-shipper': return reply({ code: 'SHIPPER_NOT_BOUND' }, 403)
    case 'get_menus_for_current_applications': return reply(Object.fromEntries(body.p_app_codes.map(code => [code, (menus[code] || []).map(name => ({ name, type: 'menu' }))])))
    case 'get_current_user_button_permissions': return reply(grants.map(name => ({ name, type: 'button' })))
    case 'sys_user': return reply(url.searchParams.get('auth_user_id') === 'eq.account-id' ? [{ id: 'staff-id', tenant_id: tenant, user_name: 'fixture' }] : [])
    case 'sys_attachment':
      if (req.method() === 'POST') { attachments.push(body); return reply({}, 201) }
      return reply(attachments.filter(row => url.searchParams.get('hash') === 'eq.' + row.hash && url.searchParams.get('tenant_id') === 'eq.' + row.tenant_id))
    case 'fms_list_expense_project_options_secure': case 'fms_list_reimbursement_loan_options_secure': return reply([])
    case 'fms_list_expense_applicants_secure': return list({ id: 'emp-id', employeeName: '李师傅', tenantId: tenant })
    case 'tms_expense_item': return reply([{ id: 'expense-id', item_name: '差旅费' }])
    case 'fms_list_loan_payee_options_secure': case 'fms_list_reimbursement_payee_options_secure':
      return reply([{ id: 'payee-id', payee_name: '李师傅', bank_name: '测试银行', bank_account: '0000001234' }])
    case 'save_fms_travel_loan_draft_secure': case 'save_fms_travel_application_draft_secure': case 'fms_save_travel_reimbursement_draft_secure':
      writes.push({ name, body })
      return reply({ id: 'saved-draft' })
    case 'wf_task':
      if (url.searchParams.get('assignee_user_id') !== 'eq.staff-id') return reply({}, 403)
      return reply(pending ? [{ id: 'task-id', status: 'pending', instance, node_name: '部门负责人' }] : [])
    case 'wf_instance': return reply([instance])
    case 'get_workflow_business_snapshot': return reply({ title: '报销单', fields: [{ label: '费用归属', value: '华南运输部' }], metrics: [{ label: '报销合计', value: '¥420.00' }] })
    case 'start_workflow': case 'act_workflow_task': case 'fms_act_payable_settlement_secure':
      writes.push({ name, body })
      if (name === 'act_workflow_task') pending = false
      return reply('result-id')
    case 'fms_travel_loan_item': return reply([{ purpose: '垫付车辆通行费', amount: 200 }])
    case 'fms_travel_repayment': return reply([{ id: 'repayment-id', repayment_no: 'HK-001', status: repaymentSubmissions.length ? 'pending_approval' : 'rejected', amount: 88, loan: { loan_no: 'JK-001' } }])
    case 'submit_fms_travel_repayment_secure': repaymentSubmissions.push(body); return reply({ id: body.p_id, status: 'pending_approval' })
    case 'fms_travel_repayment_item': return reply([{ expense_item_name: '过路费', amount: 88 }])
    case 'tms_list_current_driver_mainline_relations_secure': return list({ orderId: 'o', orderNo: 'YS-1002', waybillNo: 'YD-1002' })
    case 'tms_list_driver_mainline_qualifications_secure': return reply({ available: false, linkedEmployee: true, total: 0, records: [] })
    case 'tms_list_driver_mainline_safety_secure': return reply({ available: true, records: [{ id: 'risk', plateNo: '鄂A12345', processed: false, violationBehavior: '超速' }], total: 1 })
    case 'tms_get_driver_secure': return reply({ id: 'driver-id', driver_name: '张师傅' })
    case 'tms_list_mainline_costs_secure': return list({ id: 'cost-id', cost_no: 'COST-01', amount: 123.45 })
    case 'tms_list_driver_finance_records_secure': return list({ id: 'loan-id', no: 'LOAN-01', amount: 200 })
    case 'fms_travel_loan': return reply(url.searchParams.has('loan_no') ? [] : [loan])
    case 'fms_travel_application': return reply([{ ...row, application_no: 'CC-001', requested_amount: 500 }])
    case 'tms_management_report': return reply({ records: [{ label: '华东干线', revenue: 8765.43, reconciled_profit: -345.12, reconciled_cost: 9110.55 }], summary: { count: 1, revenue: 8765.43, reconciled_profit: -345.12, reconciled_cost: 9110.55 }, total: 1 })
    case 'tms_list_customer_statements_secure': return list({ ...row, statement_no: 'DZ-001', statement_amount: 600, customer_name: '华东货运' })
    case 'tms_get_customer_statement_secure': return reply({ ...row, items: [{ waybill_no_snapshot: 'YD-112', line_amount: 600 }] })
    case 'tms_list_drivers_secure': return list({ id: 'driver-id', driver_name: '张师傅', assigned_vehicles: [{ plate_no: '鄂A12345' }], enabled: true })
    case 'tms_list_orders_secure': return list({ id: 'order-id', order_no: 'YS-001', order_status: 'signed', signed_at: '2026-12-12T01:12:00Z', receipt_image_urls: [] })
    case 'fms_payable_settlement_list_secure': case 'fms_purchase_payable_list_secure': return reply({ data: [row], total: 1 })
    case 'fms_receivable_workspace_secure': return list({ ...row, receiptNo: 'SK-01', customerName: '长江运输' })
    case 'tms_list_carrier_statements_secure': return list({ ...row, statement_no: 'CYS-001' })
    case 'tms_list_invoices_secure': return list({ ...row, invoice_no: 'FP-001' })
    case 'tms_list_waybill_profits_secure': return list({ ...row, waybill_no: 'YD-001', gross_profit: null })
    case 'tms_list_waybill_costs_secure': return list({ ...row, cost_no: 'FY-001' })
    case 'fms_list_expense_reimbursements_secure': return list({ ...row, reimbursement_no: 'BX-001' })
    default: errors.push(name); return reply({}, 404)
  }
})
const text = name => page.getByText(name, { exact: true }).last()
const tap = async name => { await text(name).tap() }
const button = name => page.getByRole('button', { name, exact: true }).last()
const back = async () => { await button('返回上一页').tap(); await page.waitForURL(/home\/index/) }
async function shot(name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: 'dist/' + name + '.png' })
}
async function confirm(action) {
  await tap(action)
  const dialog = page.getByRole(action === '驳回' ? 'alertdialog' : 'dialog', { name: '确认' + action + '？' })
  await dialog.getByRole('button', { name: action, exact: true }).tap()
  await page.getByRole('dialog').first().waitFor({ state: 'hidden' })
}
try {
  await page.goto(site)
  await page.locator('input[autocomplete=username], input[name=username], input[placeholder="手机号或邮箱"]').first().fill('test@example.invalid')
  await page.locator('input[autocomplete=current-password], input[type=password]').first().fill('fixture-password')
  await button('登录').tap()
  await text('审批工作台').waitFor()
  await shot('staff-home')
  await tap('审批工作台')
  await tap('运输费用报销申请')
  await text('华南运输部').waitFor()
  await shot('staff-task')
  await page.locator('textarea').last().fill('请补交回单')
  await confirm('驳回')
  await text('暂无记录').waitFor()
  assert.equal(writes.length, 1)
  assert.equal(writes[0].body.p_action, 'reject')
  assert.equal(writes[0].body.p_comment, '请补交回单')
  assert.equal(writes[0].body.p_task_id, 'task-id')
  await tap('我发起的')
  await text('运输费用报销申请').waitFor()
  await back()
  await tap('签收与回单')
  await text('YS-001').waitFor()
  await back()
  await tap('司机综合查询')
  await page.getByText(/鄂A12345/).last().waitFor()
  await tap('张师傅')
  await text('YS-1002').waitFor()
  await tap('资质')
  await text('暂无此类记录的查看权限。').waitFor()
  await tap('违章')
  await page.getByText(/超速/).last().waitFor()
  await tap('查看司机对账')
  await text('COST-01').waitFor()
  await tap('借款')
  await text('LOAN-01').waitFor()
  await button('返回上一页').tap()
  await text('选择司机').waitFor()
  await button('返回上一页').tap()
  await page.waitForURL(/business\/index/)
  if (await button('关闭详情').isVisible()) await button('关闭详情').tap()
  await back()
  await tap('财务')
  await text('借款单').waitFor()
  await shot('staff-finance')
  await tap('还款单')
  await tap('HK-001')
  await text('JK-001').waitFor()
  await text('过路费').waitFor()
  await confirm('提交审批')
  await text('审批中').waitFor()
  assert.deepEqual(repaymentSubmissions, [{ p_id: 'repayment-id' }])
  await back()
  await page.setViewportSize({ width: 320, height: 700 })
  await tap('借款单')
  await text(longId).waitFor()
  await shot('staff-loan')
  await tap(longId)
  await confirm('提交审批')
  assert.equal(writes[1].body.p_business_type, 'fms_travel_loan')
  await back()
  await tap('付款单')
  await tap('F-001')
  await confirm('审核通过')
  assert.equal(writes[2].name, 'fms_act_payable_settlement_secure')
  await back()
  for (const [title, record] of [['付款申请单', 'F-001'], ['财务应付单', 'F-001'], ['收款单', 'F-001'], ['财务应收单', 'F-001'],
    ['承运商对账', 'CYS-001'], ['发票管理', 'FP-001'], ['运单费用', 'FY-001'], ['运单利润', 'YD-001']]) {
    await tap(title)
    await text(record).waitFor()
    await back()
  }
  await tap('客户对账')
  await tap('DZ-001')
  await text('YD-112').waitFor()
  await button('关闭详情').tap()
  await back()
  for (const title of ['借款单', '费用报销单', '出差申请单']) {
    await tap(title)
    await tap('新建' + title)
    await page.locator('#reason input, input#reason-input').last().fill('异地提货')
    await tap('选择费用项目')
    await tap('差旅费')
    const amount = page.locator('#amount input, input#amount-input').last()
    await amount.fill('206.123')
    await tap('保存草稿')
    await page.getByText(/最多保留两位小数/).last().waitFor()
    await amount.fill('206.10')
    if (title === '出差申请单') {
      for (const name of ['江岸区', '武昌区']) {
        await text('选择省、市、区县').first().tap()
        await page.getByRole('dialog').locator('input').first().fill(name)
        await text(name).tap()
      }
    } else {
      await page.locator('#due input, input#due-input').last().fill('2029-12-31')
      await tap('选择银行转账账户')
      await page.getByText(/尾号 1234/).last().tap()
      assert.ok(!(await page.locator('body').innerText()).includes('0000001234'))
    }
    if (title === '借款单') {
      const choose = async buffer => {
        const chooser = page.waitForEvent('filechooser')
        await button('选择文件').tap()
        await (await chooser).setFiles({ name: '华东车队通行费.pdf', mimeType: 'application/pdf', buffer })
      }
      await choose(Buffer.from('not a document'))
      await page.getByText(/文件内容与扩展名不符/).last().waitFor()
      assert.equal(uploads.length, 0)
      await choose(pdf)
      await text('华东车队通行费.pdf').waitFor()
      await button('移除华东车队通行费.pdf').tap()
      await button('移除').tap()
      await text('华东车队通行费.pdf').waitFor({ state: 'hidden' })
      await choose(pdf)
      await text('华东车队通行费.pdf').waitFor()
      assert.equal(uploads.length, 1)
      assert.equal(uploads[0].token, 'Bearer employee-fixture')
      assert.deepEqual(uploads[0].bytes, pdf)
      assert.ok(uploads[0].path.startsWith('/storage/v1/object/attachments/' + tenant + '/'))
      assert.equal(attachments.length, 1)
      assert.equal(attachments[0].hash, hash)
      assert.equal(attachments[0].tenant_id, tenant)
      await shot('staff-attachment')
    }
    await shot('staff-form-' + writes.length)
    await tap('保存草稿')
    await page.waitForURL(/business\/index/)
    assert.equal(writes.at(-1).body.p_payload.applicant_employee_id, 'emp-id')
    assert.equal(writes.at(-1).body.p_payload.tenant_id, tenant)
    if (title === '借款单') assert.deepEqual(writes.at(-1).body.p_payload.attachment_urls, [attachments[0].url])
    assert.ok(!JSON.stringify(writes.at(-1)).includes('0000001234'))
    await back()
  }
  assert.equal(writes.length, 6)
  await page.setViewportSize({ width: 440, height: 860 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await tap('经营')
  for (const title of ['月度经营总览看板', '应收账款跟踪表', '单车盈亏分析', '司机投产出分析', '订单毛利分析', '客户毛利分析', '经营风险汇总']) {
    await tap(title)
    await text('华东干线').waitFor()
    await back()
  }
  await tap('线路盈亏分析')
  await text('华东干线').waitFor()
  await shot('staff-report')
  assert.equal(requests.findLast(r => r.name === 'tms_management_report').body.p_report, 'route-profit')
  await back()
  grants = grants.filter(x => x !== 'FinanceLoanApplication:View')
  const before = requests.filter(r => r.name === 'fms_travel_loan').length
  await page.goto(site + '/#/pages/business/index?key=loan')
  await page.getByText(/账号暂无此项权限/).last().waitFor()
  assert.equal(requests.filter(r => r.name === 'fms_travel_loan').length, before)
  await page.goto(site + '/#/pages/home/index')
  await text('审批工作台').waitFor()
  await page.setViewportSize({ width: 320, height: 720 })
  await page.getByRole('link', { name: '我的', exact: true }).tap()
  const logout = page.getByRole('alertdialog', { name: '退出登录', exact: true })
  const trigger = page.getByRole('button', { name: '退出登录', exact: true }).first()
  await trigger.tap()
  const cancel = logout.getByRole('button', { name: '取消', exact: true })
  await cancel.waitFor()
  await page.waitForFunction(el => el === document.activeElement, await cancel.elementHandle())
  await shot('staff-logout')
  await cancel.tap()
  await logout.waitFor({ state: 'hidden' })
  assert.ok(!requests.some(r => r.name === 'logout'))
  await trigger.tap()
  await logout.getByRole('button', { name: '退出登录', exact: true }).tap()
  await button('登录').waitFor()
  assert.equal(requests.filter(r => r.name === 'logout').length, 1)
  assert.deepEqual(errors, [])
  console.log('PASS: staff menus, workflow decision, delivery, drivers, finance, statements, reports, revoked access and logout')
} catch (error) {
  console.log(page.url(), await page.locator('body').innerText(), errors, requests.slice(-3).map(r => r.name))
  await page.screenshot({ path: 'dist/staff-failure.png' })
  throw error
} finally {
  await browser.close()
}
