import type { Row } from '@/api/business'

export const stops = [
  { key:'shipping_longitude', name:'装货经度', limit:180 }, { key:'shipping_latitude', name:'装货纬度', limit:90 },
  { key:'receiving_longitude', name:'卸货经度', limit:180 }, { key:'receiving_latitude', name:'卸货纬度', limit:90 }
] as const
export function stopCoordinates(values:Record<string,string>) {
  const payload:Record<string,number> = {}
  for (const {key,limit} of stops) {
    const v = values[key]?.trim()
    if (!v || !/^-?\d+(?:\.\d+)?$/.test(v) || Math.abs(Number(v))>limit) return
    payload[key] = Number(v)
  }
  return payload
}

export type Appointment = {
  id:string; appointmentNo:string; status:string; anchorWaybillId:string; selectedWaybillIds:string[]
  driverName:string; driverPhone:string; plateNo:string; scheduledAt:string; remark?:string
  loadCapacityTon?:number; vehicleLengthM?:number; arrivalPlateNo?:string; dockName?:string
  arrivedAt?:string; loadingStartedAt?:string; loadingFinishedAt?:string; departedAt?:string
}
export const appointmentLabels: Record<string,string> = {confirming:'待确认',confirmed:'已确认',completed:'已完结'}
export function appointmentAction(record:Appointment, action:string) {
  if (record.status === 'completed') return false
  if (action === 'Confirm') return record.status === 'confirming'
  if (action === 'Complete') return record.status === 'confirmed' && !!record.arrivedAt
  return action === 'Arrival' || action === 'Edit' || action === 'Delete'
}
export function appointmentPayload(kind:string, id:string, appointment:Appointment|undefined, draft:Record<string,string>, time:string) {
  const phone = draft.phone?.trim() || ''
  if (!draft.driver?.trim() || !draft.plate?.trim() || !time) return
  if (!/^\+?[0-9() -]{6,24}$/.test(phone) || phone.replace(/\D/g, '').length < 6) return
  return {id:appointment?.id, kind, anchor_waybill_id:appointment?.anchorWaybillId || id,
    selected_waybill_ids:appointment?.selectedWaybillIds || [id], driver_name:draft.driver.trim(), driver_phone:phone,
    plate_no:draft.plate.trim(), scheduled_at:time, remark:draft.note?.trim() || '',
    load_capacity_ton:appointment?.loadCapacityTon ?? null, vehicle_length_m:appointment?.vehicleLengthM ?? null}
}
export function arrivalPayload(kind:string, appointment:Appointment, draft:Record<string,string>, time:string) {
  if (!time || kind === 'delivery' && !draft.dock?.trim()) return
  return {arrival_plate_no:draft.plate?.trim() || appointment.plateNo, arrived_at:time, dock_name:draft.dock?.trim() || '',
    loading_started_at:appointment.loadingStartedAt || null, loading_finished_at:appointment.loadingFinishedAt || null,
    departed_at:appointment.departedAt || null}
}

export function servicePayload(tenant:string, draft:Record<string,string>, attachments:string[]) {
  if (!tenant || !draft.title?.trim() || !draft.contact?.trim() || !/^1[3-9]\d{9}$/.test(draft.phone || '') ||
    !draft.note?.trim() || !['complaint','consultation'].includes(draft.kind) || draft.kind==='complaint' && !draft.category) return
  return {tenant_id:tenant, organization_name:'', service_no:'', status:'pending', title:draft.title.trim(), service_type:draft.kind,
    complaint_types:draft.kind === 'complaint' ? [draft.category] : [], contact_name:draft.contact.trim(),
    contact_phone:draft.phone, content:draft.note.trim(), waybill_id:draft.related || null, attachments}
}

export function archivePayload(id:string, raw:Row, amount:string, urls:string[]) {
  if (!urls.length || urls.length>9 || !/^\d{1,12}(?:\.\d{1,2})?$/.test(amount)) return
  return { p_order_id:id, p_signed_cod_amount:Number(amount), p_signed_at:raw.signed_at || null, p_receipt_image_urls:urls }
}
