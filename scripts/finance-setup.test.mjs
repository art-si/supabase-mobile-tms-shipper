import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import test from 'node:test'

const source = file => stripTypeScriptTypes(readFileSync(new URL('../src/' + file + '.ts', import.meta.url), 'utf8'))
const url = code => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
const workspace = await import(url(source('utils/workspace').replaceAll('import.meta.env', '{}')))
const { setupScope, response } = await import(url(source('api/finance-setup-scope')
  .replace("import { request } from './supabase'", 'export const response = {}; const request = (...args) => response.request(...args)')))
const module = await import(url(source('api/finance-setup')
  .replace('@mobile-core/iso-calendar-date', new URL('../src/_mobile-core/iso-calendar-date.ts', import.meta.url).href)
  .replace("import { object, read, rows } from './business'", 'const object = x => x || {}, rows = x => x, read = (...args) => BASE.read(...args)')
  .replace("import { rpc } from './staff'", 'const rpc = (...args) => BASE.rpc(...args)')
  .replace("import { ApiError, request } from './supabase'", `
    export const BASE = {}
    const request = (...args) => BASE.request(...args)
    class ApiError extends Error { constructor(status, code, message) { super(message || code || String(status)) } }
  `)))
const { BASE, loadSetup, validateSetup, prepareSetup, saveSetup } = module
const form = { code: 'qa_test', name: '界面验收模拟账户', entity: '模拟物流', date: '2026-01-01',
  target: 'set', account: 'QA123456', bank: '模拟银行（不可用于实际付款）' }
const setup = kind => ({ kind, tenant: 't1', label: '模拟租户', options: [{ id: 'set', name: '模拟账套' }], codes: [] })
const prepare = (ctx, draft = form, fresh = ctx) => prepareSetup('fixture', ctx, fresh, draft)
const scoped = { tenant: 't1', code: 'qa-fixture', label: '测试租户', owner: 'u1', employee: '' }

test('directory gates QA actions by current staff identity and real menu/button grants, without hiding regular finance', async () => {
  const api = await import(url(`
    export const state = {}
    const defineStore = (_, factory) => factory, ref = value => ({ value }), computed = get => ({ get value() { return get() } })
    const useBusinessAuth = () => ({
      session: ref({ user: { id: 'u1' } }), hydrate() {}, isLoggedIn: ref(true),
      withFreshAccess: fn => fn('fixture')
    })
    const fetchStaffMenus = async () => state.menus, fetchStaffButtons = async () => state.buttons
    const setupScope = async (_, owner) => {
      if (state.down) throw Error('unavailable')
      return state.qa && owner === 'u1' ? { owner } : null
    }
    const SUPABASE_URL = '', loginWithPassword = null, exchangeWechatPhoneCode = null, refreshToken = null, revokeSession = null
    const workspace = key => state.workspace.workspace(key), isSetupKey = key => state.workspace.isSetupKey(key)
    const setupKeys = ['accountSet', 'fundAccount', 'payee', 'qaOpening', 'qaCustomer'], BUSINESS_GROUPS = []
  ` + source('stores/auth').replace(/^import .*$/gm, '')))
  const s = api.state
  s.workspace = workspace
  s.menus = ['FinanceAccountSet', 'FinanceFundAccount', 'FinancePayeeInformation', 'FinanceLoanApplication',
    'FinanceAccountingSubject', 'FinanceOpeningBalance', 'TmsCustomer', 'FinanceFinancialReceivable']
  s.buttons = ['FinanceAccountSet:Add', 'FinanceAccountSet:View', 'FinanceFundAccount:Add',
    'FinancePayeeInformation:View', 'FinancePayeeInformation:Add', 'FinanceLoanApplication:View',
    'TmsCustomer:View', 'TmsCustomer:Add', 'FinanceFinancialReceivable:View', 'FinanceAccountingSubject:Add',
    'FinanceOpeningBalance:Add', 'FinanceOpeningBalance:Confirm']
  const auth = api.useAuthStore()
  auth.staff.value = true
  await auth.loadStaffAccess(true)
  assert.equal(auth.permits('loan'), true)
  for (const key of workspace.setupKeys) assert.equal(auth.permits(key), false)
  s.qa = true
  await auth.loadStaffAccess(true)
  for (const key of workspace.setupKeys) assert.equal(auth.permits(key), true)
  for (const [key, grant] of [['qaCustomer','TmsCustomer:Add'], ['qaCustomer','FinanceFinancialReceivable:View'],
    ['qaOpening','FinanceAccountingSubject:Add'], ['qaOpening','FinanceOpeningBalance:Add'], ['qaOpening','FinanceOpeningBalance:Confirm']]) {
    s.buttons = s.buttons.filter(b => b !== grant)
    await auth.loadStaffAccess(true)
    assert.equal(auth.permits(key), false)
    s.buttons.push(grant)
  }
  auth.demo.value = true
  assert.equal(auth.permits('fundAccount'), false)
  auth.demo.value = false
  auth.session.value.user.id = 'switched'
  assert.equal(auth.permits('accountSet'), false)
  auth.session.value.user.id = 'u1'
  s.menus = s.menus.filter(m => m !== 'FinanceFundAccount' && m !== 'TmsCustomer')
  s.buttons = s.buttons.filter(b => b !== 'FinancePayeeInformation:Add' && b !== 'FinanceAccountSet:View')
  await auth.loadStaffAccess(true)
  for (const key of workspace.setupKeys) assert.equal(auth.permits(key), false)
  s.down = true
  s.menus.push('FinanceFundAccount')
  await auth.loadStaffAccess(true)
  assert.equal(auth.permits('fundAccount'), false)
  assert.equal(auth.permits('loan'), true)
})

test('QA access requires the authenticated owner, one enabled membership and an exact tenant join', async () => {
  const tenant = { id: 't1', tenant_name: 'qa-name', tenant_code: 'qa-fixture', status: '1' }
  const user = { auth_user_id: 'u1', tenant_id: 't1', tenant, hr_employee_id: 'employee' }
  let users = [user]
  response.request = async (path, body, token, method) => {
    assert.equal(method, 'GET')
    assert.equal(token, 'fixture')
    if (path === '/auth/v1/user') return { id: 'u1' }
    assert.match(path, /auth_user_id=eq.u1&status=eq.1&deleted_at=is.null&limit=2/)
    return users
  }
  assert.deepEqual(await setupScope('fixture', 'u1'), { ...scoped, label: 'qa-name · qa-fixture', employee: 'employee' })
  assert.equal(await setupScope('fixture', 'other'), null)
  for (const denied of [[], [user, user], [{ ...user, auth_user_id: 'other' }], [{ ...user, tenant_id: 'other' }],
    [{ ...user, tenant: null }], [{ ...user, tenant: { ...tenant, status: '0' } }]]) {
    users = denied
    assert.equal(await setupScope('fixture', 'u1'), null)
  }
  for (const code of ['customer', 'normal-qa-test', 'qa', 'qa-', ' qa-fixture', 'QA-fixture', undefined]) {
    users = [{ ...user, tenant: { ...tenant, tenant_code: code } }]
    assert.equal(await setupScope('fixture'), null)
  }
  await assert.rejects(loadSetup('fixture', { ...scoped, code: 'live' }, 'accountSet', ''), /403/)
})

test('foundation actions use their own mobile route and the actual FMS menu definitions', () => {
  const actions = []
  globalThis.uni = { navigateTo: item => actions.push(item.url) }
  for (const key of workspace.setupKeys) {
    assert.equal(workspace.isBusinessKey(key), false)
    assert.equal(workspace.isSetupKey(key), true)
    workspace.openBusiness(key)
    assert.equal(actions.at(-1), '/pages/finance/setup?key=' + key)
  }
  assert.equal(workspace.workspace('fundAccount').permission, undefined)
  assert.equal(workspace.workspace('accountSet').permission, 'FinanceAccountSet:View')
  assert.equal(workspace.workspace('payee').permission, 'FinancePayeeInformation:View')
  delete globalThis.uni
})

function customerFixture(automatic) {
  const saved = []
  const rule = { tenant_id: 't1', rule_key: 'master.customer', enabled: true, auto_enabled: automatic, rule_version: 3 }
  const directory = []
  const writes = []
  BASE.read = async (_, table, query) => {
    assert.equal(table, 'sys_document_number_rule')
    assert.equal(query.tenant_id, 'eq.t1')
    assert.equal(query.rule_key, 'eq.master.customer')
    assert.equal(query.enabled, 'eq.true')
    return [rule]
  }
  BASE.rpc = async (_, fn, args) => {
    if (fn === 'fms_ar_options_secure') {
      assert.deepEqual(args, { p_tenant_id: 't1', p_keyword: '', p_type: 'customer' })
      return saved
    }
    if (fn === 'tms_list_customers_secure') {
      assert.equal(args.p_customer_id, 'synthetic-customer')
      assert.equal(args.p_enabled, true)
      return { records: directory }
    }
    assert.equal(fn, 'tms_create_customer_secure')
    const p = args.p_payload
    writes.push(p)
    const code = automatic ? 'KH202612-0001' : p.customer_code
    directory.push({ id: 'synthetic-customer', ...p, customer_code: code })
    saved.push({ id: 'synthetic-customer', tenant_id: p.tenant_id, code, name: p.customer_name })
    return saved[0].id
  }
  return { saved, rule, directory, writes }
}

test('manual customer codes are required, synthetic and matched to both TMS and AR', async () => {
  const { saved, writes } = customerFixture(false)
  await assert.rejects(loadSetup('fixture', { ...scoped, code: 'live' }, 'qaCustomer', ''), /403/)
  const ctx = await loadSetup('fixture', scoped, 'qaCustomer', '')
  assert.equal(saved.length, 0)
  await assert.rejects(prepare(ctx, { ...form, name: '客户' }), /界面验收/)
  await assert.rejects(prepare(ctx, { ...form, code: 'LIVE' }), /QA_/)
  assert.equal(await saveSetup('fixture', await prepare(ctx)), 'QA_TEST')
  assert.deepEqual(writes, [{ tenant_id: 't1', customer_code: 'QA_TEST', customer_name: form.name, enabled: true }])
  assert.equal(saved.length, 1)
  await assert.rejects(loadSetup('fixture', scoped, 'qaCustomer', ''), /已有客户/)
})

test('automatic customer code is omitted even for a stale form, and returned after independent readback', async () => {
  const { writes } = customerFixture(true)
  const ctx = await loadSetup('fixture', scoped, 'qaCustomer', '')
  assert.equal(ctx.customerRule.automatic, true)
  assert.equal(validateSetup(ctx, { ...form, code: '' }), '')
  const action = await prepare(ctx, { ...form, code: 'QA_STALE' })
  assert.equal(await saveSetup('fixture', action), 'KH202612-0001')
  assert.deepEqual(writes, [{ tenant_id: 't1', customer_name: form.name, enabled: true }])
})

test('a missing, mismatched, disabled or changed customer rule prevents insert', async () => {
  const { rule, writes } = customerFixture(true)
  const load = () => loadSetup('fixture', scoped, 'qaCustomer', '')
  const ctx = await load()
  rule.auto_enabled = false
  await assert.rejects(prepare(ctx, form, await load()), /编号规则已变化/)
  rule.auto_enabled = true
  rule.rule_version++
  await assert.rejects(prepare(ctx, form, await load()), /编号规则已变化/)
  for (const rules of [[], [rule, rule], [{ ...rule, tenant_id: 'other' }], [{ ...rule, enabled: false }]]) {
    BASE.read = async () => rules
    await assert.rejects(load(), /编号规则/)
  }
  assert.deepEqual(writes, [])
})

test('uncertain customer readback never retries or accepts a different identity, code, or ambiguous result', async () => {
  for (const [automatic, tamper] of [
    [true, (t, a) => { a[0].id = 'other' }],
    [true, (t, a) => { t[0].tenant_id = 'other' }],
    [true, (t, a) => { a[0].name = 'other' }],
    [true, (t, a) => { t[0].customer_code = 'KH-OTHER' }],
    [true, (t, a) => { t[0].customer_code = a[0].code = '' }],
    [true, (t, a) => { t[0].customer_code = a[0].code = '***' }],
    [true, (t, a) => { a.push(a[0]) }],
    [false, (t, a) => { t[0].customer_code = a[0].code = 'QA_OTHER' }]
  ]) {
    const { saved, directory, writes } = customerFixture(automatic)
    const action = await prepare(await loadSetup('fixture', scoped, 'qaCustomer', ''))
    const rpc = BASE.rpc
    BASE.rpc = async (...args) => {
      const result = await rpc(...args)
      if (args[1] === 'tms_create_customer_secure') tamper(directory, saved)
      return result
    }
    await assert.rejects(saveSetup('fixture', action), /UNCONFIRMED_SETUP/)
    assert.equal(writes.length, 1)
  }
})

test('zero opening only uses three explicit actions for a new QA account, with no overwrite or ledger calls', async () => {
  const book = { id: 'a', tenant_id: 't1', account_set_name: '验收', status: 'active', is_default: true,
    base_currency_code: 'CNY', fiscal_year_start_month: 1, enabled_on: '2026-01-01' }
  const subjects = [], entries = [], writes = []
  let control = null
  BASE.read = async (_, table, params) => {
    assert.equal(table, 'fms_subject')
    assert.equal(params.tenant_id, 'eq.t1')
    assert.equal(params.account_set_id, 'eq.a')
    return subjects
  }
  BASE.rpc = async (_, fn, args) => {
    if (fn === 'fms_list_account_set_options_secure') return { records: [book], total: 1 }
    if (fn === 'fms_get_account_set_secure') return book
    if (fn === 'fms_opening_balance_summary_secure') return { account_set_id: 'a', fiscal_year: 2026, is_balanced: true,
      status: control?.status || 'draft', control, entry_count: entries.length }
    if (fn === 'fms_list_opening_balances_secure') return { records: entries }
    writes.push(fn)
    const p = args.p_payload
    if (fn === 'save_fms_subject') {
      assert.equal(p.id, undefined)
      assert.equal(p.tenantId, 't1')
      subjects.push({ id: 's', tenant_id: p.tenantId, account_set_id: p.accountSetId, subject_code: p.subjectCode,
        subject_name: p.subjectName, balance_direction: p.balanceDirection, category: p.category, is_enabled: true, parent_id: null })
      return subjects[0]
    }
    if (fn === 'save_fms_opening_balance_secure') {
      assert.deepEqual(p, { accountSetId: 'a', fiscalYear: 2026, subjectId: 's', openingDebit: 0, openingCredit: 0, auxiliaryValues: {} })
      entries.push({ id: 'b', account_set_id: 'a', fiscal_year: 2026, subject_id: 's', opening_debit: 0, opening_credit: 0,
        year_to_date_credit: 0, year_to_date_debit: 0, opening_quantity: 0, original_currency_amount: 0, is_record_owner: true,
        currency_id: null, auxiliary_values: {} })
      return entries[0]
    }
    assert.equal(fn, 'set_fms_opening_balance_status_secure')
    assert.deepEqual(args, { p_account_set_id: 'a', p_fiscal_year: 2026, p_status: 'confirmed' })
    return control = { id: 'done', account_set_id: 'a', fiscal_year: 2026, status: 'confirmed' }
  }
  const load = id => loadSetup('fixture', scoped, 'qaOpening', '', id)
  await assert.rejects(loadSetup('fixture', { ...scoped, code: 'qa-' }, 'qaOpening', ''), /403/)
  const first = await load()
  assert.equal(first.opening.step, 'subject')
  assert.deepEqual(writes, [])
  await saveSetup('fixture', await prepare(first))
  const second = await load()
  assert.equal(second.opening.step, 'balance')
  await assert.rejects(prepare(first, form, second), /变化/)
  subjects.push({ id: 'other' })
  await assert.rejects(load(), /已有其他/)
  subjects.pop()
  const id = await saveSetup('fixture', await prepare(second))
  assert.equal(id, 'b')
  await assert.rejects(load(), /已有期初/)
  await assert.rejects(load('unknown'), /不能确认/)
  for (const bad of [{ is_record_owner: false }, { opening_debit: 1 }, { opening_credit: '***' },
    { currency_id: 'foreign' }, { auxiliary_values: { id: 1 } }, { year_to_date_debit: null }]) {
    const saved = entries[0]
    entries[0] = { ...saved, ...bad }
    await assert.rejects(load(id), /不能确认/)
    entries[0] = saved
  }
  assert.equal(writes.length, 2)
  const third = await load(id)
  assert.equal(third.opening.step, 'confirm')
  await saveSetup('fixture', await prepare(third))
  assert.deepEqual(writes, ['save_fms_subject', 'save_fms_opening_balance_secure', 'set_fms_opening_balance_status_secure'])
  await assert.rejects(load(id), /已有期初/)
})

test('scoped options reject unrelated tenants, suspended sets and unauthorized applicants', async () => {
  BASE.rpc = async (_, name, args) => {
    assert.equal(args.p_tenant_id, 't1')
    if (name === 'fms_list_account_set_options_secure') return { records: [
      { id: 's1', account_set_code: 'A1', tenant_id: 't1', status: 'active' },
      { id: 's2', account_set_code: 'A2', tenant_id: 't1', status: 'suspended' },
      { id: 's3', account_set_code: 'A3', tenant_id: 't2', status: 'active' }
    ] }
    assert.equal(name, 'fms_list_expense_applicants_secure')
    return { records: [{ id: 'a', tenantId: 't1', employeeName: '甲' }, { id: 'b', tenantId: 't2', employeeName: '乙' }] }
  }
  assert.deepEqual((await loadSetup('fixture', scoped, 'fundAccount', '')).options.map(o => o.id), ['s1'])
  assert.deepEqual((await loadSetup('fixture', scoped, 'payee', 'travel_loan')).options.map(o => o.id), ['a'])
  assert.deepEqual((await loadSetup('fixture', scoped, 'payee', '')).options, [])
})

test('account set insert rejects a duplicate, invalid date or changed tenant; no update fields', async () => {
  const ctx = setup('accountSet')
  assert.ok(validateSetup(ctx, { ...form, date: '2026-02-29' }))
  await assert.rejects(prepare(ctx, form, { ...ctx, tenant: 't2' }), /403/)
  await assert.rejects(prepare(ctx, form, { ...ctx, codes: ['QA_TEST'] }), /已存在/)
  const action = await prepare(ctx)
  BASE.rpc = async (_, name, args) => {
    assert.equal(name, 'save_fms_account_set_secure')
    assert.deepEqual(args.p_payload, { tenantId: 't1', accountSetCode: 'QA_TEST', accountSetName: form.name,
      legalEntityName: form.entity, enabledOn: form.date, status: 'active', baseCurrencyCode: 'CNY' })
    return { id: 's', tenant_id: 't1', account_set_code: 'QA_TEST', status: 'active' }
  }
  await saveSetup('fixture', action)
})

test('fund account can only use the selected active set and its CNY base currency', async () => {
  const ctx = setup('fundAccount')
  for (const diff of [{ account: '123456' }, { bank: '银行' }, { target: 'unknown' }, { name: '非模拟账户' }]) {
    assert.ok(validateSetup(ctx, { ...form, ...diff }))
  }
  BASE.read = async () => [{ id: 'c', tenant_id: 't2', account_set_id: 'set', currency_code: 'CNY' }]
  await assert.rejects(prepare(ctx), /本位币/)
  BASE.read = async () => [{ id: 'c', tenant_id: 't1', account_set_id: 'set', currency_code: 'CNY' }]
  const action = await prepare(ctx)
  BASE.rpc = async (_, name, args) => {
    assert.equal(name, 'save_fms_fund_account_secure')
    assert.deepEqual(args.p_payload, { accountSetId: 'set', currencyId: 'c', accountCode: 'QA_TEST', accountName: form.name,
      accountType: 'bank', accountNo: form.account, bankName: form.bank, openingBalance: 0, status: 'active' })
    return { id: 's', account_set_id: 'set', currency_id: 'c', account_code: 'QA_TEST', status: 'active' }
  }
  await saveSetup('fixture', action)
  BASE.rpc = async () => ({ id: 's', account_set_id: 'other' })
  await assert.rejects(saveSetup('fixture', action), /UNCONFIRMED_SETUP/)
})

test('payee refuses a pre-existing default, inserts once without delegation, verifies result', async () => {
  const ctx = setup('payee')
  const draft = { ...form, account: 'TEST-FMS-EXAMPLE' }
  assert.ok(validateSetup(ctx, form))
  BASE.read = async () => [{ id: 'existing' }]
  await assert.rejects(prepare(ctx, draft), /已有默认/)
  let stored = []
  BASE.read = async () => stored
  BASE.request = async (path, p) => {
    assert.equal(path, '/rest/v1/fms_payee_information')
    assert.deepEqual(p, { tenant_id: 't1', is_employee: true, employee_id: 'set', bank_name: draft.bank,
      bank_account: draft.account, currency_code: 'CNY', is_default: true, authorized_use: false })
    stored.push({ id: 'new', ...p })
  }
  const action = await prepare(ctx, draft)
  await saveSetup('fixture', action)
  await assert.rejects(prepare(ctx, draft), /已有默认/)
  assert.equal(stored.length, 1)
})
