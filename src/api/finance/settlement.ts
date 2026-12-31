import { object, rows, read, type Row } from '../business'
import { rpc, STAFF_PAGE_SIZE } from '../staff/staff'
import { ApiError } from '../supabase'
import { str } from '@/utils/order/business'
import { paymentFundAllowed, testPaymentRecord } from '@/utils/finance/expense'
import { field, money, refundable, value } from '@/utils/finance/finance'
import { cents, convertible, decimal, type Option, type Source } from '@/utils/finance/settlement'

export async function staffTenant(token: string, owner: string) {
  const users = await read(token, 'sys_user', { select: 'tenant_id', auth_user_id: 'eq.' + owner,
    deleted_at: 'is.null', status: 'eq.1', limit: 2 })
  if (users.length !== 1 || !str(users[0].tenant_id)) throw new ApiError(403, '')
  return str(users[0].tenant_id)
}

export async function settlementRecord(token: string, kind: 'invoice' | 'expenses' | 'reimburse', id: string) {
  const name = kind === 'invoice' ? 'invoice' : kind === 'expenses' ? 'waybill_cost' : 'expense_reimbursement'
  const result = object(await rpc(token, 'tms_get_' + name + '_secure', { p_id: id }))
  if (!id || result.id !== id) throw new ApiError(403, '')
  return result
}

function joined(...parts: unknown[]) {
  return parts.map(str).filter(Boolean).join(' · ')
}

export function option(source: Source, row: Row): Option {
  let id = row.id
  let name: unknown
  let detail = ''
  let amount: unknown
  switch (source) {
    case 'receipt':
      name = value(row, 'document_no') || value(row, 'receipt_no')
      detail = joined(field(row, 'customer_name'), field(row, 'business_date'),
        '可退 ' + money(cents(field(row, 'refundable_amount')), value(row, 'currency_code')))
      return { id: str(id), name: str(name), detail, amount: '', row }
    case 'customer':
      name = row.customer_name
      detail = str(row.customer_code)
      break
    case 'carrier':
      name = row.company_name
      detail = str(row.carrier_code)
      break
    case 'statement':
      id = row.statement_id
      name = row.statement_no
      detail = joined(row.period_start, row.period_end)
      amount = row.uninvoiced_amount ?? row.linked_amount
      break
    case 'order':
      id = row.order_id
      name = row.order_no
      detail = joined(row.waybill_no, row.origin_station, row.destination_station)
      amount = row.receivable_amount
      break
    case 'cost':
      name = row.waybill_no
      detail = joined(row.payee_name, row.occurred_on, row.origin_city, row.destination_city)
      amount = row.cost_amount
      break
    case 'waybill':
      name = row.waybill_no || row.waybill_no_snapshot
      detail = joined(row.plate_no, row.origin_city, row.destination_city, object(row.driver).driver_name)
      break
    case 'convert':
      name = row.cost_no
      detail = joined(row.waybill_no_snapshot, object(row.expense_item).item_name, row.occurred_on)
      amount = row.amount
      break
    case 'reimburse':
      name = row.reimbursement_no
      detail = joined(row.payee_name, row.planned_payment_date)
      amount = row.remaining_amount
      break
  }
  return { id: str(id), name: str(name) || '未编号', detail, amount: decimal(cents(amount)), row }
}

export type Scope = { source: Source; tenant: string; start?: string; end?: string; party?: string; direction?: string }
export async function choices(token: string, scope: Scope, keyword: string, offset: number) {
  const { source, tenant, party, start, end, direction } = scope
  const page = { p_from: offset, p_to: offset + STAFF_PAGE_SIZE - 1, p_keyword: keyword.trim() || null }
  const period = { p_period_start: start, p_period_end: end }
  let result: Row
  if (source === 'receipt') {
    result = await rpc(token, 'fms_receivable_workspace_secure', {
      p_kind: 'receipt', p_query: { current: offset / STAFF_PAGE_SIZE + 1, size: STAFF_PAGE_SIZE,
        keyword: keyword.trim(), tenantId: tenant, status: 'confirmed' }
    })
  } else if (source === 'carrier') {
    const data = rows(await rpc(token, 'tms_list_carrier_options_secure', {
      p_keyword: page.p_keyword, p_tenant_id: tenant, p_max_rows: 200
    }))
    result = { records: data, total: data.length }
  } else if (source === 'customer') {
    result = await rpc(token, 'tms_list_customer_selector_secure', page)
  } else if (source === 'waybill') {
    result = await rpc(token, 'tms_list_waybill_cost_options_secure', page)
  } else if (source === 'order') {
    result = await rpc(token, 'tms_list_customer_statement_eligible_waybills_secure', { ...page, ...period, p_customer_id: party })
  } else if (source === 'cost') {
    result = await rpc(token, 'tms_list_carrier_statement_eligible_costs_secure', { ...page, ...period, p_carrier_id: party })
  } else if (source === 'statement') {
    result = await rpc(token, 'tms_list_invoiceable_statements_secure', { ...page, p_direction: direction, p_counterparty_id: party })
  } else if (source === 'convert') {
    result = await rpc(token, 'tms_list_waybill_costs_secure', { ...page, p_audit_status: 'approved', p_settlement_status: 'unsettled' })
  } else {
    result = await rpc(token, 'tms_list_expense_reimbursements_secure', page)
  }
  const records = rows(result.records ?? result.data)
  const items = records.filter(row => (!row.tenant_id || row.tenant_id === tenant) &&
    (source !== 'receipt' || (refundable(row, tenant) && !testPaymentRecord(row))) &&
    (source !== 'convert' || convertible(row)) && (source !== 'reimburse' || row.source_type === 'waybill'))
    .map(row => option(source, row)).filter(item => item.id)
  const next = offset + records.length
  return { items, next, more: records.length > 0 && next < Number(result.total) }
}

export async function expenseItems(token: string, tenant: string) {
  const records = await read(token, 'tms_expense_item', { select: 'id,item_code,item_name', tenant_id: 'eq.' + tenant,
    is_enabled: 'eq.true', is_selectable: 'eq.true', order: 'sort,item_code', limit: 1000 })
  return records.map(r => ({ id: str(r.id), name: joined(r.item_name, r.item_code) }))
}

export async function paymentAccounts(token: string, tenant: string) {
  const accounts = rows(await rpc(token, 'fms_list_fund_account_options_secure', { p_status: 'active', p_base_currency_only: true }))
  return accounts.filter(a => paymentFundAllowed(a, tenant))
    .map(a => ({ id: str(a.id), name: joined(a.account_name, a.account_no_masked || a.account_code) }))
}

export async function writeSettlement(token: string, name: string, params: Row) {
  const result = await rpc<unknown>(token, name, params)
  const confirmed = Array.isArray(result)
    ? result.length === (Array.isArray(params.p_lines) ? params.p_lines.length : -1) && result.every(r => !!object(r).id)
    : typeof result === 'string' ? !!result.trim() : !!object(result).id
  if (!confirmed) throw new ApiError(502, '')
}
