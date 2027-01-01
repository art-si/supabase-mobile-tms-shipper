import { readField as field, recordOrEmpty as object } from '@mobile-core/api-values'
import type { Row } from '@/api/business'
import { workspace } from '@/utils/workspace'

export type FinanceKey = 'paymentRequest' | 'payment' | 'payable' | 'receipt' | 'refund' | 'receivable'
export type FinanceAction = 'create' | 'confirm' | 'writeoff' | 'push' | 'accounts' | 'request' | 'submitRequest' | 'approveRequest' | 'pay'
export type FinanceTask = { action: FinanceAction; label: string }
export type FinanceRoute = FinanceTask & { key: FinanceKey; id: string }

export function isFinance(key: unknown): key is FinanceKey {
  return key === 'paymentRequest' || key === 'payment' || key === 'payable' || key === 'receipt' || key === 'refund' || key === 'receivable'
}
export function isAr(key: FinanceKey) { return key === 'receipt' || key === 'refund' || key === 'receivable' }
export function isPayment(key: FinanceKey) { return key === 'paymentRequest' || key === 'payment' }

export { field }
export function value(row: Row, key: string) {
  const v = field(row, key)
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
}

export function financeActions(key: unknown, buttons: string[], record?: unknown): FinanceTask[] {
  if (!isFinance(key)) return []
  const can = (suffix: string) => buttons.includes(workspace(key).menu + ':' + suffix)
  if (!can('View')) return []
  if (!record) return can('Add') && (key !== 'refund' || buttons.includes('FinanceReceipt:View'))
    ? [{ action: 'create', label: '新建' + workspace(key).title }] : []
  const row = object(record)
  if (!row.id || row.frozen || Number(field(row, 'frozen_amount')) > 0 || field(row, 'is_reversal')) return []
  const approved = row.status === 'approved'
  if (key === 'refund') {
    if (!approved || !cents(row.amount)) return []
    const request = value(row, 'payment_request_id')
    const status = value(row, 'payment_request_status')
    const actions: FinanceTask[] = []
    if (can('Pay') && (!request || status === 'approved')) actions.push({ action: 'pay', label: '登记退款付款' })
    if (!request && can('PaymentRequest')) actions.push({ action: 'request', label: '生成退款付款申请' })
    if (request && buttons.includes('FinanceReceivablePaymentRequest:View')) {
      if (status === 'draft' && buttons.includes('FinanceReceivablePaymentRequest:Submit')) actions.push({ action: 'submitRequest', label: '提交退款付款申请' })
      if (status === 'submitted' && buttons.includes('FinanceReceivablePaymentRequest:Approve')) actions.push({ action: 'approveRequest', label: '审核退款付款申请' })
    }
    return actions
  }
  if (key === 'paymentRequest') {
    return approved && can('Push') && buttons.includes('FinancePayablePayment:Add') &&
      buttons.includes('FinancePayablePayment:View') && field(row, 'payment_status') !== 'full'
      ? [{ action: 'push', label: '生成付款单' }] : []
  }
  if (key === 'payment' && row.status === 'draft' && can('Edit')) return [{ action: 'accounts', label: '填写付款账户' }]
  if (key === 'payment' || key === 'receipt') {
    if (approved && can('Confirm') && cents(row.amount) > 0) {
      return [{ action: 'confirm', label: key === 'payment' ? '登记付款' : '确认到账' }]
    }
    if (row.status !== 'confirmed') return []
  } else if (!approved || field(row, 'is_credit')) return []
  const ar = isAr(key)
  if (ar && (!value(row, 'customer_id') || cents(field(row, 'available_amount')) <= 0)) return []
  if (key === 'receivable' && !can('Writeoff')) return []
  // AR always calls the separately authorized document check before executing a writeoff.
  if (ar && !buttons.includes('FinanceReceiptWriteoff:Check')) return []
  const module = ar ? 'FinanceReceiptWriteoff' : 'FinancePayableWriteoff'
  return buttons.includes(module + ':View') && buttons.includes(module + ':Writeoff')
    ? [{ action: 'writeoff', label: ar ? '收款核销' : '应付核销' }] : []
}

export function financeUrl(key: unknown, action: FinanceAction, id?: unknown) {
  if (!isFinance(key)) return ''
  return '/pages/finance/index?key=' + key + '&action=' + action + (typeof id === 'string' ? '&id=' + encodeURIComponent(id) : '')
}

export function cents(input: unknown): number {
  if (typeof input !== 'string' && typeof input !== 'number') return 0
  const raw = String(input)
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)) return 0
  const [whole, fraction = ''] = raw.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}
export function money(amount: number, currency: string) {
  return currency + ' ' + (amount / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

export function refundable(row: Row, tenant: string) {
  return row.status === 'confirmed' && value(row, 'tenant_id') === tenant && !field(row, 'supplier_id') &&
    !!value(row, 'customer_id') && !!value(row, 'currency_code') && !row.frozen && cents(field(row, 'refundable_amount')) > 0
}

export interface Choice { id: string; name: string; secondaryLabel?: string }
export type Choices = Record<string, Row[]>
export function option(items: Row[], id: string) { return items.find(row => row.id === id) }
export function choices(items: Row[], codeLayout: 'inline' | 'secondary' = 'inline'): Choice[] {
  return items.flatMap(row => {
    const id = value(row, 'id')
    const name = value(row, 'name')
    const code = value(row, 'code')
    if (!id || !name) return []
    if (!code || code === name) return [{ id, name }]
    return codeLayout === 'secondary' ? [{ id, name, secondaryLabel: code }] : [{ id, name: name + ' · ' + code }]
  })
}
export function initial(items: Row[]) {
  return value(items.find(row => field(row, 'is_default') === true) ?? (items.length === 1 ? items[0] : {}), 'id')
}
export function newLine() {
  return { amount: '', description: '', tax: '', project: '', unit: '', material: '', quantity: '1',
    source: '', purpose: '', supplier: '', method: '', fund: '', bank: '', reference: '' }
}
export type Line = ReturnType<typeof newLine>
export function newDraft(today: string) {
  return { date: today, due: today, currency: 'CNY', organization: '', party: '', type: '', reason: '',
    term: '', method: 'bank_transfer', fund: '', invoice: '', reference: '', fee: '', lines: [newLine()] }
}
export type Draft = ReturnType<typeof newDraft>

export function receiptAccounts(data: Choices, currency: string) {
  return choices(data.fund.filter(row => value(row, 'currency_code') === currency), 'secondary')
}

export function requiresFund(key: FinanceKey, category: string) {
  return key === 'payment' && category !== 'bill' && category !== 'virtual'
}

export function missingRequiredFunds(route: FinanceRoute, data: Choices, draft: Draft, book: string) {
  if (route.action !== 'create' && route.action !== 'accounts') return false
  if (route.key === 'receipt') return !receiptAccounts(data, draft.currency).length
  if (route.key !== 'payment') return false
  return draft.lines.some(line => {
    const { category, funds } = lineOptions(data, line, draft.currency, book)
    return !!category && requiresFund(route.key, category) && !choices(funds).length
  })
}

export function lineOptions(data: Choices, line: Line, currency: string, book = '') {
  const sources = data.payable.filter(row => value(row, 'currency_code') === currency && cents(row.amount) > 0)
  const source = option(sources, line.source)
  const party = value(source || {}, 'payee_supplier_id') || value(source || {}, 'supplier_id') || line.supplier
  const category = value(option(data.method, line.method) || {}, 'category')
  const accountSet = value(source || {}, 'account_set_id') || book
  const funds = data.fund.filter(row => value(row, 'currency_code') === currency &&
    (!accountSet || value(row, 'account_set_id') === accountSet) &&
    (category === 'cash' ? row.category === 'cash' : row.category !== 'cash'))
  const banks = data.bank.filter(row => party && value(row, 'supplier_id') === party &&
    (!value(row, 'currency_code') || value(row, 'currency_code') === currency))
  const purposes = data.purpose.filter(row => !value(row, 'business_type').includes('refund') &&
    (!source || field(row, 'payable_writeoff') === true))
  return { sources, source, funds, banks, purposes, category }
}

export interface Match {
  id: string; name: string; available: number; document: string; date: string; currency: string; party: string; book: string
  linked: string
}
export interface Matches {
  source: Match[]; target: Match[]; schemes: Choice[]; organization: string
}
export interface Allocation { source: string; target: string; scheme: string; amount: string; date: string; reason: string }
export function compatible(left: Match, right: Match) {
  return left.currency === right.currency && left.party === right.party && left.book === right.book &&
    (!left.linked || left.linked === right.document) && (!right.linked || right.linked === left.document)
}
export function validateMatch(data: Matches, form: Allocation, ar: boolean) {
  const source = data.source.find(row => row.id === form.source)
  const target = data.target.find(row => row.id === form.target)
  if (!source || !target || !compatible(source, target)) return '请选择同一往来单位、币种及账套下的两笔记录。'
  if ((!ar || form.scheme) && !data.schemes.some(item => item.id === form.scheme)) return '请选择启用的核销方案。'
  if (form.date < source.date || form.date < target.date) return '核销日期不能早于双方的业务日期。'
  const amount = cents(form.amount)
  if (!amount || amount > Math.min(source.available, target.available)) return '请输入大于零且不超过双方可核销余额的金额。'
  return ''
}
