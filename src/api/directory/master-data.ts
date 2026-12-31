import { readWebDictionary } from '@mobile-core/web-dictionary'
import type { DeleteReference } from '@mobile-core/master-data-delete'
import { object, read, rows, type Row } from '../business'
import { rpc, STAFF_PAGE_SIZE } from '../staff/staff'
import { ApiError, request } from '../supabase'
import { addressLabel, addressOptionLabel, codedOption, recordSummary, recordTitle, valueText, type Field, type Lookup, type MasterKind, type MasterOption } from '@/utils/records/master-data'

const listNames = {
  address: 'tms_list_customer_addresses_secure', driver: 'tms_list_drivers_secure', route: 'tms_list_favorite_routes_secure',
  vehicle: 'vms_list_vehicle_archives_secure', trailer: 'vms_list_trailers_secure'
}
const masterTables = { cargo: 'mdm_cargo', address: 'mdm_customer_address', route: 'tms_favorite_route', driver: 'mdm_driver', vehicle: 'mdm_vehicle', trailer: 'vehicle_trailer' }
function searchFilter(fields: string[], term: string) {
  const escaped = term.replace(/[\\%_*"]/g, character => '\\' + character)
  return '(' + fields.map(field => field + '.ilike."%' + escaped + '%"').join(',') + ')'
}
function checkedPage(result: Row) {
  if (!Number.isSafeInteger(result.total) || Number(result.total) < 0) throw new ApiError(502, 'INVALID_LIST')
  return { records: rows(result.records), total: Number(result.total) }
}
async function masterPage(token: string, kind: MasterKind, keyword: string, from: number, id = '') {
  if (kind === 'cargo') {
    const params: Record<string,string | number> = { select: '*', order: 'create_time.desc,id', offset: from, limit: STAFF_PAGE_SIZE + 1 }
    if (id) params.id = 'eq.' + id
    if (keyword) params.or = searchFilter(['cargo_name', 'cargo_code', 'spec_model', 'remark'], keyword)
    const list = await read(token, masterTables.cargo, params)
    return { records: list.slice(0, STAFF_PAGE_SIZE), total: from + list.length }
  }
  const page = { p_from: from, p_to: from + STAFF_PAGE_SIZE - 1 }
  const query = kind === 'trailer' || kind === 'vehicle' ? { p_plate_no: keyword || null }
    : { p_keyword: keyword || null }
  const params = kind === 'route' ? { p_tenant_id: null, p_customer_id: null, p_enabled: null, p_record_id: id || null }
    : id ? { p_record_id: id } : {}
  return checkedPage(await rpc(token, listNames[kind], { ...page, ...query, ...params }))
}
export async function listMaster(token: string, kind: MasterKind, keyword: string, from: number) {
  const page = await masterPage(token, kind, keyword, from)
  return { total: page.total, records: page.records.map(row => ({
    id: valueText(row.id), title: recordTitle(kind, row), summary: recordSummary(kind, row).map(valueText).filter(Boolean).join(' · '),
    state: typeof row.enabled === 'boolean' ? (row.enabled ? '启用' : '停用') : ''
  })) }
}
export async function getMaster(token: string, kind: MasterKind, id: string) {
  const details = { driver: 'tms_get_driver_secure', vehicle: 'vms_get_vehicle_archive_secure', trailer: 'vms_get_trailer_secure' }
  const row = kind === 'driver' || kind === 'vehicle' || kind === 'trailer' ? object(await rpc(token, details[kind], { p_id: id }))
    : (await masterPage(token, kind, '', 0, id)).records[0]
  if (row?.id !== id) throw new ApiError(404, 'SHIPPER_RECORD_NOT_FOUND')
  if (kind === 'route' && Array.isArray(row.waypoint_station_ids) && row.waypoint_station_ids.length) {
    const ids = row.waypoint_station_ids.map(valueText)
    if (ids.length > 3 || ids.some(key => !/^[\da-f-]{36}$/i.test(key))) throw new ApiError(502,'INVALID_ROUTE')
    const stations = await read(token, 'mdm_station', { select:'id,station_name', tenant_id:'eq.' + row.tenant_id, id:'in.(' + ids.join(',') + ')' })
    row.waypoints = ids.map((key,i) => ({id:key, name: valueText(stations.find(s => s.id === key)?.station_name) || '途经站 ' + (i+1)}))
  }
  return row
}

export async function masterDictionary(token: string, field: Field, original: string): Promise<MasterOption[]> {
  if (!field.dict) return field.choices || []
  const reader = (path: string) => request<unknown>(path, {}, token, 'GET')
  const options: MasterOption[] = await readWebDictionary(reader, field.dict)
  if (original && !options.some(row => row.id === original)) {
    const prior = await readWebDictionary(reader, field.dict, { historicalValue: original })
    options.push({ id: original, name: (prior[0]?.name || original) + '（已停用）', disabled: true })
  }
  const constrained = field.dict === 'tmsAddressType' ? ['shipping', 'receiving'] : field.dict === 'vehiclePlateColor' ? ['yellow','blue'] : undefined
  return constrained ? options.filter(row => constrained.includes(row.id)) : options
}
export interface LookupScope { tenant: string; kind?: MasterKind; ownership?: string; carrier?: string; recordId?: string }
export async function masterLookup(token: string, source: Lookup, scope: LookupScope, keyword: string, from: number, after?: MasterOption) {
  const page = { p_from: from, p_to: from + STAFF_PAGE_SIZE - 1 }
  let result: Row[]
  let total: number
  if (source === 'blacklistDriver' || source === 'serviceWaybill') {
    const driver = source === 'blacklistDriver'
    const options = checkedPage(await rpc(token, driver ? 'tms_list_blacklist_driver_candidates_secure'
      : 'tms_list_service_case_waybill_options_secure', {
        ...page, p_keyword: keyword || null, ...(driver ? {} : { p_tenant_id: scope.tenant, p_record_id: null })
      }))
    return { total: options.total, records: options.records.map(row => lookupOption(source, row)) }
  }
  if (source === 'carrier' || source === 'driver') {
    if (from && !after) throw new ApiError(409, 'MISSING_OPTION_CURSOR')
    const options = await rpc<MasterOption[]>(token, 'tms_mobile_list_master_options_secure', {
      p_source: source, p_context: scope.kind, p_tenant_id: scope.tenant, p_record_id: scope.recordId || null,
      p_ownership: scope.ownership || null, p_carrier_id: scope.carrier || null, p_keyword: keyword || null,
      p_after_name: after?.name ?? null, p_after_id: after?.id ?? null, p_limit: STAFF_PAGE_SIZE + 1
    })
    return { records: options.slice(0, STAFF_PAGE_SIZE), total: from + options.length }
  } else if (source === 'material' || source === 'waypoint') {
    result = source === 'waypoint' ? await read(token, 'mdm_station', {
      select:'id,station_name,station_code,roles:tms_station_role!inner(role_type)', 'roles.role_type':'eq.transfer', enabled:'eq.true', tenant_id:'eq.' + scope.tenant,
      order:'sort,station_code,id', offset:from, limit:STAFF_PAGE_SIZE+1, ...(keyword ? {or:searchFilter(['station_name','station_code'],keyword)} : {})
    }) : await read(token, 'mdm_material', { select: 'id,material_name,material_code', tenant_id: 'eq.' + scope.tenant, status: 'eq.enabled',
      order: 'material_code,id', offset: from, limit: STAFF_PAGE_SIZE + 1,
      ...(keyword ? { or: searchFilter(['material_name','material_code'], keyword) } : {}) })
    total = from + result.length
    result = result.slice(0, STAFF_PAGE_SIZE)
  } else if (source === 'customer' || source === 'tractor') {
    const data = source === 'customer' ? await request<Row>('/rest/v1/rpc/tms_list_customer_selector_secure',
      { ...page, p_keyword: keyword || null }, token, 'POST', scope.tenant)
      : await rpc<Row>(token, 'vms_list_trailer_tractor_options_secure', { ...page, p_tenant_id: scope.tenant, p_trailer_id: scope.recordId || null, p_keyword: keyword || null })
    const checked = checkedPage(data)
    result = checked.records.filter(row => !row.tenant_id || row.tenant_id === scope.tenant)
    total = checked.total
  } else {
    if (source === 'receiving' || source === 'shipping') {
      result = rows(await rpc(token, 'tms_list_customer_address_options_secure', { p_tenant_id: scope.tenant, p_address_type: source, p_customer_id: null }))
    } else {
      result = rows(await rpc(token, 'vms_list_vehicle_type_profiles_secure', { p_tenant_id: scope.tenant }))
    }
    const needle = keyword.toLowerCase()
    result = result.filter(row => (!row.tenant_id || row.tenant_id === scope.tenant) && lookupOption(source, row).name.toLowerCase().includes(needle))
    total = result.length
    result = result.slice(from, from + STAFF_PAGE_SIZE)
  }
  return { records: result.map(row => lookupOption(source, row)), total }
}
function lookupOption(source: Lookup, row: Row): MasterOption {
  const id = valueText(row.id)
  switch (source) {
    case 'blacklistDriver': return { id, name: [row.driver_name, row.plate_no, row.company_name].filter(Boolean).join(' · ') }
    case 'serviceWaybill': return { id, name: [row.waybill_no, row.origin_station, row.destination_station].filter(Boolean).join(' · ') }
    case 'waypoint': return codedOption(id, row.station_name, row.station_code)
    case 'material': return codedOption(id, row.material_name, row.material_code)
    case 'customer': return codedOption(id, row.customer_name, row.customer_code)
    case 'profile': return { id, name: [row.category, row.length_m ? row.length_m + ' 米' : '', row.load_tons ? row.load_tons + ' 吨' : ''].filter(Boolean).join(' · ') }
    case 'shipping': case 'receiving': return { id, name: addressOptionLabel(row) }
    case 'driver': return { id, name: valueText(row.driver_name) }
    case 'carrier': return { id, name: valueText(row.company_name) }
    case 'tractor': return { id, name: valueText(row.plate_no) }
  }
}
export function oldLookupLabel(field: Field, row: Row) {
  switch (field.lookup) {
    case 'customer': return valueText(object(row.customer).customer_name)
    case 'shipping': return addressLabel(object(row.origin_address))
    case 'receiving': return addressLabel(object(row.destination_address))
    case 'profile': return valueText(row.vehicle_type || row.trailer_type)
    case 'carrier': return valueText(row.carrier_name || object(row.carrier).company_name || row.company_name)
    case 'driver': return valueText(row.driver_one_name || object(row.primary_driver).driver_name)
    default: return ''
  }
}
export async function saveMaster(token: string, kind: MasterKind, tenant: string, id: string, payload: Row, invite = false) {
  if (kind === 'driver' && invite) return rpc(token, 'tms_create_driver_invitation_secure', {
    p_phone: payload.phone, p_driver_ownership: payload.driver_ownership, p_carrier_id: payload.carrier_id || null, p_target_tenant_id: tenant
  })
  if (kind === 'driver' && !id) {
    const { driver_ownership, birth_date, id_card_long_term, id_card_valid_to, license_long_term, ...driver } = payload
    return rpc(token, 'tms_create_driver_secure', { p_payload: { ...driver, target_tenant_id: tenant,
      profile: { driver_ownership, birth_date, id_card_long_term, id_card_valid_to: id_card_long_term ? null : id_card_valid_to,
        license_long_term, license_classes: [driver.license_type] } } })
  }
  if (kind === 'cargo' || kind === 'route') return rpc(token, 'tms_mobile_write_reference_secure', {
    p_kind: kind, p_action: id ? 'Edit' : 'Add', p_tenant_id: tenant, p_id: id || null, p_payload: payload
  })
  const data = id ? payload : { ...payload, tenant_id: tenant }
  if (kind === 'trailer') return rpc(token, 'vms_save_trailer_secure', { p_id: id || null, p_payload: data })
  const name = kind === 'driver' ? 'tms_update_driver_secure' : (kind === 'address' ? 'tms_' : 'vms_') +
    (id ? 'update_' : 'create_') + (kind === 'address' ? 'customer_address' : 'vehicle_archive') + '_secure'
  return rpc(token, name, { ...(id ? { p_id: id } : {}), p_payload: data })
}
export async function deleteReferences(token: string, kind: MasterKind, id: string): Promise<DeleteReference[]> {
  const admin = await rpc<boolean>(token, 'current_is_super')
  const generic = rows(await rpc(token, admin ? 'get_platform_record_delete_dependency_details' : 'get_record_delete_dependency_details',
    { p_table: masterTables[kind], p_ids: [id], p_constraint: null }))
  if (kind === 'trailer') generic.push(...rows(await rpc(token,'vms_get_trailer_delete_dependencies_secure',{ p_ids: [id] })))
  if (kind === 'cargo' || kind === 'address') {
    generic.push(...rows(await rpc(token,kind === 'cargo' ? 'tms_get_cargo_delete_dependencies_secure' : 'tms_get_customer_address_delete_dependencies_secure',{ p_resource_ids: [id] })))
  } else if (kind === 'driver' || kind === 'vehicle') {
    generic.push(...rows(await rpc(token,'get_master_data_delete_dependency_details',{ p_resource_type: kind, p_resource_ids: [id] })))
  }
  return generic.map(row => ({ name: valueText(row.record_no || row.record_summary || row.source_table) || '关联记录',
    summary: valueText(row.record_summary), status: valueText(row.record_status) }))
}
export async function deleteMaster(token: string, kind: MasterKind, tenant: string, id: string) {
  const result = kind === 'cargo' || kind === 'route' ? await rpc(token, 'tms_mobile_write_reference_secure', {
    p_kind: kind, p_tenant_id: tenant, p_action: 'Delete', p_id: id, p_payload: {}
  }) : kind === 'vehicle' ? await rpc(token, 'vms_delete_vehicle_archives_secure', { p_ids: [id] })
    : await rpc(token, { address: 'tms_delete_customer_address_secure', driver: 'tms_delete_driver_secure', trailer: 'vms_delete_trailer_secure' }[kind], { p_id: id })
  if (result !== id && result !== true && result !== 1) throw new ApiError(404, 'SHIPPER_RECORD_NOT_FOUND')
}
