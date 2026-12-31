import { ApiError } from '../supabase'
import { rows, type Row } from '../business'
import { str } from './expense'
import { cents, newDraft, newLine, newRecipient, totals, yuan, type Draft, type Expense, type Loan } from '@/utils/finance/expense'

function strings(list: unknown): string[] {
  if (list == null) return []
  if (!Array.isArray(list) || list.some(v => typeof v !== 'string')) throw new ApiError(403, '')
  return list
}
function lines(value: unknown) { return rows(value).sort((a, b) => Number(a.line_no) - Number(b.line_no)) }

export function repaymentLines(loan: Loan, today: string) {
  let left = loan.available
  return loan.items.flatMap(item => {
    const amount = Math.min(item.maximum, left)
    left -= amount
    return amount ? [{ ...newLine(today), item: item.id, amount: yuan(amount) }] : []
  })
}

// Keep persistent child IDs when editing. Push creates a new document with new child IDs.
export function hydrateDraft(kind: Expense, tenant: string, today: string, record?: Row, push?: 'travel' | 'loan'): Draft {
  const d = newDraft(today)
  d.tenant = tenant
  if (!record) return d
  d.id = push ? '' : str(record.id)
  d.applicant = str(record.applicant_employee_id)
  d.reason = str(record.reason)
  d.assignment = str(record.assignment_id)
  d.department = str(record.expense_department_id)
  if (!push) {
    d.date = str(kind === 'reimbursement' ? record.reimbursement_date : kind === 'repayment' ? record.repayment_date : record.application_date)
    d.due = str(kind === 'loan' ? record.repayment_date : record.planned_payment_date)
    d.urls = strings(kind === 'reimbursement' ? record.basis_urls : record.attachment_urls)
    d.project = str(record.project_id)
    d.projectExpense = record.is_project_expense === true || record.travel_type === 'project'
    d.travel = str(record.travel_application_id)
    d.loan = str(kind === 'repayment' ? record.loan_id : record.travel_loan_id)
    d.offset = d.loan && kind === 'reimbursement' ? str(record.loan_offset_amount) : ''
    d.remark = str(record.remark)
    d.bank = str(record.payer_bank)
    d.bankAccount = str(record.bank_account)
    d.payer = str(record.payer_name)
  } else if (push === 'travel') d.travel = str(record.id)
  else d.loan = str(record.id)
  if (push && kind === 'repayment') return d
  const source = push || kind
  if (source === 'reimbursement' && (cents(record.total_amount) === null || !Array.isArray(record.basis_urls))) throw new ApiError(403, '')
  const detail = source === 'travel' ? record.itineraries : source === 'reimbursement' ? record.travel_lines : record.items
  d.lines = lines(detail).map(r => {
    const row = newLine(today)
    row.id = push ? '' : str(r.id)
    row.project = str(r.project_id)
    row.item = str(source === 'repayment' ? r.loan_item_id : r.expense_item_id)
    row.note = str(source === 'loan' ? r.purpose : r.remark)
    row.amount = str(source === 'travel' ? r.requested_amount : source === 'reimbursement' ? r.gross_amount : r.amount)
    if (cents(row.amount) === null) throw new ApiError(403, '')
    row.employee = str(r.borrower_employee_id ?? r.reimbursee_employee_id)
    if (source === 'travel') {
      row.from = strings(r.departure_region_path).slice(-1)[0] || ''
      row.to = strings(r.destination_region_path).slice(-1)[0] || ''
      row.start = str(r.start_date)
      row.end = str(r.end_date)
      row.modes = strings(r.transport_modes)
      row.travelers = strings(r.traveler_employee_ids)
      if (push) {
        row.occurred = row.end
        row.note = str(r.departure_place) + ' → ' + str(r.destination_place)
      }
    }
    if (source === 'reimbursement') {
      row.occurred = str(r.occurred_on)
      row.tax = str(r.tax_amount)
      row.taxRate = str(r.tax_rate)
      row.invoice = str(r.invoice_no)
      if (cents(row.tax) === null) throw new ApiError(403, '')
    }
    return row
  })
  if (!d.lines.length) d.lines = [newLine(today)]
  if (push === 'loan') {
    d.offset = yuan(Math.min(cents(record.available_amount) ?? 0, totals(d).sum))
    // The reimbursement RPC still requires a planned date when no payment is due.
    if (kind === 'reimbursement' && totals(d).cash === 0) d.due = d.date
  }
  if (kind === 'loan' || kind === 'reimbursement') {
    const payees = push === 'travel' ? [] : lines(record.payees)
    if (payees.length && (!push || (payees.length === 1 && totals(d).cash > 0))) d.recipients = payees.map(p => {
      if (!p.payee_information_id || cents(p.amount) === null || (source === 'reimbursement' && !p.bank_account_snapshot)) throw new ApiError(403, '')
      return { ...newRecipient(), id: push ? '' : str(p.id), account: str(p.payee_information_id),
        amount: str(p.amount), method: str(p.settlement_method) || 'bank_transfer', note: str(p.remark) }
    })
  }
  return d
}

export function checkChanged(previous: Row, fresh: Row) {
  // Server may reorder nested relations. Compare full rows when no version is exposed.
  const version = (row: Row) => row.update_time ?? row.updated_at ?? JSON.stringify(row)
  if (version(previous) !== version(fresh) || previous.status !== fresh.status ||
    JSON.stringify(previous.field_access) !== JSON.stringify(fresh.field_access)) throw new ApiError(409, '')
}
