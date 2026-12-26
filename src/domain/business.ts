import { formatCnyAmount } from '@mobile-core/money'
import { approvalFacts } from './approval-facts'
import { object, rows, isReport, type Row, type BusinessQuery } from '@/api/business'
import { SUPABASE_URL, receiptUrl } from '@/api/supabase'
import { attachmentPath } from '@/api/attachments'
import { formatTime } from '@/utils/orders'
import { workspace, type BusinessKey } from '@/utils/workspace'

export interface Fact { label: string; value: string }
export interface Entry {
  id: string; title: string; status: string; badge: string; facts: Fact[]; instanceId: string
  raw: Row
}

const statuses: Record<string, string> = {
  draft: '草稿', pending: '待审批', running: '审批中', submitted: '已提交', pending_review: '待审核',
  approved: '已通过', rejected: '已驳回', withdrawn: '已撤回', cancelled: '已取消', voided: '已作废',
  paid: '已付款', partially_paid: '部分付款', confirmed: '已确认', settled: '已结清', partially_settled: '部分结算',
  issued: '已开票', certified: '已认证', signed: '已签收', completed: '已完成', closed: '已关闭',
  received: '已收款', partially_received: '部分收款', collected: '已收款', partially_collected: '部分收款', pending_payment: '待付款',
  awaiting_payment: '待付款', awaiting_collection: '待收款', pending_approval: '审批中', unpaid: '未付款', unsettled: '未结算',
  transporting: '运输中', accepted: '已接单', loading: '装货中', unloading: '待签收', pending_order: '待接单'
}

export function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : ''
}
function money(value: unknown, currency = '') {
  const raw = str(value)
  if (!raw || !Number.isFinite(Number(raw))) return ''
  return currency && currency !== 'CNY' ? currency + ' ' + Number(raw).toFixed(2) : formatCnyAmount(raw)
}
function fact(label: string, value: unknown) { return { label, value: str(value) } }
function present(items: Fact[]) { return items.filter(item => item.value) }
function route(row: Row) { return [str(row.origin_station), str(row.destination_station)].filter(Boolean).join(' → ') }

// Web AR responses mix snake_case database columns with camelCase joined fields.
function field(row: Row, name: string) {
  return row[name] ?? row[name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase())]
}

export function reportFacts(key: BusinessKey, r: Row, summary = false) {
  const currency = str(r.currency)
  if (key === 'tracking') return present([
    fact('未核销余额', money(r.amount, currency)), fact('逾期金额', money(r.overdue_amount, currency)),
    fact('客户', r.customer), fact('应收金额', money(r.total_amount, currency)), fact('净回款', money(r.received_amount, currency)),
    fact('到期日', r.due_date), fact('逾期天数', r.days), fact('最长逾期天数', r.oldest_days),
    fact('应收单数', r.count), fact('订单号', r.order_no), fact('运单号', r.waybill_no)
  ])
  if (key === 'risk') return present([
    fact('风险事项', r.count), fact('风险等级', r.risk_level), fact('风险说明', r.description),
    fact('订单号', r.order_no), fact('风险金额', money(r.risk_amount, currency)), fact('跟进人', r.responsible),
    fact('处理状态', r.status), fact('处理措施', r.actions), fact('发生时间', r.occurred)
  ])
  return present([
    fact('营收', money(r.revenue)), fact('核算毛利', r.reconciled_profit === null ? '待核算' : money(r.reconciled_profit)),
    fact('核算成本', money(r.reconciled_cost)), fact(summary ? '统计数量' : '订单数', r.count),
    fact('已归集成本', money(r.cost)), fact('缺核算依据', r.reconciliation_pending),
    fact('客户', r.customer), fact('车牌', r.plate), fact('司机', r.driver), fact('线路', r.route),
    fact('运量（吨）', r.weight_tons), fact('方量（m³）', r.volume), fact('里程（公里）', r.total_mileage),
    fact('出勤（天）', r.attendance_days), fact('应收未核销余额', money(r.receivable_balance, str(r.receivable_currency))),
    fact('待归集订单', r.undispatched), fact('投诉次数', r.complaints)
  ])
}

export function entry(query: BusinessQuery, raw: Row, index: number): Entry {
  const key = query.key
  const id = str(raw.id)
  let title = ''
  let status = str(raw.status)
  let instanceId = id
  let facts: Fact[] = []
  const currency = str(field(raw, 'currency_code'))
  const amount = (label: string, name: string) => fact(label, money(field(raw, name), currency))
  const info = (label: string, name: string) => fact(label, field(raw, name))
  if (isReport(key)) {
    title = str(raw.label || raw.statement || raw.risk_type)
    status = ''
    facts = reportFacts(key, raw)
  } else if (key === 'approval') {
    const inst = query.queue === 'initiated' ? raw : object(raw.instance)
    instanceId = str(inst.id)
    title = str(inst.business_title)
    facts = [
      fact('发起人', inst.initiator_name_snapshot), fact('审批节点', raw.node_name || inst.current_node_name),
      fact('发起时间', formatTime(str(inst.started_at), true)),
      fact('截止时间', raw.due_at && formatTime(str(raw.due_at), true)),
      fact('处理时间', raw.handled_at && formatTime(str(raw.handled_at), true)), fact('审批意见', raw.comment)
    ]
  } else if (key === 'delivery') {
    title = str(raw.order_no)
    status = str(raw.order_status)
    facts = [fact('线路', route(raw)), fact('签收时间', formatTime(str(raw.signed_at), true)),
      info('车牌', 'dispatch_plate_no'), info('司机', 'dispatch_driver_name'),
      fact('回单', Array.isArray(raw.receipt_image_urls) ? raw.receipt_image_urls.length + ' 张' : '')]
  } else if (key === 'driverQuery') {
    title = str(raw.driver_name)
    const vehicles = Array.isArray(raw.assigned_vehicles) ? rows(raw.assigned_vehicles).map(v => str(v.plate_no)).filter(Boolean) : []
    facts = [fact('承运商', object(raw.carrier).carrier_name || raw.company_name), fact('关联车辆', vehicles.join('、')),
      info('准驾车型', 'license_type'), info('驾照到期', 'license_expire_date')]
  } else if (key === 'repayment') {
    title = str(raw.repayment_no)
    facts = [amount('还款金额', 'amount'), info('还款人', 'applicant_name'), info('还款日期', 'repayment_date'),
      fact('关联借款单', object(raw.loan).loan_no), amount('已收款', 'received_amount'), info('事由', 'reason'),
      info('费用部门', 'expense_department_name'), info('当前处理人', 'current_handler')]
  } else if (key === 'loan' || key === 'reimbursement' || key === 'travel') {
    title = str(raw.loan_no || raw.reimbursement_no || raw.application_no)
    facts = [key === 'loan' ? amount('借款金额', 'loan_amount') : key === 'travel'
      ? amount('申请金额', 'requested_amount') : amount('报销金额', 'total_amount'),
      fact('申请人', raw.applicant_name || raw.applicant_name_snapshot), fact('事由', raw.reason),
      fact('日期', raw.application_date || raw.reimbursement_date), fact('费用部门', raw.expense_department_name || raw.expense_department_name_snapshot),
      info('行程天数', 'estimated_days'), info('当前处理人', 'current_handler'), amount('核准金额', 'approved_amount'),
      info('还款日期', 'repayment_date'), amount('已付款', 'paid_amount'), amount('已还款', 'repaid_amount'), amount('剩余借款', 'remaining_balance'),
      info('关联出差单', 'travel_application_no'), info('关联借款单', 'travel_loan_no'), info('关联运单', 'waybill_nos'),
      amount('冲借款', 'loan_offset_amount'), amount('待付款', 'remaining_amount'), info('预计付款日', 'planned_payment_date')]
  } else if (key === 'customerSettlement' || key === 'carrierSettlement') {
    title = str(raw.statement_no)
    facts = [amount('对账金额', 'statement_amount'), fact('往来单位', raw.customer_name || raw.carrier_name),
      amount('已结算', 'settled_amount'), amount('未结算', 'outstanding_amount'),
      info('起始日期', 'period_start'), info('截止日期', 'period_end'), info('备注', 'remark')]
  } else if (key === 'invoice') {
    title = str(raw.invoice_no || raw.invoice_record_no)
    facts = [amount('价税合计', 'total_amount'), fact('往来单位', raw.counterparty_name || raw.counterparty_name_snapshot),
      info('开票日期', 'issue_date'), amount('不含税金额', 'amount_excluding_tax'), amount('税额', 'tax_amount'), info('发票抬头', 'invoice_title')]
  } else if (key === 'expenses') {
    title = str(raw.cost_no)
    status = str(raw.audit_status)
    facts = [amount('费用金额', 'amount'), fact('运单号', raw.waybill_no_snapshot || raw.waybill_no),
      fact('费用项目', object(raw.expense_item).item_name || raw.expense_item_name), info('司机', 'driver_name_snapshot'),
      info('发生日期', 'occurred_on'), info('备注', 'remark')]
  } else if (key === 'profit') {
    title = str(raw.waybill_no)
    status = str(raw.waybill_status)
    facts = [amount('运单毛利', 'gross_profit'), info('客户', 'customer_name'), amount('应收金额', 'receivable_amount'),
      amount('总成本', 'total_cost_amount'), amount('承运商应付', 'carrier_payable_amount'),
      amount('其他费用', 'other_cost_amount'), fact('线路', route(raw)), info('车牌', 'plate_no'), info('司机', 'driver_name')]
  } else {
    title = str(field(raw, 'document_no') || field(raw, 'receipt_no'))
    facts = [amount('单据金额', key === 'payable' || key === 'receivable' ? 'total_amount' : 'amount'),
      fact('往来单位', field(raw, 'customer_name') || field(raw, 'counterparty_name') || field(raw, 'supplier_name')),
      info('业务日期', 'business_date'), info('组织', 'organization_name'), info('来源单号', 'source_no'),
      amount('可用金额', 'available_amount'), amount('已核销', 'written_off_amount'), amount('未核销', 'remaining_amount'),
      info('申请事由', 'reason'), info('到期日', 'due_date'), info('备注', 'remark')]
  }
  const badge = key === 'driverQuery' && typeof raw.enabled === 'boolean' ? (raw.enabled ? '启用' : '停用') : statuses[status] || ''
  if (!isReport(key) && (!id || !instanceId)) throw new Error('Invalid business record')
  // Retain only workflow identifiers and decision fields. Bank details stay out of list data.
  const context: Row = { id, status }
  for (const name of ['frozen', 'loan_no', 'reimbursement_no', 'planned_payment_date', 'item_count', 'waybill_count',
    'receipt_image_urls', 'attachment_urls', 'basis_urls', 'attachments', 'settlement_status', 'remaining_balance',
    'approved_amount', 'paid_amount', 'is_demo', 'source_type', 'remaining_amount', 'amount', 'received_amount',
    'tenant_id', 'supplier_id', 'customer_id', 'is_credit', 'is_reversal', 'frozen_amount', 'available_amount', 'payment_status']) {
    if (field(raw, name) !== undefined) context[name] = field(raw, name)
  }
  // A fresh approved loan has SQL NULL paid_amount. Missing amounts remain inaccessible.
  if (key === 'loan' && raw.paid_amount === null) context.paid_amount = null
  return {
    id: isReport(key) ? String(index) : id, title: title || workspace(key).title, facts: present(facts), status, badge, instanceId,
    raw: context
  }
}

export function extraFacts(detail: Row) {
  if (Array.isArray(detail.metrics) && Array.isArray(detail.fields)) return approvalFacts(detail)
  const facts = [fact('业务单号', detail.businessNo ?? detail.business_no)]
  if (Array.isArray(detail.warnings)) for (const warning of detail.warnings) facts.push(fact('提示', warning))
  if (Array.isArray(detail.items)) {
    for (const item of rows(detail.items)) {
      const no = str(item.waybill_no_snapshot || item.cost_no_snapshot)
      facts.push(fact(no || '明细', money(item.line_amount ?? item.amount_snapshot) || '—'))
      if (item.adjustment_amount) facts.push(fact('调整金额', money(item.adjustment_amount)))
    }
  }
  if (Array.isArray(detail.expenseLines)) {
    for (const line of rows(detail.expenseLines)) {
      const label = str(object(line.expense).item_name || line.expense_item_name_snapshot || line.expense_item_name) || '费用明细'
      const trip = [line.departure_place, line.destination_place].map(str).filter(Boolean).join(' → ')
      const dates = [line.start_date, line.end_date].map(str).filter(Boolean).join(' 至 ')
      const amount = money(line.requested_amount ?? line.gross_amount ?? line.amount, str(line.currency_code))
      facts.push(fact(label, [trip, dates, str(line.occurred_on), str(line.purpose || line.loan_purpose), amount].filter(Boolean).join(' · ')))
    }
  }
  return present(facts)
}

export function evidence(key: BusinessKey, raw: Row, detail: Row) {
  const paths = key === 'delivery' ? raw.receipt_image_urls : key === 'approval' ? detail.attachments
    : detail.basis_urls ?? raw.attachment_urls ?? raw.basis_urls ?? raw.attachments
  if (!Array.isArray(paths)) return []
  return paths.map(item => str(object(item).url || item)).filter(path => {
    if (!path || path.includes('..') || path.includes('\\')) return false
    if (attachmentPath(path) || path.startsWith(SUPABASE_URL + '/storage/v1/object/public/attachments/')) return true
    return !path.startsWith('/') && !path.includes(':') && !path.includes('?')
  }).map(path => path.startsWith('https://') ? path : receiptUrl(path))
}
