import { readField as field, readScalarText as str } from '@mobile-core/api-values'
import { isRecordId } from '@mobile-core/record-id'
import { formatCnyAmount } from '@mobile-core/money'
import { approvalFacts } from '../finance/approval-facts'
import { object, rows, isReport, type Row, type BusinessQuery } from '@/api/business'
import { SUPABASE_URL, receiptUrl } from '@/api/supabase'
import { attachmentPath } from '@/api/attachments'
import { formatTime } from '@/utils/orders'
import { workspace, type BusinessKey } from '@/utils/workspace'
import { certificationName } from '../records/company-certification'

export interface Fact { label: string; value: string }
export interface Entry {
  id: string; title: string; status: string; badge: string; facts: Fact[]; instanceId: string
  raw: Row
  reportLinks?: ReportLink[]
}

const statuses: Record<string, string> = {
  active: '已列入', released: '已解除', legacy: '历史记录', replied: '已回复', confirming: '待确认',
  unbooked: '待预约', pending_load: '待配载', pending_pickup: '待提货', partially_signed: '部分签收',
  draft: '草稿', pending: '待审批', running: '审批中', submitted: '已提交', pending_review: '待审核',
  approved: '已通过', rejected: '已驳回', withdrawn: '已撤回', cancelled: '已取消', voided: '已作废',
  paid: '已付款', partially_paid: '部分付款', confirmed: '已确认', settled: '已结清', partially_settled: '部分结算',
  issued: '已开票', certified: '已认证', signed: '已签收', completed: '已完成', closed: '已关闭',
  received: '已收款', partially_received: '部分收款', collected: '已收款', partially_collected: '部分收款', pending_payment: '待付款',
  awaiting_payment: '待付款', awaiting_collection: '待收款', pending_approval: '审批中', unpaid: '未付款', unsettled: '未结算',
  transporting: '运输中', accepted: '已接单', loading: '装货中', unloading: '待签收', pending_order: '待接单'
}

export { str }
function money(value: unknown, currency = '') {
  const raw = str(value)
  if (!raw || !Number.isFinite(Number(raw))) return ''
  return currency && currency !== 'CNY' ? currency + ' ' + Number(raw).toFixed(2) : formatCnyAmount(raw)
}
function fact(label: string, value: unknown) { return { label, value: str(value) } }
function present(items: Fact[]) { return items.filter(item => item.value) }
function route(row: Row) { return [str(row.origin_station), str(row.destination_station)].filter(Boolean).join(' → ') }

export function reportFacts(key: BusinessKey, r: Row, summary = false) {
  const currency = str(r.currency)
  const amount = (value: unknown, code = '') => value === '***' ? '***' : money(value, code)
  // A null sum can mean either an empty range or orders still awaiting reconciliation.
  const reconciled = (value: unknown, count: unknown) =>
    value === null && !(summary && str(count) === '0') ? '待核算' : amount(value)
  if (key === 'tracking') {
    const mixed = Number(r.currency_count) > 1
    const balance = (value: unknown) => mixed ? '' : amount(value, currency)
    return present([
      fact('金额汇总', mixed ? '多币种，不合计' : ''),
      fact('未核销余额', balance(r.amount)), fact('逾期金额', balance(r.overdue_amount)),
      fact('最长逾期天数', r.oldest_days), fact('应收单数', r.count),
      fact('客户', r.customer), fact('币种', mixed ? '' : currency), fact('应收金额', balance(r.total_amount)),
      fact('开票金额', balance(r.invoiced_amount)), fact('净回款', balance(r.received_amount)),
      fact('其他核销', balance(r.other_applied_amount)), fact('到期日', r.due_date), fact('逾期天数', r.days),
      fact('收款条件', r.payment_term), fact('约定账期（天）', summary ? '' : str(r.payment_term_days) || '未约定'),
      fact('风险等级', summary ? '' : str(r.risk_level) || '未评级'),
      fact('业务日期', r.period), fact('订单号', r.order_no), fact('运单号', r.waybill_no),
      fact('单据类型', r.document_type), fact('催收记录', r.collection_record)
    ])
  }
  if (key === 'risk') {
    if (summary) return present([fact('风险事项', r.count)])
    const source = r.exception_source === 'manual' ? '人工运输工单'
      : r.exception_source === 'receipt' ? '回单异常工单'
      : r.exception_source === '***' || r.exception_id === '***' ? '***'
      : str(r.exception_id) ? '业务记录' : '系统提示'
    const timeLabel = r.risk_type === '应收逾期' ? '到期日' : r.exception_source === 'receipt' ? '上报时间'
      : source === '系统提示' ? '提示时间' : '发生时间'
    return present([
      fact('风险等级', str(r.risk_level) || '未评级'), fact('风险说明', r.description),
      fact('事项来源', source), fact('分级依据', r.risk_basis),
      fact('订单号', r.order_no), fact('车牌', r.plate), fact('司机', r.driver), fact('客户', r.customer),
      fact('风险金额', amount(r.risk_amount, currency)), fact('预计损失', amount(r.estimated_loss, currency)),
      fact('币种', currency), fact('跟进人', r.responsible), fact('处理状态', r.status),
      fact('处理措施', r.actions), fact(timeLabel, r.occurred)
    ])
  }
  const counts: Partial<Record<BusinessKey, string>> = {
    monthly: '统计月份', vehicleProfit: '车辆数', routeProfit: '线路数', productivity: '司机数',
    orderProfit: '订单数', customerProfit: '客户数'
  }
  const pay = (value: unknown) => amount(value, str(r.payroll_currency))
  return present([
    fact('营收', amount(r.revenue)), fact('核算毛利', reconciled(r.reconciled_profit, r.count)),
    fact('核算成本', reconciled(r.reconciled_cost, r.count)), fact(summary ? counts[key] || '统计数量' : '订单数', r.count),
    fact('订单总数', summary && key !== 'orderProfit' ? r.orders : ''),
    fact('缺核算依据', r.reconciliation_pending), fact('核算状态', r.reconciliation_status),
    fact('年累计截至', r.ytd_end), fact('年累计营收', amount(r.ytd_revenue)),
    fact('年累计成本', reconciled(r.ytd_cost, r.ytd_count)), fact('年累计毛利', reconciled(r.ytd_profit, r.ytd_count)),
    fact('客户', r.customer), fact('车牌', r.plate), fact('司机', r.driver), fact('线路', r.route),
    fact('运量（吨）', r.weight_tons), fact('方量（m³）', r.volume), fact('待归集订单', r.undispatched),
    fact('已归集成本', amount(r.cost)), fact('已归集毛利', amount(r.profit)), fact('已归集毛利率（%）', r.margin),
    fact('单位收入（元/吨）', amount(r.unit_revenue)), fact('已归集单位成本（元/吨）', amount(r.unit_cost)),
    fact('里程（公里）', r.total_mileage), fact('重驶里程（公里）', r.loaded_mileage), fact('空驶里程（公里）', r.empty_mileage),
    fact('空驶率（%）', r.empty_rate), fact('耗油量（升）', r.consumed_fuel_liters), fact('百公里油耗（升）', r.fuel_per_100km),
    fact('油费', amount(r.fuel_cost)), fact('路费', amount(r.toll_cost)), fact('维修保养', amount(r.vehicle_maintenance_cost)),
    fact('违章罚款', amount(r.traffic_fine_cost)), fact('期间保险摊销', amount(r.insurance_period_cost)),
    fact('已入账折旧', amount(r.depreciation_posted)), fact('折旧入账月份', r.depreciation_months),
    fact('出勤（天）', r.attendance_days), fact('待处理考勤（天）', r.attendance_pending_days),
    fact('考勤记录日期数', r.attendance_recorded_days), fact('运输周转量（吨公里）', r.tonne_km),
    fact('已审核薪酬月份', r.payroll_months), fact('薪酬币种', r.payroll_currency),
    fact('应发工资', pay(r.payroll_gross)), fact('提成（含在应发内）', pay(r.payroll_commission)),
    fact('违章扣款', pay(r.payroll_traffic_deductions)), fact('事故扣款', pay(r.payroll_accident_deductions)),
    fact('薪酬扣减', pay(r.payroll_deductions)), fact('雇主承担费用', pay(r.payroll_employer)), fact('实发工资', pay(r.payroll_net)),
    fact('分摊薪酬', amount(r.allocated_payroll)), fact('薪酬分摊依据', r.allocation_basis),
    fact('含薪酬成本', amount(r.cost_with_payroll)), fact('含薪酬毛利', amount(r.profit_after_payroll)),
    fact('分摊保险', amount(r.allocated_insurance)), fact('保险分摊依据', r.insurance_allocation_basis),
    fact('分摊折旧', amount(r.allocated_depreciation)), fact('折旧分摊依据', r.depreciation_allocation_basis),
    fact('客户等级', r.customer_level), fact('货损赔付', amount(r.damage)), fact('投诉次数', r.complaints),
    fact('期间应收约定账期', r.payment_term_range), fact('应收未核销余额', amount(r.receivable_balance, str(r.receivable_currency))),
    fact('期间应收逾期金额', key === 'customerProfit' ? amount(r.overdue_amount, str(r.receivable_currency)) : ''),
    fact('客户策略', r.customer_strategy), fact('改善措施', r.customer_improvement)
  ])
}


type ReportLink = { target: BusinessKey; url: string }
function reportLinks({ key, start, end, keyword }: BusinessQuery, row: Row) {
  const links: ReportLink[] = []
  function related(target: BusinessKey, label: string) {
    if (!label || label === '未关联' || label === '***') return
    links.push({ target, url: '/pages/business/index?key=' + target + '&start=' + start +
      '&end=' + end + '&keyword=' + encodeURIComponent(label) })
  }
  const label = str(row.label)
  if (key === 'monthly' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(label)) {
    const [year, month] = label.split('-').map(Number)
    const first = label + '-01'
    const last = label + '-' + new Date(year, month, 0).getDate()
    if (start < first) start = first
    if (end > last) end = last
    if (start <= end) links.push({ target: 'customerProfit', url: '/pages/business/index?key=customerProfit&start=' + start +
      '&end=' + end + '&keyword=' + encodeURIComponent(keyword) })
  } else if (['vehicleProfit', 'routeProfit', 'productivity', 'customerProfit'].includes(key)) {
    related('orderProfit', label)
  } else if (key === 'orderProfit' || key === 'risk' || key === 'tracking') {
    const id = str(row.order_id)
    if (isRecordId(id) && str(row.order_no) !== '***')
      links.push({ target: 'orderQuery', url: '/pages/business/index?key=orderQuery&id=' + id })
    if (key !== 'orderProfit') return links
    if (!/[、,，]/.test(str(row.plate))) related('vehicleProfit', str(row.plate))
    if (!/[、,，]/.test(str(row.driver))) related('productivity', str(row.driver))
  }
  return links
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
    title = str(raw.statement || raw.label || raw.risk_type)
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
  } else if (key === 'exceptions') {
    const types:Record<string,string> = {delay:'延误',damage:'货损',lost:'丢失',detained:'扣押'}
    const steps:Record<string,string> = {pickup:'提货',transit:'在途',delivery:'送货'}
    title = str(object(raw.order).order_no)
    facts = [fact('异常类型',types[str(raw.exception_type)] || '其他'),info('异常描述','description'),
      fact('发生时间',formatTime(str(raw.occurred_at),true)),fact('环节',steps[str(raw.stage)]),
      amount('货损金额','damage_amount'),amount('理赔金额','claim_amount'),info('解决说明','resolution_note')]
  } else if (key === 'serviceCase') {
    title = str(raw.title)
    facts = [info('服务单号', 'service_no'), fact('类型', raw.service_type === 'complaint' ? '投诉' : '咨询'),
      info('运单号', 'waybill_no'), info('内容', 'content'), info('联系人', 'contact_name'), info('电话', 'contact_phone'),
      fact('提交时间', formatTime(str(raw.submitted_at), true)), info('备注', 'remark')]
  } else if (key === 'blacklist') {
    title = str(raw.driver_name)
    facts = [info('列入原因', 'reason'), fact('列入时间', formatTime(str(raw.blacklisted_at), true)),
      info('所属企业', 'organization_name'), info('车牌', 'plate_no'), info('备注', 'remark'),
      fact('解除时间', raw.released_at && formatTime(str(raw.released_at), true))]
  } else if (key === 'companyCertification') {
    title = certificationName(str(raw.section))
    facts = [info('所属企业', 'tenant_name'), fact('提交时间', formatTime(str(raw.submitted_at), true)),
      fact('审核时间', raw.reviewed_at && formatTime(str(raw.reviewed_at), true)), info('审核意见', 'review_note')]
  } else if (key === 'pickupAppointment' || key === 'deliveryAppointment') {
    title = str(raw.waybill_no || raw.order_no)
    const appointments = rows(raw.appointments)
    status = !appointments.length ? 'unbooked' : appointments.every(a => a.status === 'completed') ? 'completed'
      : appointments.some(a => a.status === 'confirming') ? 'confirming' : 'confirmed'
    facts = [fact('线路', route(raw)), fact('车辆', [raw.dispatch_plate_no, raw.dispatch_driver_name].filter(Boolean).join(' · ')),
      fact('预约记录', appointments.length + ' 条')]
  } else if (key === 'waybillList' || key === 'orderQuery') {
    title = str(raw.order_no)
    status = str(raw.order_status)
    facts = [fact('线路', route(raw)), fact('车辆', [raw.dispatch_plate_no, raw.dispatch_driver_name].filter(Boolean).join(' · ')),
      info('发货方', 'shipping_contact_name'), info('发货地址', 'shipping_address_detail'),
      info('收货方', 'receiving_contact_name'), info('收货地址', 'receiving_address_detail'),
      info('中转站', 'transfer_station'), info('货物数量', 'cargo_quantity_total'), amount('运费', 'transport_fee'),
      amount('费用合计', 'total_fee'), info('备注', 'order_remark'),
      ...[ ['开单时间', 'create_time'], ['派车时间', 'dispatched_at'], ['司机接单', 'driver_waybill_accepted_at'],
        ['装货完成', 'driver_waybill_loaded_at'], ['实际发车', 'driver_waybill_departed_at'], ['卸货完成', 'driver_waybill_unloaded_at'], ['计划发车', 'planned_departure_time'],
        ['计划到达', 'planned_arrival_time'], ['签收时间', 'signed_at'] ].map(([label, name]) =>
          fact(label, raw[name] && formatTime(str(raw[name]), true))),
      ...(Array.isArray(raw.cargo_items) ? rows(raw.cargo_items).map((line, i) => fact('货物 ' + (i + 1),
        [line.cargo_name, str(line.quantity) + str(line.unit)].filter(Boolean).join(' · '))) : [])]
  } else if (key === 'delivery') {
    title = str(raw.order_no)
    status = str(raw.order_status)
    facts = [fact('线路', route(raw)), fact('签收时间', formatTime(str(raw.signed_at), true)),
      info('车牌', 'dispatch_plate_no'), info('司机', 'dispatch_driver_name'),
      fact('回单', Array.isArray(raw.receipt_image_urls) ? raw.receipt_image_urls.length + ' 张' : '')]
  } else if (key === 'contract') {
    title = str(field(raw, 'contract_name') || field(raw, 'contract_no'))
    status = str(field(raw, 'lifecycle_status'))
    facts = [info('合同编号', 'contract_no'), info('生效日期', 'effective_date'), info('到期日期', 'expiry_date')]
  } else if (key === 'driverQuery' || key === 'driverCertification') {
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
    facts = [amount('对账金额', 'statement_amount'), fact('往来单位',
      raw.customer_name || raw.customer_name_snapshot || raw.carrier_name || raw.carrier_name_snapshot),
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
    title = str(field(raw, 'document_no') || field(raw, 'receipt_no') || field(raw, 'refund_no'))
    facts = [amount('单据金额', key === 'payable' || key === 'receivable' ? 'total_amount' : 'amount'),
      fact('往来单位', field(raw, 'customer_name') || field(raw, 'counterparty_name') || field(raw, 'supplier_name')),
      info('业务日期', 'business_date'), info('组织', 'organization_name'), info('来源单号', 'source_no'),
      amount('可用金额', 'available_amount'), amount('已核销', 'written_off_amount'), amount('未核销', 'remaining_amount'),
      amount('可退余额', 'refundable_amount'),
      fact('退款付款申请', statuses[str(field(raw, 'payment_request_status'))]),
      info('申请事由', 'reason'), info('到期日', 'due_date'), info(key === 'refund' ? '退款原因' : '备注', 'remark')]
  }
  const badge = isReport(key) && typeof raw.reconciled_profit === 'number'
    ? raw.reconciled_profit < 0 ? '亏损' : raw.reconciled_profit > 0 ? '盈利' : '保本'
    : key === 'driverCertification' ? raw.driver_ownership === 'self' && !raw.carrier_id ? '自营'
      : [raw.identity_auth_status,raw.license_auth_status,raw.qualification_auth_status].every(s => s === 'verified') ? '三证已核验' : '待核验'
    : key === 'driverQuery' && typeof raw.enabled === 'boolean' ? (raw.enabled ? '启用' : '停用')
    : key === 'exceptions' ? ({pending:'待处理',in_progress:'处理中',resolved:'已解决',closed:'已结案'} as Record<string,string>)[status] || ''
    : key === 'serviceCase' && status === 'pending' ? '待回复' : statuses[status] || ''
  if (!isReport(key) && (!id || !instanceId)) throw new Error('Invalid business record')
  // Retain only workflow identifiers and decision fields. Bank details stay out of list data.
  const context: Row = { id, status }
  if (key === 'waybillList') {
    context.canLocate = object(raw.field_access).routeCoordinates === 'edit'
    for (const key of ['shipping_longitude','shipping_latitude','receiving_longitude','receiving_latitude']) context[key] = raw[key]
  }
  if (key === 'companyCertification') context.section = raw.section
  if (key === 'pickupAppointment' || key === 'deliveryAppointment') context.appointments = raw.appointments
  if (key === 'delivery') {
    context.signed_at = raw.signed_at
    context.signed_cod_amount = raw.signed_cod_amount
  }
  for (const name of ['frozen', 'loan_no', 'reimbursement_no', 'planned_payment_date', 'item_count', 'waybill_count',
    'receipt_image_urls', 'attachment_urls', 'basis_urls', 'attachments', 'settlement_status', 'remaining_balance',
    'approved_amount', 'paid_amount', 'is_demo', 'source_type', 'remaining_amount', 'amount', 'received_amount',
    'payment_request_id', 'payment_request_status', 'refundable_amount', 'currency_code',
    'tenant_id', 'supplier_id', 'customer_id', 'is_credit', 'is_reversal', 'frozen_amount', 'available_amount', 'payment_status']) {
    if (field(raw, name) !== undefined) context[name] = field(raw, name)
  }
  // A fresh approved loan has SQL NULL paid_amount. Missing amounts remain inaccessible.
  if (key === 'loan' && raw.paid_amount === null) context.paid_amount = null
  return {
    id: isReport(key) ? String(index) : id, title: title || workspace(key).title, facts: present(facts), status, badge, instanceId,
    reportLinks: isReport(key) ? reportLinks(query, raw) : undefined, raw: context
  }
}

export function extraFacts(detail: Row) {
  if (Array.isArray(detail.metrics) && Array.isArray(detail.fields)) return approvalFacts(detail)
  if (detail.contract) {
    const contract = object(detail.contract)
    const facts = [
      fact('运输线路', field(contract, 'transport_route')), fact('发货方', field(contract, 'shipper_name')),
      fact('收货方', field(contract, 'consignee_name')), fact('付款方', field(contract, 'payer_name')),
      fact('约定运输量', field(contract, 'agreed_transport_quantity')), fact('合同金额', money(field(contract, 'contract_amount'))),
      fact('运输要求', field(contract, 'special_transport_requirements')), fact('合同说明', field(contract, 'contract_description'))
    ]
    const lines = field(contract, 'transport_details')
    if (Array.isArray(lines)) for (const item of rows(lines)) {
      const cargo = str(field(item, 'cargo_description'))
      if (cargo) facts.push(fact(cargo, [str(field(item, 'contract_quantity')), str(item.unit)].filter(Boolean).join(' ')))
    }
    return present(facts)
  }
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
  return attachmentImages(paths)
}

export function attachmentImages(paths: unknown) {
  if (!Array.isArray(paths)) return []
  return paths.map(item => str(object(item).url || item)).filter(path => {
    if (!path || path.includes('..') || path.includes('\\')) return false
    if (attachmentPath(path) || path.startsWith(SUPABASE_URL + '/storage/v1/object/public/attachments/')) return true
    return !path.startsWith('/') && !path.includes(':') && !path.includes('?')
  }).map(path => path.startsWith('https://') ? path : receiptUrl(path))
}
