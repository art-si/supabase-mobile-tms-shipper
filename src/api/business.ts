import { ApiError, request } from './supabase'
import { rpc, STAFF_PAGE_SIZE } from './staff/staff'
import { workspace, type BusinessKey } from '@/utils/workspace'
import { canRegisterPayment, testPaymentRecord } from '@/utils/finance/expense'

export type Row = Record<string, unknown>
export type Queue = 'pending' | 'handled' | 'initiated'
export type OrderFilters = { shipping: string; receiving: string; status: string }
export type BusinessQuery = {
  key: BusinessKey; keyword: string; queue: Queue; start: string; end: string; recordId?: string
  orderFilters?: OrderFilters
}
export type Result = { records: Row[]; total: number; summary?: Row }
export function object(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {}
}
export function rows(value: unknown): Row[] {
  if (!Array.isArray(value)) throw new ApiError(502, 'INVALID_LIST')
  return value.map(item => {
    const row = object(item)
    if (!Object.keys(row).length) throw new ApiError(502, 'INVALID_ROW')
    return row
  })
}

const listRpc: Partial<Record<BusinessKey, string>> = {
  reimbursement: 'fms_list_expense_reimbursements_secure',
  customerSettlement: 'tms_list_customer_statements_secure',
  carrierSettlement: 'tms_list_carrier_statements_secure',
  expenses: 'tms_list_waybill_costs_secure',
  invoice: 'tms_list_invoices_secure',
  profit: 'tms_list_waybill_profits_secure',
  driverQuery: 'tms_list_drivers_secure',
  driverCertification: 'tms_list_drivers_secure'
}

export function isReport(key: BusinessKey) {
  return workspace(key).path.startsWith('/tms/business-decision/')
}

// Read through the signed-in user's RLS policies. Fetch one extra row to detect the next page.
export async function read(token: string, table: string, params: Record<string, string | number>) {
  const search = Object.entries(params).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&')
  return rows(await request<unknown>('/rest/v1/' + table + '?' + search, {}, token, 'GET'))
}

async function personalList(token: string, uid: string, query: BusinessQuery, offset: number): Promise<Result> {
  const { key, keyword, queue } = query
  const params: Record<string, string | number> = { limit: STAFF_PAGE_SIZE + 1, offset }
  let table: string
  let search: string
  if (key === 'approval') {
    const users = await read(token, 'sys_user', {
      select: 'id', auth_user_id: 'eq.' + uid, deleted_at: 'is.null', status: 'eq.1', limit: 2
    })
    if (users.length !== 1 || !users[0].id) throw new ApiError(403, '')
    const actor = 'eq.' + users[0].id
    const fields = 'id,business_title,initiator_name_snapshot,current_node_name,started_at,status'
    if (query.recordId) params[queue === 'initiated' ? 'id' : 'instance_id'] = 'eq.' + query.recordId
    if (queue === 'initiated') {
      table = 'wf_instance'
      search = 'business_title'
      Object.assign(params, { select: fields, initiator_user_id: actor, order: 'started_at.desc,id.desc' })
    } else {
      table = 'wf_task'
      search = 'instance.business_title'
      Object.assign(params, {
        select: 'id,node_name,handled_at,comment,due_at,status,instance:wf_instance!wf_task_instance_id_fkey!inner(' + fields + ')',
        assignee_user_id: actor, status: queue === 'pending' ? 'eq.pending' : 'neq.pending',
        order: queue === 'pending' ? 'create_time.desc,id.desc' : 'handled_at.desc,id.desc'
      })
    }
  } else if (key === 'repayment') {
    table = 'fms_travel_repayment'
    params.is_demo = 'eq.false'
    search = 'repayment_no'
    params.select = 'id,repayment_no,applicant_name,repayment_date,expense_department_name,reason,current_handler,status,attachment_urls,approved_amount,amount,received_amount,is_demo,loan:fms_travel_loan(loan_no)'
    params.order = 'repayment_date.desc,create_time.desc,id.desc'
  } else {
    const loan = key === 'loan'
    table = loan ? 'fms_travel_loan' : 'fms_travel_application'
    if (loan) params.is_demo = 'eq.false'
    search = loan ? 'loan_no' : 'application_no'
    params.select = 'id,applicant_name,application_date,expense_department_name,reason,current_handler,status,attachment_urls,approved_amount,' +
      (loan ? 'loan_no,loan_amount,repayment_date,repaid_amount,remaining_balance,paid_amount,is_demo' : 'application_no,requested_amount,estimated_days')
    params.order = 'application_date.desc,create_time.desc,id.desc'
  }
  if (keyword) params[search] = 'ilike.*' + keyword.replace(/[\\%_]/g, '\\$&') + '*'
  const result = await read(token, table, params)
  return { records: result.slice(0, STAFF_PAGE_SIZE), total: offset + result.length }
}

export async function fetchBusiness(token: string, uid: string, query: BusinessQuery, offset: number): Promise<Result> {
  const { key, keyword, start, end } = query
  if (key === 'approval' || key === 'travel' || key === 'loan' || key === 'repayment') return personalList(token, uid, query, offset)
  const page = { p_from: offset, p_to: offset + STAFF_PAGE_SIZE - 1 }
  const pagedQuery = { keyword, size: STAFF_PAGE_SIZE, current: offset / STAFF_PAGE_SIZE + 1 }
  let result: Row
  if (isReport(key)) {
    const params = {
      p_report: workspace(key).path.split('/').pop(), p_start: start, p_end: end,
      p_keyword: keyword || null, p_offset: offset, p_limit: STAFF_PAGE_SIZE
    }
    const [period, year] = await Promise.all([
      rpc<Row>(token, 'tms_management_report', params),
      key === 'monthly' && !offset ? rpc<Row>(token, 'tms_management_report', {
        ...params, p_start: end.slice(0, 4) + '-01-01', p_limit: 1
      }) : undefined
    ])
    result = period
    if (year) {
      const totals = object(year.summary)
      result.summary = { ...object(period.summary), ytd_end: end, ytd_revenue: totals.revenue,
        ytd_cost: totals.reconciled_cost, ytd_profit: totals.reconciled_profit }
    }
  } else if (key === 'contract') {
    result = await rpc(token, 'tms_list_contracts_secure', {
      ...page, p_keyword: keyword || null, p_record_id: query.recordId || null, p_purpose: 'list'
    })
  } else if (key === 'exceptions') {
    const records = await read(token,'tms_order_exception',{
      select:'id,status,exception_type,stage,description,occurred_at,damage_amount,claim_amount,resolution_note,order:tms_order!inner(order_no)',
      order:'created_at.desc,id',offset,limit:STAFF_PAGE_SIZE+1,
      ...(keyword ? { 'order.order_no':'ilike.*' + keyword.replace(/[\\%_*]/g, '\\$&') + '*' } : {})
    })
    return {records:records.slice(0,STAFF_PAGE_SIZE),total:offset+records.length}
  } else if (key === 'serviceCase') {
    const records = await read(token, 'tms_service_case', {
      select: '*', order: 'submitted_at.desc,id', offset, limit: STAFF_PAGE_SIZE + 1,
      ...(keyword ? { or: '(' + ['service_no','title','waybill_no'].map(field =>
        field + '.ilike."%' + keyword.replace(/[\\%_*"]/g, '\\$&') + '%"').join(',') + ')' } : {})
    })
    return { records: records.slice(0, STAFF_PAGE_SIZE), total: offset + records.length }
  } else if (key === 'companyCertification') {
    const records = rows(await rpc(token, 'tms_list_company_certification_secure', { p_tenant_id: null }))
      .filter(row => !keyword || String(row.tenant_name).includes(keyword))
    return { records: records.slice(offset, offset + STAFF_PAGE_SIZE), total: records.length }
  } else if (key === 'blacklist') {
    result = await rpc(token, 'tms_list_driver_blacklist_secure', {
      ...page, p_driver_name: keyword || null, p_phone: null, p_organization_name: null
    })
  } else if (key === 'waybillList' || key === 'orderQuery') {
    const filters = key === 'orderQuery' ? query.orderFilters : undefined
    result = await rpc(token, 'tms_list_orders_secure', {
      ...page, p_scope: 'order_list', p_record_id: query.recordId || null, p_cargo_keyword: keyword || null,
      p_shipping_keyword: filters?.shipping.trim() || null, p_receiving_keyword: filters?.receiving.trim() || null,
      p_order_status: filters?.status || null
    })
  } else if (key === 'pickupAppointment' || key === 'deliveryAppointment') {
    const kind = key === 'pickupAppointment' ? 'pickup' : 'delivery'
    result = await rpc(token, 'tms_list_dispatch_workbench_secure', {
      ...page, p_mode: 'loaded', p_count_only: false, p_filters: keyword ? { cargo_keyword: keyword } : {}
    })
    const tasks = rows(result.records)
    if (tasks.length) {
      const appointments = rows(await rpc(token, 'tms_list_waybill_appointments_secure', {
        p_kind: kind, p_waybill_ids: tasks.map(task => task.id)
      }))
      result.records = tasks.map(task => ({ ...task, appointments: appointments.filter(a =>
        Array.isArray(a.selectedWaybillIds) && a.selectedWaybillIds.includes(task.id)) }))
    }
  } else if (key === 'delivery') {
    result = await rpc(token, 'tms_list_orders_secure', {
      ...page, p_scope: 'delivery_list', p_record_id:query.recordId || null,
      p_order_statuses: ['signed', 'completed'], p_cargo_keyword: keyword || null
    })
  } else if (key === 'paymentRequest' || key === 'payment') {
    result = await rpc(token, 'fms_payable_settlement_list_secure', {
      p_kind: key === 'paymentRequest' ? 'application' : 'payment', p_query: pagedQuery
    })
  } else if (key === 'payable') {
    result = await rpc(token, 'fms_purchase_payable_list_secure', {
      p_kind: 'financial', p_keyword: keyword, p_id: null, p_filters: {}, p_limit: STAFF_PAGE_SIZE, p_offset: offset
    })
  } else if (key === 'receipt' || key === 'refund' || key === 'receivable') {
    result = await rpc(token, 'fms_receivable_workspace_secure', {
      p_kind: key === 'receivable' ? 'financial' : key, p_query: pagedQuery
    })
  } else {
    const name = listRpc[key]
    if (!name) throw new ApiError(403, '')
    result = await rpc(token, name, { ...page, p_keyword: keyword || null })
  }
  if (typeof result.total !== 'number' || !Number.isInteger(result.total) || result.total < 0) throw new ApiError(502, 'INVALID_LIST')
  return { records: rows(result.records ?? result.data), total: result.total, summary: object(result.summary) }
}

export async function fetchDetails(token: string, key: BusinessKey, id: string) {
  if (key === 'approval') {
    const snapshot = object(await rpc(token, 'get_workflow_business_snapshot', { p_instance_id: id }))
    if (!snapshot.title || !Array.isArray(snapshot.fields) || !Array.isArray(snapshot.metrics)) throw new ApiError(502, 'INVALID_SNAPSHOT')
    return snapshot
  }
  if (key === 'contract') {
    const contract = object(await rpc(token, 'tms_get_contract_secure', { p_id: id }))
    if (contract.id !== id) throw new ApiError(404, 'SHIPPER_RECORD_NOT_FOUND')
    return { contract }
  }
  if (key === 'repayment') {
    const expenseLines = await read(token, 'fms_travel_repayment_item', {
      repayment_id: 'eq.' + id, order: 'line_no', select: 'expense_item_name,loan_purpose,amount,base_amount,currency_code'
    })
    return { expenseLines }
  }
  if (key === 'travel' || key === 'loan') {
    const travel = key === 'travel'
    const records = await read(token, travel ? 'fms_travel_itinerary' : 'fms_travel_loan_item', {
      [travel ? 'application_id' : 'loan_id']: 'eq.' + id, order: 'line_no',
      select: travel ? 'departure_place,destination_place,start_date,end_date,requested_amount,expense:tms_expense_item(item_name)'
        : 'purpose,amount,expense:tms_expense_item(item_name)'
    })
    return { expenseLines: records }
  }
  if (key === 'reimbursement') {
    const detail = object(await rpc(token, 'tms_get_expense_reimbursement_secure', { p_id: id }))
    if (detail.id !== id) throw new ApiError(502, 'INVALID_REIMBURSEMENT')
    return { items: detail.items, expenseLines: detail.travel_lines, basis_urls: detail.basis_urls,
      canRegisterPayment: canRegisterPayment(key, detail), tenant_id: detail.tenant_id }
  }
  if (key === 'customerSettlement' || key === 'carrierSettlement') {
    const name = key === 'customerSettlement' ? 'tms_get_customer_statement_secure' : 'tms_get_carrier_statement_secure'
    const detail = object(await rpc(token, name, { p_id: id }))
    if (detail.id !== id) throw new ApiError(502, 'INVALID_STATEMENT')
    return detail
  }
  return {}
}

export type Decision = 'approve' | 'reject' | 'submit'
const workflows: Partial<Record<BusinessKey, string>> = {
  travel: 'fms_travel_application', loan: 'fms_travel_loan', reimbursement: 'tms_expense_reimbursement',
  customerSettlement: 'tms_customer_statement', carrierSettlement: 'tms_carrier_statement',
  invoice: 'tms_invoice', expenses: 'tms_waybill_cost'
}
const documentActions: Partial<Record<BusinessKey, string>> = {
  refund: 'fms_act_receivable_refund_secure',
  paymentRequest: 'fms_act_payable_settlement_secure', payment: 'fms_act_payable_settlement_secure',
  payable: 'fms_act_purchase_payable_secure', receipt: 'fms_act_receipt_secure', receivable: 'fms_act_receivable_document_secure'
}

export function allowedActions(key: BusinessKey, status: string, buttons: string[], frozen: boolean): Decision[] {
  if (frozen) return []
  if (key === 'approval') return status === 'pending' ? ['approve', 'reject'] : []
  const can = (action: string) => buttons.includes(workspace(key).menu + ':' + action)
  const resubmitting = status === 'rejected' && ['travel', 'loan', 'repayment', 'reimbursement'].includes(key)
  if ((status === 'draft' || resubmitting) && (key === 'repayment' || workflows[key] || documentActions[key]) && can('Submit')) return ['submit']
  if (status === 'submitted' && documentActions[key] && can('Approve')) return ['approve']
  return []
}

export function actOnBusiness(token: string, key: BusinessKey, row: Row, title: string, action: Decision, comment: string) {
  if (!row.id) throw new ApiError(400, '')
  if (testPaymentRecord(row)) throw new ApiError(403, '')
  const requestKey = [row.id, action, Date.now().toString(36), Math.random().toString(36).slice(2)].join('-')
  if (key === 'approval' && action !== 'submit') {
    return rpc(token, 'act_workflow_task', {
      p_task_id: row.id, p_action: action, p_comment: comment || null, p_idempotency_key: requestKey
    })
  }
  if (key === 'repayment' && action === 'submit') return rpc(token, 'submit_fms_travel_repayment_secure', { p_id: row.id })
  if (workflows[key] && action === 'submit') {
    const context = key === 'loan' ? { loanNo: row.loan_no } : key === 'reimbursement' ? {
      reimbursementNo: row.reimbursement_no, plannedPaymentDate: row.planned_payment_date,
      itemCount: row.item_count, waybillCount: row.waybill_count
    } : {}
    return rpc(token, 'start_workflow', {
      p_business_type: workflows[key], p_business_id: row.id, p_business_title: workspace(key).title + ' ' + title,
      p_context: context, p_idempotency_key: requestKey
    })
  }
  const name = documentActions[key]
  if (!name || action === 'reject') throw new ApiError(403, '')
  return rpc(token, name, key === 'receipt' || key === 'refund' || key === 'receivable'
    ? { p_id: row.id, p_action: action }
    : { p_ids: [row.id], p_action: action, p_reason: '', ...(key === 'payable' ? { p_amount: null } : {}) })
}
