import { rpc } from './staff'
import { read, rows, type Row } from './business'
import { expenseAction, remaining, str } from './expense'
import { ApiError } from './supabase'
import { workspace } from '@/utils/workspace'
import { cents, yuan, paymentAllowed, paymentFundAllowed, paymentMode, type PaymentMode, type Choice, type Expense } from '@/domain/expense'

export interface Payment {
  amount: string; date: string; reference: string; note: string; urls: string[]; payee: string; fund: string
}
export interface PaymentOptions {
  mode: PaymentMode
  payees: (Choice & { maximum: number })[]
  funds: Choice[]
  balance: number
}
async function paymentFunds(token: string, tenant: unknown, mode: PaymentMode) {
  const result = await rpc(token, 'fms_list_fund_account_options_secure', {
    p_account_set_id: null, p_status: 'active', p_base_currency_only: true
  })
  return rows(result).flatMap(a => {
    if (!paymentFundAllowed(a, tenant, mode)) return []
    return [{ id: str(a.id), name: [a.account_name, a.account_no_masked].filter(Boolean).join(' · ') }]
  })
}

// Only fetch the bank markers on an authorized detail view. Keep them out of lists and UI state.
export async function paymentPreview(token: string, key: string, row: Row, detail: Row, buttons: string[]): Promise<PaymentMode | null> {
  if ((key !== 'loan' && key !== 'reimbursement') || remaining(key, row) <= 0) return null
  const menu = workspace(key).menu
  if (!paymentAllowed(menu, 'demo', buttons) && !paymentAllowed(menu, 'live', buttons)) return null
  let mode = detail.paymentMode
  let tenant = detail.tenant_id
  if (key === 'loan') {
    const [loan] = await read(token, 'fms_travel_loan', {
      select: 'id,tenant_id,status,approved_amount,paid_amount,is_demo,payees:fms_travel_loan_payee(bank_name,bank_account),payments:fms_travel_loan_payment(is_demo)',
      id: 'eq.' + row.id, limit: 1
    })
    if (!loan || loan.id !== row.id || remaining(key, loan) <= 0) return null
    mode = paymentMode(key, loan)
    tenant = loan.tenant_id
  }
  if ((mode !== 'demo' && mode !== 'live') || !paymentAllowed(menu, mode, buttons)) return null
  if (mode === 'demo' && !(await paymentFunds(token, tenant, mode)).length) return null
  return mode
}

export async function paymentOptions(token: string, kind: Expense, record: Row): Promise<PaymentOptions> {
  const balance = remaining(kind, record)
  const mode = paymentMode(kind, record)
  if (!mode || balance <= 0) throw new ApiError(403, '')
  if (kind === 'repayment') return { mode, balance, funds: [], payees: [] }
  const funds = await paymentFunds(token, record.tenant_id, mode)
  if (mode === 'demo' && !funds.length) throw new ApiError(409, '')
  const payments = kind === 'loan' ? rows(record.payments) : []
  const payees = rows(record.payees).flatMap(p => {
    const loan = kind === 'loan'
    const paid = payments.filter(x => x.loan_payee_id === p.id)
      .reduce((sum, x) => sum + (cents(x.amount) ?? Infinity), 0)
    const maximum = Math.min(balance, loan ? (cents(p.amount) ?? 0) - paid : (cents(p.remaining_amount) ?? 0))
    if (!p.id || maximum <= 0) return []
    const account = str(p.bank_account ?? p.bank_account_snapshot)
    return [{ id: str(p.id), maximum, name: [p.payee_name || p.payee_name_snapshot || '收款人',
      p.bank_name || p.bank_name_snapshot, account && '尾号 ' + account.slice(-4), '待付 ¥' + yuan(maximum)].filter(Boolean).join(' · ') }]
  })
  return { mode, balance, funds, payees }
}
export function paymentProblem(kind: Expense, demo: boolean, form: Payment, options: PaymentOptions) {
  if (demo !== (options.mode === 'demo')) return '付款方式已变化，请重新打开单据。'
  const collection = kind === 'repayment'
  const payee = options.payees.find(p => p.id === form.payee)
  if (!collection && !payee) return '请选择仍有待付余额的收款人。'
  if (!collection && !options.funds.some(f => f.id === form.fund)) return '请选择本租户可用的付款账户。'
  const amount = cents(form.amount)
  if (!amount || amount > (payee?.maximum ?? options.balance)) return '金额须大于零且未超过剩余金额，最多保留两位小数。'
  const ref = form.reference.trim()
  if ((!collection || demo) && !ref) return '请填写银行流水号。'
  if (demo && !ref.startsWith('DEMO-')) return '模拟流水号应以 DEMO- 开头。'
  if (!demo && /^DEMO-/i.test(ref)) return '实际收付款不能使用模拟流水号。'
  return ''
}
export function recordPayment(token: string, kind: Expense, record: Row, form: Payment, key: string,
  options: PaymentOptions, buttons: string[]) {
  const demo = options.mode === 'demo'
  if (paymentMode(kind, record) !== options.mode || !expenseAction(kind, record, buttons) ||
    paymentProblem(kind, demo, form, options)) throw new ApiError(403, '')
  const common = { p_idempotency_key: key, p_amount: form.amount, p_bank_reference: form.reference.trim() || null,
    p_remark: form.note.trim() || null }
  if (kind === 'repayment') return rpc(token, 'record_fms_travel_repayment_collection_secure', {
    ...common, p_repayment_id: record.id, p_receipt_date: form.date
  })
  const payment = { ...common, p_demo: demo, p_payment_date: form.date,
    p_fund_account_id: form.fund, p_voucher_urls: form.urls }
  if (kind === 'loan') return rpc(token, 'record_fms_travel_loan_payment_secure', {
    ...payment, p_loan_id: record.id, p_loan_payee_id: form.payee
  })
  return rpc(token, 'record_fms_travel_reimbursement_payment_secure', {
    ...payment, p_reimbursement_id: record.id, p_payee_id: form.payee
  })
}
