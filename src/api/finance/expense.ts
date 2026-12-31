import { dictionaryOptions } from '../directory/dictionary'
import { rpc } from '../staff/staff'
import { ApiError } from '../supabase'
import { object, read, rows, type Row } from '../business'
import { workspace } from '@/utils/workspace'
import { cents, yuan, paymentAllowed, canRegisterPayment, livePaymentRecord, testPaymentRecord, type Expense, type Choice, type Loan } from '@/utils/finance/expense'

const expenseKinds = {
  travel: 'travel_application', loan: 'travel_loan', reimbursement: 'expense_reimbursement', repayment: 'travel_repayment'
}

export function isExpense(value: unknown): value is Expense {
  return value === 'travel' || value === 'loan' || value === 'reimbursement' || value === 'repayment'
}
export function canCreateExpense(value: unknown, buttons: string[]): value is Expense {
  return isExpense(value) && buttons.includes(workspace(value).menu + ':Add')
}
export function expenseAction(key: unknown, row: Row, buttons: string[], preview?: boolean) {
  if (!isExpense(key) || !row.id || testPaymentRecord(row) || (key === 'reimbursement' && row.source_type !== 'travel')) return ''
  const can = (action: string) => buttons.includes(workspace(key).menu + ':' + action)
  if (row.status === 'draft' || row.status === 'rejected') {
    const access = object(row.field_access)
    if (key === 'reimbursement' && row.field_access && ['reimbursementAmounts', 'payeeDetails', 'reimbursementEvidence']
      .some(field => access[field] !== 'edit')) return ''
    return can('Edit') ? '编辑单据' : ''
  }
  if (!livePaymentRecord(row) || remaining(key, row) <= 0) return ''
  if (key === 'repayment') return can('View') && can('Collect') ? '确认收款' : ''
  if (!paymentAllowed(workspace(key).menu, buttons)) return ''
  return (preview ?? canRegisterPayment(key, row)) ? '登记付款' : ''
}
export function remaining(key: Expense, row: Row) {
  if (key === 'reimbursement' && (row.status === 'approved' || row.status === 'partially_paid')) return cents(row.remaining_amount) ?? 0
  if (key === 'loan' && (row.status === 'approved' || row.status === 'awaiting_payment')) {
    // fms_travel_loan.paid_amount starts as SQL NULL until the first payment.
    const paid = row.paid_amount === null ? 0 : cents(row.paid_amount)
    if (paid !== null) return (cents(row.approved_amount) ?? 0) - paid
  }
  if (key === 'repayment' && (row.status === 'approved' || row.status === 'awaiting_collection')) {
    const received = cents(row.received_amount)
    if (received !== null) return (cents(row.amount) ?? 0) - received
  }
  return 0
}
export function expensePush(key: unknown, row: Row, buttons: string[], target: 'reimbursement' | 'repayment') {
  if (!row.id || testPaymentRecord(row) || (key === 'loan' && !livePaymentRecord(row)) || (key !== 'loan' && key !== 'travel') || !canCreateExpense(target, buttons)) return false
  if (!buttons.includes(workspace(target).menu + ':View') || !buttons.includes(workspace(key).menu + ':View')) return false
  if (!buttons.includes(workspace(key).menu + (target === 'repayment' ? ':PushRepayment' : ':PushReimbursement'))) return false
  return key === 'travel' ? target === 'reimbursement' && ['approved', 'paid', 'closed'].includes(String(row.status))
    : row.status === 'paid' && (cents(row.available_amount ?? row.remaining_balance) || 0) > 0
}

export function str(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}
export async function expenseTenant(token: string, uid: string) {
  const user = await read(token, 'sys_user', { select: 'tenant_id', auth_user_id: 'eq.' + uid,
    deleted_at: 'is.null', status: 'eq.1', limit: 2 })
  const tenant = user[0]?.tenant_id
  if (user.length !== 1 || typeof tenant !== 'string' || !tenant) throw new ApiError(403, '')
  return tenant
}
export async function expenseDetail(token: string, kind: Expense, id: string, tenant: string) {
  const relations = {
    travel: ',itineraries:fms_travel_itinerary(*)',
    loan: ',items:fms_travel_loan_item(*),payees:fms_travel_loan_payee(*),payments:fms_travel_loan_payment(id,amount,loan_payee_id,is_demo,bank_reference)',
    repayment: ',items:fms_travel_repayment_item(*),receipts:fms_travel_repayment_receipt(is_demo,bank_reference)'
  }
  const row = kind === 'reimbursement'
    ? object(await rpc(token, 'tms_get_expense_reimbursement_secure', { p_id: id }))
    : (await read(token, 'fms_' + expenseKinds[kind], {
        select: '*' + relations[kind], tenant_id: 'eq.' + tenant, id: 'eq.' + id, limit: 1
      }))[0]
  if (!row || row.id !== id || row.tenant_id !== tenant) throw new ApiError(403, '')
  return row
}
export async function expenseSource(token: string, kind: Expense, id: string, tenant: string, from: 'loan' | 'travel') {
  const row = object(from === 'loan'
    ? await rpc(token, 'prepare_fms_travel_loan_push_secure', { p_loan_id: id, p_kind: kind })
    : await rpc(token, 'prepare_fms_travel_application_reimbursement_secure', { p_application_id: id }))
  if (row.id !== id || row.tenant_id !== tenant) throw new ApiError(403, '')
  return row
}

function loanChoices(list: unknown, tenant: string, applicant?: string): Loan[] {
  return rows(list).flatMap(row => {
    const available = cents(row.available_amount)
    if (!livePaymentRecord(row) || row.tenant_id !== tenant || !row.id || available === null || (applicant && row.applicant_employee_id !== applicant)) return []
    const items = rows(row.items ?? []).map((item, index) => ({
      id: str(item.id), name: [str(index + 1), object(item.expense_item).item_name, item.purpose, '¥' + str(item.amount)].filter(Boolean).join(' · '),
      maximum: cents(item.amount) ?? 0
    }))
    return [{ id: str(row.id), available, items,
      name: [row.loan_no, row.applicant_name, '可用 ¥' + yuan(available)].filter(Boolean).join(' · ') }]
  })
}
export async function expenseOptions(token: string, tenant: string, kind: Expense, selectedModes: string[] = []) {
  const applicants: Choice[] = []
  const items: Choice[] = []
  const projects: Choice[] = []
  const loans: Loan[] = []
  if (kind === 'repayment') {
    const list = await rpc(token, 'fms_list_repayable_loans_secure', { p_tenant_id: tenant })
    return { tenant, applicants, items, projects, modes: [], loans: loanChoices(list, tenant) }
  }
  const [staff, catalog, options, modes] = await Promise.all([
    rpc<{ records: unknown }>(token, 'fms_list_expense_applicants_secure', {
      p_kind: expenseKinds[kind], p_tenant_id: tenant, p_from: 0, p_to: 99
    }),
    read(token, 'tms_expense_item', {
      select: 'id,item_code,item_name', tenant_id: 'eq.' + tenant, is_enabled: 'eq.true', is_selectable: 'eq.true',
      ...(kind === 'reimbursement' ? { reimbursement_allowed: 'eq.true' } : {}), order: 'sort,item_code', limit: 1000
    }),
    rpc(token, 'fms_list_expense_project_options_secure', { p_tenant_id: tenant }),
    kind === 'travel' ? dictionaryOptions(token, 'fmsTravelTransportMode', selectedModes) : []
  ])
  for (const row of rows(staff.records)) {
    if (typeof row.id !== 'string' || row.tenantId !== tenant || !row.employeeName) continue
    applicants.push({ id: row.id, name: [row.employeeName, row.employeeNo, object(row.organization).organizationName].filter(Boolean).join(' · ') })
  }
  for (const row of catalog) if (typeof row.id === 'string' && typeof row.item_name === 'string') {
    items.push({ id: row.id, name: [row.item_name, row.item_code].filter(Boolean).join(' · ') })
  }
  for (const row of rows(options)) if (typeof row.id === 'string' && typeof row.project_name === 'string') {
    projects.push({ id: row.id, name: [row.project_name, row.project_code].filter(Boolean).join(' · ') })
  }
  return { tenant, applicants, items, projects, modes, loans }
}

export async function expenseAccounts(token: string, kind: Expense, tenant: string, applicant: string, id: string) {
  const [list, loanList] = await Promise.all([
    kind === 'loan'
      ? rpc(token, 'fms_list_loan_payee_options_secure', { p_tenant_id: tenant, p_borrower_employee_id: applicant })
      : rpc(token, 'fms_list_reimbursement_payee_options_secure', { p_tenant_id: tenant, p_applicant_employee_id: applicant }),
    kind === 'reimbursement' ? rpc(token, 'fms_list_reimbursement_loan_options_secure', {
      p_tenant_id: tenant, p_applicant_employee_id: applicant, p_reimbursement_id: id || null
    }) : []
  ])
  const accounts: Choice[] = []
  for (const row of rows(list)) {
    if (testPaymentRecord(row) || typeof row.id !== 'string' || !row.payee_name || !row.bank_name || typeof row.bank_account !== 'string') continue
    accounts.push({ id: row.id, name: [row.payee_name, row.bank_name, '尾号 ' + row.bank_account.slice(-4)].join(' · ') })
  }
  return { accounts, loans: loanChoices(loanList, tenant, applicant) }
}
export function saveDraft(token: string, kind: Expense, request: object) {
  const actions = {
    travel: 'save_fms_travel_application_draft_secure', loan: 'save_fms_travel_loan_draft_secure',
    reimbursement: 'fms_save_travel_reimbursement_draft_secure', repayment: 'save_fms_travel_repayment_draft_entry_secure'
  }
  return rpc(token, actions[kind], request)
}

export async function expenseOwnership(token: string, tenant: string, applicant: string) {
  const [orgs, positions] = await Promise.all([
    read(token, 'mdm_organization', { tenant_id: 'eq.' + tenant, status: 'eq.1', order: 'sort,organization_name',
      select: 'id,organization_name,organization_code', limit: 1000 }),
    read(token, 'mdm_employee_assignment', { tenant_id: 'eq.' + tenant, employee_id: 'eq.' + applicant,
      assignment_status: 'eq.active', order: 'primary_assignment.desc',
      select: 'id,business_title,position:mdm_position!hr_employee_assignment_position_fkey(position_name)' })
  ])
  return {
    departments: orgs.map(r => ({ id: str(r.id), name: [r.organization_name, r.organization_code].filter(Boolean).join(' · ') })),
    assignments: positions.map(r => ({ id: str(r.id), name: str(r.business_title || object(r.position).position_name) || '未设置职位名称' }))
  }
}
