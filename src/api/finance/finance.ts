import { dictionaryOptions } from '../directory/dictionary'
import { type Row, object, read, rows } from '../business'
import { rpc } from '../staff/staff'
import { ApiError } from '../supabase'
import { cents, choices, field, isAr, isPayment, lineOptions, money, option, value,
  type Allocation, type Choices, type Draft, type FinanceKey, type FinanceRoute, type Match, type Matches } from '@/utils/finance/finance'

export async function financeTenant(token: string, user: string) {
  const profile = await read(token, 'sys_user', { select: 'tenant_id', auth_user_id: 'eq.' + user,
    deleted_at: 'is.null', status: 'eq.1', limit: 2 })
  const tenant = profile.length === 1 && value(profile[0], 'tenant_id')
  if (!tenant) throw new ApiError(403, '')
  return tenant
}

export async function currentDocument(token: string, key: FinanceKey, id: string) {
  const page = { current: 1, size: 1, id }
  const result = object(isAr(key)
    ? await rpc(token, 'fms_receivable_workspace_secure', { p_kind: key === 'receivable' ? 'financial' : key, p_query: page })
    : key === 'payable'
      ? await rpc(token, 'fms_purchase_payable_list_secure', {
        p_kind: 'financial', p_keyword: '', p_id: id, p_filters: {}, p_limit: 1, p_offset: 0
      })
      : await rpc(token, 'fms_payable_settlement_list_secure', {
        p_kind: key === 'payment' ? 'payment' : 'application', p_query: page
      }))
  const records = rows(result.data ?? result.records)
  if (records.length !== 1 || records[0].id !== id || !value(records[0], 'tenant_id')) throw new ApiError(403, '')
  return records[0]
}

function arOptions(token: string, tenant: string, type: string) {
  return rpc(token, 'fms_ar_options_secure', { p_type: type, p_tenant_id: tenant, p_keyword: '' }).then(rows)
}
export function receiptFunds(token: string, tenant: string, supplier: boolean) {
  return arOptions(token, tenant, supplier ? 'supplier_receipt_fund' : 'fund')
}
export async function financeOptions(token: string, tenant: string, key: FinanceKey, date: string): Promise<Choices> {
  if (isPayment(key)) {
    const result = object(await rpc(token, 'fms_payable_settlement_options_secure', {
      p_kind: key === 'paymentRequest' ? 'application' : 'payment', p_tenant_id: tenant
    }))
    if (value(result, 'tenant_id') !== tenant) throw new ApiError(403, '')
    return {
      party: rows(result.supplier), bank: rows(result.bank ?? []), fund: rows(result.fund),
      payable: rows(result.payable ?? []), method: rows(result.method), purpose: rows(result.purpose),
      organization: rows(result.organization), project: rows(result.project), currency: rows(result.currency),
      type: rows(field(result, 'document_type')).filter(row => !['AP_APP_OTHER_REFUND', 'AP_APP_SALES_REFUND'].includes(value(row, 'code')))
    }
  }
  if (key === 'payable') {
    const list = (kind: string) => rpc(token, 'fms_payable_options_secure', {
      p_kind: kind, p_tenant_id: tenant, p_keyword: ''
    }).then(rows)
    const [party, organization, type, unit, material, project, tax, term, context] = await Promise.all([
      list('supplier'), list('organization'), list('financial_type'), list('unit'), list('material'),
      list('project'), list('tax'), list('payment_term'),
      rpc(token, 'fms_payable_currency_context_secure', { p_kind: 'financial', p_date: date,
        p_currency: 'CNY', p_tenant: tenant, p_id: null })
    ])
    return { party, organization, type, unit, material, project, tax, term, currency: rows(object(context).currencies) }
  }
  const list = (type: string) => arOptions(token, tenant, type)
  const [party, organization, project, fund, type, term, method] = await Promise.all([
    list('customer'), list('company'), list('project'), receiptFunds(token, tenant, false),
    key === 'receivable' ? list('financial_type') : [], key === 'receivable' ? list('condition') : [],
    dictionaryOptions(token, 'arSettlementMethod')
  ])
  const currency = Array.from(new Set(['CNY', ...fund.map(item => value(item, 'currency_code')).filter(Boolean)]))
    .map(id => ({ id, name: id }))
  return { party, organization, project, fund, type, term, currency, method }
}

// The AR endpoints use camelCase payloads. The AP endpoints use PostgreSQL column names.
export function draftRequest(key: FinanceKey, tenant: string, draft: Draft, options: Choices, requestId: string) {
  const total = draft.lines.reduce((sum, line) => sum + cents(line.amount), 0) / 100
  if (key === 'refund') return { fn: 'fms_save_receivable_refund_secure', args: { p_payload: {
    requestId, originalReceiptId: draft.lines[0].source, amount: total, businessDate: draft.date, remark: draft.reason.trim()
  } } }
  const ar = { tenantId: tenant, requestId, customerId: draft.party, settlementOrganizationId: draft.organization,
    businessDate: draft.date, currencyCode: draft.currency, remark: draft.reason.trim() || null }
  if (key === 'receipt') {
    return { fn: 'fms_save_receipt_secure', args: { p_payload: {
      ...ar, paymentMethod: draft.method, bankReference: draft.reference.trim() || null, fundAccountId: draft.fund,
      lines: draft.lines.map((line, i) => ({ lineNo: (i + 1) * 10, financialLineId: null,
        amount: Number(line.amount), projectId: line.project || null, remark: line.description.trim() }))
    } } }
  }
  if (key === 'receivable') {
    return { fn: 'fms_save_receivable_document_secure', args: { p_payload: {
      ...ar, kind: 'financial', documentTypeId: draft.type, payerCustomerId: draft.party,
      settlementMethod: draft.method, paymentTermId: draft.term || null, inputAmount: true, inputTaxInclusivePrice: true,
      lines: draft.lines.map((line, i) => ({
        lineNo: (i + 1) * 10, basis: 'amount', quantity: 1, baseQuantity: 1, materialDescription: line.description.trim(),
        customerId: draft.party, projectId: line.project || null, priceBasis: 'taxed', taxRate: Number(line.tax),
        enteredGrossAmount: Number(line.amount), taxInclusiveUnitPrice: Number(line.amount), discountMethod: 'none'
      }))
    } } }
  }
  const ap = { tenant_id: tenant, document_type_id: draft.type, organization_id: draft.organization,
    business_date: draft.date, currency_code: draft.currency }
  if (key === 'payable') {
    return { fn: 'fms_save_purchase_payable_secure', args: { p_document: {
      ...ap, kind: 'financial', basis: 'amount', supplier_id: draft.party, remark: draft.reason.trim(),
      posting_date: draft.date, input_tax_inclusive_price: true, input_amount: true,
      invoice_no: draft.invoice.trim(), payment_term_id: draft.term || null, payment_plans: [{ due_date: draft.due, amount: total }],
      lines: draft.lines.map(line => {
        const material = option(options.material, line.material) || {}
        return { description: line.description.trim(), material_description: line.description.trim(),
          project_id: line.project || null, supplier_id: draft.party, material_id: line.material || null,
          quantity: Number(line.quantity), inventory_unit_id: line.unit, base_unit_id: value(material, 'base_unit_id') || line.unit,
          tax_rate: Number(line.tax), price_basis: 'gross', tax_inclusive_unit_price: Number((Number(line.amount) / Number(line.quantity)).toFixed(4)),
          total_amount: Number(line.amount) }
      })
    } } }
  }
  return { fn: 'fms_save_payable_settlement_secure', args: { p_document: {
    ...ap, kind: key === 'payment' ? 'payment' : 'application', reason: draft.reason.trim(),
    details: { fee: Number(draft.fee || 0), payment_type: 'active' },
    lines: draft.lines.map(line => {
      const { source, banks } = lineOptions(options, line, draft.currency)
      const bank = option(banks, line.bank) || {}
      const supplier = source ? value(source, 'supplier_id') : line.supplier
      return { supplier_id: supplier || null, payee_supplier_id: value(source || {}, 'payee_supplier_id') || supplier || null,
        payable_id: line.source || null, carrier_id: field(source || {}, 'carrier_id') || null,
        project_id: line.project || null, purpose_id: line.purpose, settlement_method_id: line.method,
        amount: Number(line.amount), fund_account_id: line.fund || null, bank_reference: line.reference.trim(),
        bank_account: value(bank, 'bank_account'), bank_account_name: value(bank, 'account_name'), bank_name: value(bank, 'bank_name'),
        remark: line.description.trim() }
    })
  } } }
}

export async function matchesFor(token: string, key: FinanceKey, doc: Row): Promise<Matches> {
  const tenant = value(doc, 'tenant_id')
  const currency = value(doc, 'currency_code')
  const ar = isAr(key)
  const organization = value(doc, 'settlement_organization_id')
  const customer = value(doc, 'customer_id')
  const fromCash = key === 'receipt' || key === 'payment'
  let primary: Row[], secondary: Row[], schemes: Row[]
  if (ar) {
    if (!organization || !customer) throw new ApiError(403, '')
    const [result, rules] = await Promise.all([
      rpc(token, 'fms_receivable_writeoff_candidates_secure', {
        p_query: { organizationId: organization, customerId: customer, counterpartyType: 'customer' }
      }), arOptions(token, tenant, 'scheme')
    ])
    const records = rows(object(result).records).filter(r => value(r, 'organization_id') === organization && value(r, 'customer_id') === customer)
    primary = records.filter(r => r.sourceType === 'financial' && !field(r, 'is_credit') && r.status === 'approved')
    secondary = records.filter(r => r.sourceType === 'receipt' && r.status === 'confirmed')
    schemes = rules
  } else {
    const query = { relation: 'payable_payment', tenant_id: tenant, currency_code: currency,
      account_set_id: value(doc, 'account_set_id') || null }
    const workspace = async (filter: Row) => object(await rpc(token, 'fms_payable_writeoff_workspace_secure', {
      p_query: { ...query, ...filter }
    }))
    const own = await workspace({ document_ids: [doc.id] })
    const fixed = rows(fromCash ? own.secondary : own.primary)
    const parties = [...new Set(fixed.map(row => value(row, 'counterparty_key')))]
    const other = await workspace(parties.length === 1 ? { counterparty_key: parties[0] } : {})
    primary = fromCash ? rows(other.primary) : fixed
    secondary = fromCash ? fixed : rows(other.secondary)
    schemes = rows(own.schemes)
  }
  function options(items: Row[], anchor: boolean): Match[] {
    return items.flatMap(row => {
      const id = value(row, 'id')
      const document = value(row, 'document_id')
      const available = cents(field(row, 'available_amount'))
      const party = value(row, ar ? 'customer_id' : 'counterparty_key')
      const book = ar ? organization : value(row, 'account_set_id')
      if (!id || !party || !book || !available || (anchor && document !== doc.id) ||
        value(row, 'tenant_id') !== tenant || value(row, 'currency_code') !== currency) return []
      const name = [value(row, 'document_no'), value(row, 'line_no') && '第 ' + value(row, 'line_no') + ' 行',
        value(row, 'description') || value(row, 'purpose_name'), '可核销 ' + money(available, currency)].filter(Boolean).join(' · ')
      return [{ id, document, name, available, date: value(row, 'business_date'), currency, party, book,
        linked: field(row, 'same_source_only') ? value(row, 'source_payable_id') : '' }]
    })
  }
  const rules = schemes.filter(r => r.enabled === true && value(r, 'tenant_id') === tenant)
  return { source: options(fromCash ? secondary : primary, true), target: options(fromCash ? primary : secondary, false),
    schemes: choices(rules), organization }
}

export function matchRequest(key: FinanceKey, data: Matches, form: Allocation, requestId: string) {
  const amount = Number(form.amount)
  if (isAr(key)) return { fn: 'fms_execute_receivable_writeoff_secure', args: { p_payload: {
    requestId, relationKind: 'receivable_receipt', writeoffDate: form.date, organizationId: data.organization,
    schemeId: form.scheme || null, crossCustomer: false, crossCurrency: false, reason: form.reason.trim(),
    sides: [
      { id: key === 'receipt' ? form.target : form.source, side: 'primary', sourceType: 'financial', amount },
      { id: key === 'receipt' ? form.source : form.target, side: 'secondary', sourceType: 'receipt', amount }
    ]
  } } }
  return { fn: 'fms_payable_writeoff_secure', args: {
    p_date: form.date, p_remark: form.reason.trim(), p_scheme_id: form.scheme,
    p_items: [{ payable_id: key === 'payment' ? form.target : form.source,
      payment_line_id: key === 'payment' ? form.source : form.target, amount }]
  } }
}

export function cashRequest(route: FinanceRoute, doc: Row, draft: Draft) {
  const { action, id, key } = route
  if (key === 'refund') {
    if (action === 'submitRequest' || action === 'approveRequest') return {
      fn: 'fms_act_receivable_payment_request_secure', args: {
        p_id: value(doc, 'payment_request_id'), p_action: action === 'submitRequest' ? 'submit' : 'approve'
      }
    }
    if (action !== 'request' && action !== 'pay') throw new ApiError(403, '')
    return { fn: 'fms_act_receivable_refund_secure', args: { p_id: id, p_action: action } }
  }
  if (action === 'accounts') {
    // Preserve source links and all amounts. The version is checked under lock by Web Pro's RPC.
    const lines = rows(doc.lines).map((line, index) => ({
      ...line, fund_account_id: draft.lines[index].fund || null, bank_reference: draft.lines[index].reference.trim()
    }))
    return { fn: 'fms_save_payable_settlement_secure', args: { p_document: { ...doc, lines } } }
  }
  if (action === 'push') return { fn: 'fms_push_payable_settlement_secure', args: { p_source: 'application', p_kind: 'payment', p_id: id } }
  if (key === 'receipt') return { fn: 'fms_act_receipt_secure', args: { p_id: id, p_action: 'confirm' } }
  return { fn: 'fms_act_payable_settlement_secure', args: { p_ids: [id], p_action: 'confirm', p_reason: '' } }
}

export async function execute(token: string, route: FinanceRoute, fn: string, args: object) {
  const result = await rpc(token, fn, args)
  if (route.key === 'refund' && route.action !== 'create') {
    const saved = await currentDocument(token, route.key, route.id)
    if (route.action === 'pay' && saved.status === 'paid') return
    if (route.action === 'request' && result && value(saved, 'payment_request_id') === result) return
    if (route.action === 'submitRequest' && value(saved, 'payment_request_status') === 'submitted') return
    if (route.action === 'approveRequest' && value(saved, 'payment_request_status') === 'approved') return
  } else if (route.action === 'confirm') {
    const saved = await currentDocument(token, route.key, route.id)
    if (saved.status === 'confirmed') return
  } else if (route.action === 'writeoff' && !isAr(route.key)) {
    if (Array.isArray(result) && result.length === 1 && typeof result[0] === 'string' && result[0]) return
  } else if (isAr(route.key) ? typeof result === 'string' && result : object(result).id) return
  throw new ApiError(502, 'UNCONFIRMED')
}

export async function checkArMatch(token: string, args: object) {
  if (rows(await rpc(token, 'fms_check_receivable_writeoff_secure', args)).length !== 2) throw new ApiError(409, '')
}
