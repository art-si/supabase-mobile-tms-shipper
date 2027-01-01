export type Expense = 'travel' | 'loan' | 'reimbursement' | 'repayment'
export interface Choice { id: string; name: string; secondaryLabel?: string }
export interface Loan extends Choice {
  available: number
  items: (Choice & { maximum: number })[]
}
export interface Line {
  id: string; item: string; amount: string; project: string; note: string; employee: string
  taxRate: string; tax: string; invoice: string; occurred: string
  start: string; end: string; from: string; to: string; travelers: string[]; modes: string[]
}
export interface Recipient { id: string; account: string; amount: string; method: string; note: string }
export interface Draft {
  id: string; tenant: string; applicant: string; date: string; reason: string; remark: string; urls: string[]
  assignment: string; department: string; travel: string; project: string; projectExpense: boolean
  loan: string; offset: string; due: string; lines: Line[]; recipients: Recipient[]
  payer: string; bank: string; bankAccount: string
}
export function newLine(today: string): Line {
  return { id: '', item: '', amount: '', project: '', note: '', employee: '', taxRate: '0', tax: '0',
    invoice: '', occurred: today, start: today, end: today, from: '', to: '', travelers: [], modes: [] }
}
export function newRecipient(): Recipient { return { id: '', account: '', amount: '', method: 'bank_transfer', note: '' } }
export function newDraft(today: string): Draft {
  return { id: '', tenant: '', applicant: '', date: today, reason: '', remark: '', urls: [],
    assignment: '', department: '', travel: '', project: '', projectExpense: false, loan: '', offset: '', due: '',
    lines: [newLine(today)], recipients: [newRecipient()], payer: '', bank: '', bankAccount: '' }
}

// Preserve the distinction between a hidden amount and zero. All totals use integer fen.
export function cents(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(String(value))
  if (!match) return null
  return Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'))
}
export function yuan(value: number) { return (value / 100).toFixed(2) }

type ExpenseRow = Record<string, unknown>
// Some historical test loans have a false flag before the first payment.
// Check account markers and recorded transactions independently.
export function testPaymentReference(value: unknown) {
  return typeof value === 'string' && /^(?:TEST|DEMO)-/i.test(value.trim())
}

export function testPaymentRecord(row: ExpenseRow) {
  return (row.is_demo != null && row.is_demo !== false) ||
    [row.bank_reference, row.bank_account, row.bank_account_snapshot, row.payee_account, row.account_no_masked, row.account_no, row.account_code]
      .some(testPaymentReference) ||
    [row.bank_name, row.bank_name_snapshot, row.payee_bank, row.payer_bank, row.account_name, row.fund_account_name, row.name]
      .some(name => typeof name === 'string' && (name.includes('不可用于实际付款') || name.trim().startsWith('界面验收')))
}

export function livePaymentRecord(row: ExpenseRow) {
  if (row.is_demo !== false || testPaymentRecord(row)) return false
  return [row.payments, row.receipts].every(history => history === undefined ||
    (Array.isArray(history) && history.every(p =>
      p && typeof p === 'object' && p.is_demo === false && !testPaymentRecord(p))))
}

export function canRegisterPayment(kind: Expense, row: ExpenseRow) {
  if (kind === 'travel' || !livePaymentRecord(row)) return false
  if (kind === 'repayment') return true
  if (kind === 'reimbursement') {
    const access = row.field_access as ExpenseRow
    if (access?.paymentExecution !== 'edit' || [access.reimbursementAmounts, access.payeeDetails]
      .some(level => level !== 'read' && level !== 'edit')) return false
  }
  const loan = kind === 'loan'
  if (loan && (!Array.isArray(row.payments) || (row.paid_amount !== null && cents(row.paid_amount) === null))) return false
  return Array.isArray(row.payees) && row.payees.length > 0 && row.payees.every(p => {
    const account = loan ? p?.bank_account : p?.bank_account_snapshot
    const bank = loan ? p?.bank_name : p?.bank_name_snapshot
    return typeof account === 'string' && !!account.trim() && typeof bank === 'string' && !!bank.trim() && !testPaymentRecord(p)
  })
}

export function paymentFundAllowed(fund: ExpenseRow, tenant: unknown) {
  return !!tenant && fund.tenant_id === tenant && !!fund.id && fund.status === 'active' &&
    typeof fund.account_name === 'string' && !!fund.account_name.trim() && !testPaymentRecord(fund)
}

export function paymentAllowed(menu: string, buttons: string[]) {
  return buttons.includes(menu + ':View') && buttons.includes(menu + ':Pay')
}

export function taxIncluded(line: Line) {
  const gross = cents(line.amount)
  const rate = cents(line.taxRate)
  return gross !== null && rate !== null && rate <= 10000
    ? yuan(Math.round(gross * rate / (10000 + rate))) : ''
}
export function totals(draft: Draft) {
  const sum = draft.lines.reduce((v, r) => v + (cents(r.amount) || 0), 0)
  const tax = draft.lines.reduce((v, r) => v + (cents(r.tax) || 0), 0)
  const offset = cents(draft.offset) || 0
  return { sum, tax, offset, cash: sum - offset }
}
export function expenseProblem(kind: Expense, draft: Draft, loan: Loan | undefined, accounts: Choice[]) {
  const { sum, cash, offset } = totals(draft)
  if (!draft.reason.trim()) return '请填写事由。'
  if (kind === 'repayment' && testPaymentRecord({ bank_name: draft.bank, bank_account: draft.bankAccount })) {
    return '请填写实际还款账户。'
  }
  if (!draft.lines.length || draft.lines.length > 100) return '请填写 1 至 100 条明细。'
  const repayments = new Map<string, number>()
  for (const [i, row] of draft.lines.entries()) {
    const prefix = '第 ' + (i + 1) + ' 条明细，'
    const amount = cents(row.amount)
    if (!row.item) return prefix + (kind === 'repayment' ? '请选择原借款明细。' : '请选择费用项目。')
    if (!amount) return prefix + '请输入大于零的金额，最多保留两位小数。'
    if (kind === 'reimbursement') {
      const rate = cents(row.taxRate)
      const tax = cents(row.tax)
      if (rate === null || rate > 10000) return prefix + '税率应在 0% 到 100% 之间，最多两位小数。'
      if (tax === null || tax > amount) return prefix + '税额应在零与报销金额之间，最多两位小数。'
    }
    if (kind === 'repayment') {
      const lineSum = amount + (repayments.get(row.item) || 0)
      if (lineSum > (loan?.items.find(x => x.id === row.item)?.maximum ?? 0)) return prefix + '还款合计超过原借款明细金额。'
      repayments.set(row.item, lineSum)
    }
  }
  if (!Number.isSafeInteger(sum)) return '明细合计超出金额范围，请核对。'
  if (kind === 'repayment') return !loan || draft.loan !== loan.id || sum > loan.available ? '本次还款超过可还余额，请重新核对借款。' : ''
  if (kind === 'travel') return ''
  if (kind === 'reimbursement' && draft.loan) {
    if (!loan || loan.id !== draft.loan || !offset || offset > loan.available || cash < 0) {
      return '冲借款金额须大于零，且不超过可冲余额和报销合计。'
    }
  } else if (draft.offset) return '请先选择关联借款。'
  if (cash === 0) return ''
  if (!draft.recipients.length || draft.recipients.length > (kind === 'loan' ? 50 : 20)) return '请核对收款账户数量。'
  let allocated = 0
  for (const row of draft.recipients) {
    if (!accounts.some(p => p.id === row.account)) return '请选择有效的收款账户。'
    const amount = draft.recipients.length === 1 ? cash : cents(row.amount)
    if (!amount) return '每笔收款金额应大于零，最多保留两位小数。'
    allocated += amount
  }
  return allocated === cash ? '' : '分配的收款金额合计应等于待付金额。'
}

export interface LocationChoice { codes: string[]; name: string }
export function draftRequest(kind: Expense, d: Draft, place: (id: string) => LocationChoice | undefined) {
  const head = { id: d.id || undefined, tenant_id: d.tenant, reason: d.reason.trim(), remark: d.remark.trim() || null, attachment_urls: d.urls }
  const detail = (r: Line | Recipient) => ({ id: r.id || undefined, remark: r.note.trim() || null })
  if (kind === 'repayment') return {
    p_payload: { ...head, loan_id: d.loan, repayment_date: d.date, payer_name: d.payer.trim() || null,
      payer_bank: d.bank.trim() || null, bank_account: d.bankAccount.trim() || null },
    p_items: d.lines.map(r => ({ ...detail(r), loan_item_id: r.item, amount: r.amount }))
  }
  const payload = { ...head, applicant_employee_id: d.applicant, assignment_id: d.assignment || null, expense_department_id: d.department || null }
  const item = (r: Line) => ({ ...detail(r), expense_item_id: r.item, project_id: r.project || null })
  if (kind === 'travel') return {
    p_payload: { ...payload, application_date: d.date, travel_type: d.projectExpense || d.lines.some(r => r.project) ? 'project' : 'general',
      multiple_travelers: d.lines.some(r => r.travelers.length > 1 || !!r.travelers[0] && r.travelers[0] !== d.applicant) },
    p_lines: d.lines.map(r => {
      const from = place(r.from)
      const to = place(r.to)
      if (!from || !to) throw new Error('行程地区不可用')
      return { ...item(r), departure_region_path: from.codes, departure_place: from.name,
        destination_region_path: to.codes, destination_place: to.name, start_date: r.start, end_date: r.end,
        traveler_employee_ids: r.travelers.length ? r.travelers : [d.applicant], transport_modes: r.modes, requested_amount: r.amount }
    })
  }
  const { cash, offset } = totals(d)
  // Account details are resolved on the server. Never echo a bank account number from a selected payee.
  const payees = cash === 0 ? [] : d.recipients.map(r => ({ ...detail(r), payee_information_id: r.account,
    amount: d.recipients.length === 1 ? yuan(cash) : r.amount, settlement_method: r.method, payee_type: 'person' }))
  const multiple = d.lines.some(r => r.employee && r.employee !== d.applicant)
  if (kind === 'loan') return {
    p_payload: { ...payload, application_date: d.date, repayment_date: d.due, multiple_travelers: multiple },
    p_items: d.lines.map(r => ({ id: r.id || undefined, expense_item_id: r.item, project_id: r.project || null,
      borrower_employee_id: r.employee || d.applicant, amount: r.amount, purpose: r.note.trim() || head.reason })),
    p_payees: payees
  }
  return {
    p_payload: { ...payload, reimbursement_date: d.date, planned_payment_date: d.due, travel_application_id: d.travel || null,
      travel_loan_id: d.loan || null, loan_offset_amount: yuan(offset), multiple_reimbursees: multiple,
      is_project_expense: d.projectExpense || !!d.project || d.lines.some(r => r.project), project_id: d.project || null },
    p_lines: d.lines.map(r => ({ ...item(r), occurred_on: r.occurred, gross_amount: r.amount, invoice_no: r.invoice.trim() || null,
      reimbursee_employee_id: r.employee || d.applicant, tax_rate: r.taxRate, tax_amount: r.tax })),
    p_payees: payees
  }
}
