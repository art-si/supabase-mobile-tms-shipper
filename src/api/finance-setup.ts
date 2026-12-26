import { isIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import type { SetupKey } from '@/utils/workspace'
import type { Choice } from '@/domain/finance'
import type { SetupScope } from './finance-setup-scope'
import { object, read, rows } from './business'
import { rpc } from './staff'
import { ApiError, request } from './supabase'

interface Setup {
  kind: SetupKey
  tenant: string
  label: string
  options: Choice[]
  codes: string[]
  customerRule?: { automatic: boolean; version: number }
  opening?: Opening
}
interface Opening {
  step: 'subject' | 'balance' | 'confirm'
  accountSetId: string
  accountSetName: string
  fiscalYear: number
  subjectId?: string
  balanceId?: string
}
interface Form { code: string; name: string; entity: string; date: string; target: string; bank: string; account: string }
function tenantError(): never { throw new ApiError(403, '') }
function changed(message: string): never { throw new ApiError(409, '', message) }

const openingSubject = { subjectCode: '9999', subjectName: '界面验收零期初', category: 'asset', balanceDirection: 'debit' }
function customers(token: string, tenant: string) {
  return rpc(token, 'fms_ar_options_secure', { p_type: 'customer', p_tenant_id: tenant, p_keyword: '' }).then(rows)
}
function zeroBalance(row: Record<string, unknown>, opening: Opening) {
  const fields = ['opening_debit', 'opening_credit', 'year_to_date_debit', 'year_to_date_credit', 'opening_quantity', 'original_currency_amount']
  return typeof row.id === 'string' && !!row.id && row.account_set_id === opening.accountSetId &&
    row.fiscal_year === opening.fiscalYear && row.subject_id === opening.subjectId && row.is_record_owner === true &&
    row.currency_id === null && JSON.stringify(row.auxiliary_values) === '{}' &&
    fields.every(field => /^0(?:\.0+)?$/.test(String(row[field])))
}

// Each stage is user-confirmed. Only the zero row created on this page may advance to confirmation.
async function openingState(token: string, tenant: string, newBalanceId: string): Promise<Opening> {
  const sets = object(await rpc(token, 'fms_list_account_set_options_secure',
    { p_tenant_id: tenant, p_status: null, p_from: 0, p_to: 1 }))
  const books = rows(sets.records)
  const set = books[0]
  if (sets.total !== 1 || books.length !== 1 || !set?.id || set.tenant_id !== tenant || set.status !== 'active') {
    changed('仅支持只有一个启用账套的空白测试租户。')
  }
  const book = object(await rpc(token, 'fms_get_account_set_secure', { p_account_set_id: set.id }))
  if (book.id !== set.id || book.tenant_id !== tenant || book.status !== 'active' || book.is_default !== true ||
    book.base_currency_code !== 'CNY' || book.fiscal_year_start_month !== 1 || typeof book.account_set_name !== 'string' ||
    typeof book.enabled_on !== 'string' || !isIsoCalendarDate(book.enabled_on)) changed('请核对默认人民币账套及启用日期。')
  const accountSetId = String(set.id)
  const fiscalYear = Number(book.enabled_on.slice(0, 4))
  const args = { p_account_set_id: accountSetId, p_fiscal_year: fiscalYear }
  const [summary, lines, subjects] = await Promise.all([
    rpc(token, 'fms_opening_balance_summary_secure', args).then(object),
    rpc(token, 'fms_list_opening_balances_secure', args).then(object),
    read(token, 'fms_subject', { select: 'id,tenant_id,account_set_id,subject_code,subject_name,balance_direction,category,is_enabled,parent_id',
      tenant_id: 'eq.' + tenant, account_set_id: 'eq.' + accountSetId, limit: 2 })
  ])
  const entries = rows(lines.records)
  if (summary.account_set_id !== accountSetId || summary.fiscal_year !== fiscalYear || summary.status !== 'draft' ||
    summary.control !== null || summary.entry_count !== entries.length || summary.is_balanced !== true ||
    entries.length !== (newBalanceId ? 1 : 0)) changed('账套已有期初记录或状态已变化，未作更改。')
  const state: Opening = { step: 'subject', accountSetId, accountSetName: book.account_set_name, fiscalYear }
  if (!subjects.length && !entries.length) return state
  const subject = subjects[0]
  if (subjects.length !== 1 || !subject?.id || subject.tenant_id !== tenant || subject.account_set_id !== accountSetId ||
    subject.subject_code !== openingSubject.subjectCode || subject.subject_name !== openingSubject.subjectName ||
    subject.balance_direction !== 'debit' || subject.category !== 'asset' || subject.parent_id !== null ||
    subject.is_enabled !== true) changed('该账套已有其他会计科目，未作更改。')
  state.subjectId = String(subject.id)
  if (!entries.length) return { ...state, step: 'balance' }
  if (!newBalanceId || entries[0].id !== newBalanceId || !zeroBalance(entries[0], state)) {
    changed('无法核对本次录入的零期初，不能确认。')
  }
  return { ...state, step: 'confirm', balanceId: newBalanceId }
}

export async function loadSetup(token: string, scope: SetupScope, kind: SetupKey, applicant: string, newBalanceId = ''): Promise<Setup> {
  const { tenant, label, employee } = scope
  if (!tenant || !scope.owner || !/^qa-[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(scope.code)) tenantError()
  const options: Choice[] = []
  const codes: string[] = []
  if (kind === 'qaOpening') {
    return { kind, tenant, label, options, codes, opening: await openingState(token, tenant, newBalanceId) }
  }
  if (kind === 'qaCustomer') {
    if ((await customers(token, tenant)).length) changed('该租户已有客户，未作更改。')
    const rules = await read(token, 'sys_document_number_rule', {
      select: 'tenant_id,rule_key,enabled,auto_enabled,rule_version', tenant_id: 'eq.' + tenant,
      rule_key: 'eq.master.customer', enabled: 'eq.true', limit: 2
    })
    const rule = rules[0]
    if (rules.length !== 1 || rule.tenant_id !== tenant || rule.rule_key !== 'master.customer' || rule.enabled !== true ||
      typeof rule.auto_enabled !== 'boolean' || typeof rule.rule_version !== 'number') {
      changed('无法核实客户编号规则，请先在平台管理检查该租户的启用规则。')
    }
    return { kind, tenant, label, options, codes, customerRule: { automatic: rule.auto_enabled, version: rule.rule_version } }
  } else if (kind === 'payee') {
    if (applicant) {
      const staff = await rpc<{ records: unknown }>(token, 'fms_list_expense_applicants_secure',
        { p_tenant_id: tenant, p_kind: applicant, p_from: 0, p_to: 99 })
      for (const row of rows(staff.records)) {
        if (row.tenantId !== tenant || typeof row.id !== 'string' || !row.id || !row.employeeName) continue
        options.push({ id: row.id, name: [row.employeeName, row.employeeNo].filter(Boolean).join(' · ') })
      }
    } else if (employee) {
      options.push({ id: employee, name: '当前账号绑定的员工' })
    }
  } else {
    const sets = await rpc<{ records: unknown }>(token, 'fms_list_account_set_options_secure',
      { p_tenant_id: tenant, p_status: kind === 'fundAccount' ? 'active' : null, p_from: 0, p_to: 999 })
    for (const row of rows(sets.records)) {
      if (row.tenant_id !== tenant || typeof row.id !== 'string' || !row.id || typeof row.account_set_code !== 'string') continue
      codes.push(row.account_set_code)
      if (row.status === 'active') options.push({ id: row.id, name: row.account_set_name + ' · ' + row.account_set_code })
    }
  }
  return { kind, tenant, label, options, codes }
}

export function validateSetup(ctx: Setup, form: Form) {
  const code = form.code.trim().toUpperCase()
  if (ctx.kind === 'qaOpening') return ctx.opening ? '' : '请重新加载期初资料。'
  if (ctx.kind === 'qaCustomer') {
    if (!ctx.customerRule) return '请重新加载客户编号规则。'
    if (!ctx.customerRule.automatic && !/^QA_[A-Z0-9_]{1,27}$/.test(code)) return '客户编码须以 QA_ 开头，仅限字母、数字和下划线。'
    if (!form.name.trim().startsWith('界面验收') || form.name.trim().length > 64) return '测试客户名称须以「界面验收」开头，最多 64 字。'
    return ''
  }
  if (ctx.kind !== 'accountSet' && !ctx.options.some(opt => opt.id === form.target)) {
    return ctx.kind === 'payee' ? '请选择收款员工。' : '请选择启用的账套。'
  }
  if (ctx.kind !== 'payee') {
    if (!/^[A-Z0-9_-]{2,30}$/.test(code)) return '编码请使用 2 至 30 位字母、数字、下划线或短横线。'
    if (!form.name.trim()) return ctx.kind === 'accountSet' ? '请输入账套名称。' : '请输入账户名称。'
  }
  if (ctx.kind === 'accountSet') {
    if (ctx.codes.includes(code)) return '此编码已存在，请勿重复新增账套。'
    if (!form.entity.trim()) return '请输入法人主体。'
    if (!isIsoCalendarDate(form.date)) return '请选择启用日期。'
    return ''
  }
  if (!form.bank.includes('不可用于实际付款')) return '模拟银行名称须包含「不可用于实际付款」。'
  if (ctx.kind === 'fundAccount') {
    if (!form.name.trim().startsWith('界面验收')) return '模拟资金账户名称须以「界面验收」开头。'
    if (!/^(QA|TEST)[A-Za-z0-9]+$/.test(form.account.trim())) return '模拟资金账号须以 QA 或 TEST 开头，仅限字母和数字。'
  } else if (!/^TEST-FMS-[A-Za-z0-9_-]+$/.test(form.account.trim())) return '请输入以 TEST-FMS- 开头的模拟收款账号。'
  return ''
}

function defaultPayee(token: string, tenant: string, employee: string, verify = false) {
  return read(token, 'fms_payee_information', {
    select: verify ? 'id,tenant_id,employee_id,bank_account,bank_name,authorized_use,currency_code' : 'id',
    tenant_id: 'eq.' + tenant, employee_id: 'eq.' + employee, is_default: 'eq.true', is_employee: 'eq.true', limit: 2 })
}

export async function prepareSetup(token: string, initial: Setup, fresh: Setup, d: Form) {
  if (initial.kind !== fresh.kind || initial.tenant !== fresh.tenant || initial.label !== fresh.label) tenantError()
  if (fresh.kind === 'qaCustomer' && (initial.customerRule?.automatic !== fresh.customerRule?.automatic ||
    initial.customerRule?.version !== fresh.customerRule?.version)) changed('客户编号规则已变化，请重新进入核对。')
  const issue = validateSetup(fresh, d)
  if (issue) changed(issue)
  const tenant = fresh.tenant
  const code = d.code.trim().toUpperCase()
  const name = d.name.trim()
  if (fresh.kind === 'qaCustomer') {
    return { kind: fresh.kind, payload: { tenant_id: tenant, customer_name: name, enabled: true,
      ...(fresh.customerRule?.automatic ? {} : { customer_code: code }) } } as const
  }
  if (fresh.kind === 'qaOpening') {
    if (!fresh.opening || JSON.stringify(initial.opening) !== JSON.stringify(fresh.opening)) changed('期初资料已变化，请重新进入。')
    return { kind: fresh.kind, tenant, opening: fresh.opening } as const
  }
  if (fresh.kind === 'accountSet') {
    return { kind: fresh.kind, payload: { tenantId: tenant, accountSetCode: code, accountSetName: name,
      legalEntityName: d.entity.trim(), enabledOn: d.date, status: 'active', baseCurrencyCode: 'CNY' } } as const
  }
  if (initial.options.find(o => o.id === d.target)?.name !== fresh.options.find(o => o.id === d.target)?.name) {
    changed('所选资料已变化，请重新进入核对。')
  }
  if (fresh.kind === 'payee') {
    if ((await defaultPayee(token, tenant, d.target)).length) changed('该员工已有默认收款账户，未作更改。')
    return { kind: fresh.kind, payload: { tenant_id: tenant, is_employee: true, employee_id: d.target,
      bank_name: d.bank.trim(), bank_account: d.account.trim(), currency_code: 'CNY', is_default: true, authorized_use: false } } as const
  }
  const currencies = await read(token, 'fms_currency', { select: 'id,tenant_id,account_set_id,currency_code',
    tenant_id: 'eq.' + tenant, account_set_id: 'eq.' + d.target, is_base: 'eq.true', is_enabled: 'eq.true', currency_code: 'eq.CNY', limit: 2 })
  const currency = currencies[0]
  if (currencies.length !== 1 || typeof currency.id !== 'string' || !currency.id || currency.tenant_id !== tenant ||
    currency.account_set_id !== d.target || currency.currency_code !== 'CNY') changed('该账套未启用人民币本位币。')
  return { kind: fresh.kind, payload: { accountSetId: d.target, currencyId: currency.id, accountCode: code, accountName: name,
    accountType: 'bank', accountNo: d.account.trim(), bankName: d.bank.trim(), openingBalance: 0, status: 'active' } } as const
}

export async function saveSetup(token: string, action: Awaited<ReturnType<typeof prepareSetup>>) {
  if (action.kind === 'qaCustomer') {
    const p = action.payload
    const id = await rpc(token, 'tms_create_customer_secure', { p_payload: p })
    if (typeof id !== 'string' || !id.trim()) throw new ApiError(502, 'UNCONFIRMED_SETUP')
    // The trigger assigns automatic codes on INSERT. Cross-check the persisted TMS code against the AR option.
    const [directory, saved] = await Promise.all([
      rpc(token, 'tms_list_customers_secure', { p_customer_id: id, p_enabled: true, p_purpose: 'list', p_from: 0, p_to: 1 })
        .then(result => rows(object(result).records)),
      customers(token, p.tenant_id)
    ]).catch(() => { throw new ApiError(502, 'UNCONFIRMED_SETUP') })
    const record = directory[0]
    const option = saved[0]
    if (directory.length === 1 && saved.length === 1 && record.id === id && option.id === id &&
      record.tenant_id === p.tenant_id && option.tenant_id === p.tenant_id && record.enabled === true &&
      record.customer_name === p.customer_name && option.name === p.customer_name &&
      typeof record.customer_code === 'string' && record.customer_code.trim() && !/[*•]/.test(record.customer_code) &&
      option.code === record.customer_code && (p.customer_code === undefined || record.customer_code === p.customer_code)) {
      return record.customer_code
    }
  } else if (action.kind === 'qaOpening') {
    const { tenant, opening } = action
    const { accountSetId, fiscalYear, subjectId, step } = opening
    if (step === 'subject') {
      const saved = object(await rpc(token, 'save_fms_subject', {
        p_payload: { tenantId: tenant, accountSetId, ...openingSubject, isEnabled: true }
      }))
      if (saved.id && saved.tenant_id === tenant && saved.account_set_id === accountSetId &&
        saved.subject_code === openingSubject.subjectCode && saved.subject_name === openingSubject.subjectName) return
    } else if (step === 'balance' && subjectId) {
      const saved = object(await rpc(token, 'save_fms_opening_balance_secure', {
        p_payload: { accountSetId, fiscalYear, subjectId, openingDebit: 0, openingCredit: 0, auxiliaryValues: {} }
      }))
      if (zeroBalance(saved, opening)) return String(saved.id)
    } else if (step === 'confirm' && subjectId && opening.balanceId) {
      const control = object(await rpc(token, 'set_fms_opening_balance_status_secure', {
        p_account_set_id: accountSetId, p_fiscal_year: fiscalYear, p_status: 'confirmed'
      }))
      if (control.id && control.account_set_id === accountSetId && control.fiscal_year === fiscalYear && control.status === 'confirmed') return
    }
  } else if (action.kind === 'payee') {
    const p = action.payload
    await request('/rest/v1/fms_payee_information', p, token)
    // A failed read after a successful POST cannot safely be treated as a failed insert.
    const [saved] = await defaultPayee(token, p.tenant_id, p.employee_id, true)
      .catch(() => { throw new ApiError(502, 'UNCONFIRMED_SETUP') })
    if (saved?.id && saved.tenant_id === p.tenant_id && saved.employee_id === p.employee_id && saved.authorized_use === false &&
      saved.bank_account === p.bank_account && saved.bank_name === p.bank_name && saved.currency_code === 'CNY') return
  } else if (action.kind === 'accountSet') {
    const p = action.payload
    const saved = object(await rpc(token, 'save_fms_account_set_secure', { p_payload: p }))
    if (saved.id && saved.tenant_id === p.tenantId && saved.account_set_code === p.accountSetCode && saved.status === 'active') return
  } else {
    const p = action.payload
    const saved = object(await rpc(token, 'save_fms_fund_account_secure', { p_payload: p }))
    // The secure fund RPC deliberately omits tenant_id. The selected account set is tenant-scoped.
    if (saved.id && saved.account_set_id === p.accountSetId && saved.account_code === p.accountCode &&
      saved.currency_id === p.currencyId && saved.status === 'active') return
  }
  throw new ApiError(502, 'UNCONFIRMED_SETUP')
}
