import type { Row } from '@/api/business'
import { livePaymentRecord, testPaymentRecord, testPaymentReference } from './expense.ts'

export type Kind = 'customerSettlement' | 'carrierSettlement' | 'invoice' | 'expenses'
export type Source = 'customer' | 'carrier' | 'order' | 'cost' | 'statement' | 'waybill' | 'reimburse' | 'convert' | 'receipt'
export interface Option { id: string; name: string; detail: string; date?: string; amount: string; amountLabel?: string; row: Row }
export interface Line {
  uid: number; item: string; amount: string; classification: string; date: string
  quantity: string; price: string; remark: string; number: string
}

export function isSettlement(key: unknown): key is Kind {
  return key === 'customerSettlement' || key === 'carrierSettlement' || key === 'invoice' || key === 'expenses'
}

export function cents(value: unknown) {
  const raw = String(value ?? '')
  if (!/^\d{1,12}(?:\.\d{1,2})?$/.test(raw)) return NaN
  const [whole, fraction = ''] = raw.split('.')
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function decimal(value: number) {
  return Number.isSafeInteger(value) && value >= 0 ? (value / 100).toFixed(2) : ''
}

// Multiplying cents by basis points in two parts keeps large totals within safe integer range.
export function taxAmount(base: string, rate: string) {
  const amount = cents(base)
  const points = cents(rate)
  if (points > 10000) return ''
  return decimal(Math.floor(amount / 10000) * points + Math.round((amount % 10000) * points / 10000))
}

export function invoiceError(net: string, tax: string, rate: string, selected: Option[], amounts: Record<string, string>) {
  const total = cents(net) + cents(tax)
  if (!(total > 0) || total >= 1e14) return '请核对不含税金额和税额，价税合计必须大于零。'
  if (!(cents(rate) <= 10000)) return '请填写 0 到 100 之间的税率。'
  let allocated = 0
  for (const option of selected) {
    const value = cents(amounts[option.id])
    if (!(value > 0 && value <= cents(option.amount))) return option.name + ' 的关联金额须大于零且不能超过可用金额。'
    allocated += value
  }
  return allocated > total ? '关联金额合计不能超过价税合计。' : ''
}

export function access(row: Row, field: string) {
  const rights = row.field_access
  if (!rights || typeof rights !== 'object') return 'hidden'
  const mode = (rights as Row)[field]
  return mode === 'read' || mode === 'edit' ? mode : 'hidden'
}

export function convertible(row: Row) {
  const item = row.expense_item
  return !!row.id && !!row.waybill_id && row.audit_status === 'approved' && row.settlement_status === 'unsettled' &&
    !row.reimbursement_id && !row.expense_payment_id && access(row, 'costAmounts') !== 'hidden' &&
    cents(row.amount) > 0 && !(item && typeof item === 'object' && (item as Row).reimbursement_allowed === false)
}

export function conversionError(selected: Row[], tenant: string) {
  if (!selected.length) return '请选择已审核且未结算的运单费用。'
  if (selected.some(r => !convertible(r))) return '部分费用已变更或不可报销，请重新选择。'
  if (selected.some(r => r.tenant_id !== tenant || r.waybill_id !== selected[0].waybill_id)) return '只能合并同一租户、同一运单的费用。'
  if (new Set(selected.map(r => r.id)).size !== selected.length) return '不能重复选择同一笔费用。'
  return ''
}

export function reimbursementAction(row: Row, buttons: string[]) {
  if (row.source_type !== 'waybill' || !row.id || testPaymentRecord(row) || access(row, 'reimbursementAmounts') === 'hidden'
    || access(row, 'payeeDetails') === 'hidden') return ''
  if ((row.status === 'draft' || row.status === 'rejected') && buttons.includes('FinanceWaybillCost:Submit')) return 'Submit'
  if ((row.status === 'approved' || row.status === 'partially_paid') && buttons.includes('FinanceWaybillCost:Pay')
    && access(row, 'paymentExecution') === 'edit' && livePaymentRecord(row) && cents(row.remaining_amount) > 0) return 'Pay'
  return ''
}

export function paymentError(row: Row, amount: string, reference: string) {
  if (!livePaymentRecord(row)) return '该单据不能登记付款。'
  if (testPaymentReference(reference)) return '请填写实际交易流水号。'
  if (!(cents(amount) > 0 && cents(amount) <= cents(row.remaining_amount))) return '付款金额须大于零且不能超过待付余额。'
  if (row.payment_method === 'bank_transfer' && !reference.trim()) return '银行转账请填写交易流水号。'
  return ''
}

export function costLine(line: Line) {
  return {
    cost_no: line.number.trim() || null, expense_item_id: line.item, amount: decimal(cents(line.amount)),
    occurred_on: line.date, expense_classification: line.classification,
    quantity: line.quantity || null, unit_price: line.price || null, remark: line.remark.trim() || null
  }
}
