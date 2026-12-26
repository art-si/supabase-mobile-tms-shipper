import assert from 'node:assert/strict'
import { resolve, relative, isAbsolute } from 'node:path'
import { chromium } from 'playwright'

const root = resolve(process.env.TMS_SMOKE_BUILD || 'dist/qa-business-h5')
const origin = 'http://localhost:5188'
const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'apikey,authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' }
const browser = await chromium.launch({ channel: process.env.TMS_SMOKE_BROWSER || 'chrome' })
const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
page.setDefaultTimeout(45000)
const menu = ['FinanceAccountSet', 'FinanceFundAccount', 'FinancePayeeInformation', 'FinanceLoanApplication']
const grants = menu.flatMap(key => key === 'FinanceFundAccount' ? key + ':Add' : [key + ':Add', key + ':View'])
let revoked = ''
const errors = []
const writes = []
const sets = []
const payees = []
const tenant = 'current'
let tenantCode = 'qa-fixture-long-tenant-name-for-screen-test'
page.on('pageerror', error => errors.push(error.message))
await page.route('**/*', route => {
  const req = route.request()
  const url = new URL(req.url())
  if (url.origin === origin) {
    const path = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)))
    if (isAbsolute(relative(root, path)) || relative(root, path).startsWith('..')) return route.abort()
    return route.fulfill({ path })
  }
  if (!/^\/(auth|functions|rest)\/v1\//.test(url.pathname)) return route.abort()
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
  const reply = (json, status = 200) => route.fulfill({ json, headers, status })
  const name = url.pathname.split('/').pop()
  const body = req.postDataJSON() || {}
  if (name === 'token') return reply({ access_token: 'employee-fixture', refresh_token: 'refresh-fixture', expires_in: 3600, user: { id: 'account-id', email: 'test@example.invalid' } })
  if (req.headers().authorization !== 'Bearer employee-fixture') return reply({}, 401)
  switch (name) {
    case 'user': return reply({ id: 'account-id', email: 'test@example.invalid' })
    case 'tms-shipper': return reply({ code: 'SHIPPER_NOT_BOUND' }, 403)
    case 'get_menus_for_current_applications': return reply({ fms: menu.map(name => ({ name, type: 'menu' })) })
    case 'get_current_user_button_permissions': return reply(grants.filter(name => name !== revoked).map(name => ({ name, type: 'button' })))
    case 'sys_user': return reply([{ auth_user_id: 'account-id', tenant_id: tenant, hr_employee_id: 'staff',
      tenant: { id: tenant, tenant_name: '模拟测试租户', tenant_code: tenantCode, status: '1' } }])
    case 'fms_list_account_set_options_secure': return reply({ records: sets })
    case 'fms_list_expense_applicants_secure': return reply({ records: [
      { id: 'staff', tenantId: tenant, employeeName: '模拟员工', employeeNo: 'E1' },
      { id: 'forbidden', tenantId: 'other', employeeName: '无权查看', employeeNo: 'E0' }
    ] })
    case 'fms_currency': return reply([{ id: 'C', tenant_id: tenant, account_set_id: 'S', currency_code: 'CNY' }])
    case 'save_fms_account_set_secure':
      writes.push(name)
      sets.push({ id: 'S', tenant_id: tenant, account_set_code: body.p_payload.accountSetCode,
        account_set_name: body.p_payload.accountSetName, status: 'active' })
      return reply(sets[0])
    case 'save_fms_fund_account_secure':
      writes.push(name)
      return reply({ id: 'F', account_set_id: 'S', account_code: body.p_payload.accountCode, status: 'active', currency_id: 'C' })
    case 'fms_payee_information':
      if (req.method() === 'GET') return reply(payees)
      writes.push(name)
      payees.push({ id: 'P', ...body })
      return route.fulfill({ status: 201, headers, body: '' })
    default: errors.push(name); return reply({}, 404)
  }
})

const text = name => page.getByText(name, { exact: true }).last()
const button = name => page.getByRole('button', { name, exact: true }).last()
const field = name => page.locator('#' + name + ' input, input#' + name + '-input').last()
const dialog = page.getByRole('dialog').last()
async function choose(label) {
  await page.locator('#target').last().tap()
  assert.equal(await text('无权查看').count(), 0)
  await dialog.getByRole('button', { name: label }).tap()
}
async function capture(name) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (process.env.TMS_SETUP_CAPTURE) await page.screenshot({ path: resolve(process.env.TMS_SETUP_CAPTURE, name + '.png'), fullPage: true })
}
try {
  await page.goto(origin)
  await page.locator('input').first().fill('test@example.invalid')
  await page.locator('input[autocomplete=current-password], input[type=password]').first().fill('fixture-password')
  await button('登录').tap()
  await text('财务基础资料').waitFor()
  for (const [name, width] of [['账套', 375], ['资金账户', 320], ['收款信息', 440]]) {
    await page.setViewportSize({ width, height: 800 })
    await text(name).tap()
    const add = button('新增' + name)
    await add.waitFor()
    await capture(name)
    if (name === '资金账户') await choose(/模拟账套/)
    if (name === '收款信息') await choose(/模拟员工/)
    if (name !== '收款信息') {
      await field('code').fill('TEST')
      await field('name').fill(name === '账套' ? '模拟账套' : '界面验收模拟账户')
    }
    if (name === '账套') await field('entity').fill('模拟企业')
    else {
      await field('bank').fill('模拟银行（不可用于实际付款）')
      await field('account').fill(name === '资金账户' ? 'QA12345678' : 'TEST-FMS-12345678')
    }
    const before = writes.length
    await add.tap()
    await dialog.waitFor()
    await page.waitForTimeout(400)
    assert.equal(writes.length, before)
    assert.ok(!(await dialog.innerText()).includes('12345678'))
    await capture(name + '-confirm')
    await button('取消').tap()
    await dialog.waitFor({ state: 'hidden' })
    await add.tap()
    await page.waitForTimeout(400)
    if (name === '资金账户') {
      revoked = 'FinanceFundAccount:Add'
      await button('确认新增').tap()
      await text('账号暂无此项权限，请联系管理员。').waitFor()
      assert.equal(writes.length, before)
      revoked = ''
      await add.tap()
      await page.waitForTimeout(400)
    }
    await button('确认新增').tap()
    await page.waitForURL(/home\/index/)
    await text('财务基础资料').waitFor()
    assert.equal(writes.length, before + 1)
  }
  tenantCode = 'ordinary-tenant'
  await page.reload()
  await text('借款单').waitFor()
  assert.equal(await text('财务基础资料').count(), 0)
  await page.goto(origin + '/#/pages/finance/setup?key=accountSet')
  await text('账号暂无此项权限，请联系管理员。').waitFor()
  assert.equal(await text('账套编码').count(), 0)
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, ['save_fms_account_set_secure', 'save_fms_fund_account_secure', 'fms_payee_information'])
  console.log('PASS setup H5 fixture (375/320/440), cancelled confirmations, permission revocation, 3 verified inserts, zero payments')
} catch (error) {
  console.error({ errors, writes, screen: (await page.locator('body').innerText()).slice(-450) })
  throw error
} finally { await browser.close() }
