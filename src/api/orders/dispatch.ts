import { rpc, STAFF_PAGE_SIZE } from '../staff/staff'
import type { Operator, Resource, dispatchPlan } from '@/utils/order/dispatch'

export type CandidateKind = 'carrier' | 'vehicle' | 'self_driver' | 'carrier_driver' | 'carrier_vehicle' | 'individual_driver' | 'individual_vehicle'
export function candidateKind(mode: Operator | '', field: 'vehicle' | 'driver'): CandidateKind {
  if (field === 'vehicle') return mode === 'carrier' ? 'carrier_vehicle' : mode === 'individual_driver' ? 'individual_vehicle' : 'vehicle'
  return mode === 'carrier' ? 'carrier_driver' : mode === 'individual_driver' ? 'individual_driver' : 'self_driver'
}

export function candidates(token: string, tenant: string, kind: CandidateKind, term: string, offset: number) {
  return rpc<{ records: Resource[]; total: number }>(token, 'tms_list_dispatch_candidates_secure', {
    p_kind: kind, p_tenant_id: tenant, p_keyword: term.trim() || null, p_from: offset, p_to: offset + STAFF_PAGE_SIZE - 1
  })
}

export interface ExecutionSource {
  id: string
  order_no?: string
  customer_name?: string
  quantity?: number
  signed_quantity?: number
  exception_quantity?: number
  exception_note?: string
  signed_at?: string
}

export function executionSources(token: string, id: string) {
  return rpc<ExecutionSource[]>(token, 'tms_get_execution_sources_secure', { p_waybill_id: id })
}

export interface ExecutionRecord {
  departure_time?: string
  signed_at?: string
  signer_name?: string
  return_time?: string
  receipt_urls?: string[]
  signature_urls?: string[]
}

export function executionRecord(token: string, id: string) {
  return rpc<{ execution?: ExecutionRecord } | null>(token, 'tms_get_waybill_detail_secure', { p_waybill_id: id })
}

export async function receivingAddresses(token: string, customer: string, tenant: string) {
  const rows = await rpc<{ id: string; customer_id?: string; region?: string; address_detail?: string; contact_name?: string }[]>(token,
    'tms_list_customer_address_options_secure', { p_customer_id: customer, p_tenant_id: tenant, p_address_type: 'receiving' })
  // The address book also returns unassigned addresses. Execution allocations require an exact customer.
  return rows.filter(row => row.customer_id === customer)
}

export function carrierAccounts(token: string, carrier: string) {
  return rpc<{ id: string; invoice_title: string; bank_name?: string; is_default?: boolean }[]>(token,
    'tms_list_carrier_billing_accounts_for_dispatch_secure', { p_carrier_id: carrier })
}

export interface DispatchWarning { subject_label?: string; message: string; execution_index?: number }
export function advisories(token: string, order: string, vehicle: string | null, driver: string | null) {
  return rpc<DispatchWarning[]>(token, 'tms_check_dispatch_advisories_secure', {
    p_order_id: order, p_vehicle_id: vehicle, p_driver_id: driver
  })
}

export function submitDispatch(token: string, plan: ReturnType<typeof dispatchPlan>) {
  return rpc<{ waybill_ids: string[]; waybill_nos: string[]; warnings?: DispatchWarning[] }>(token,
    'tms_create_dispatch_plan_secure', { p_plan: plan })
}

