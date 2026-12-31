import { object, type Row } from '@/api/business'
import { workspace } from '@/utils/workspace'

export type MasterKind = 'cargo' | 'address' | 'driver' | 'route' | 'vehicle' | 'trailer'
export type MasterAction = 'View' | 'Add' | 'Edit' | 'Delete' | 'Invite'
export const masterNames: Record<MasterKind, string> = {
  cargo: '货物', address: '地址', driver: '司机', route: '线路', vehicle: '车辆', trailer: '挂车'
}
export function isMasterKind(value: unknown): value is MasterKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(masterNames, value)
}
export function hasMasterButton(kind: MasterKind, action: MasterAction, buttons: readonly string[]) {
  if (action === 'View' && (kind === 'cargo' || kind === 'route' || kind === 'address')) return true
  return buttons.includes((kind === 'vehicle' ? 'VehicleArchive' : workspace(kind).menu) + ':' + action)
}
export function valueText(value: unknown) {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
}
function readable(row: Row, key: string) {
  const permissions = row.field_access || row.fieldAccess
  if (!permissions) return true
  const mode = object(permissions)[key]
  return mode === 'read' || mode === 'edit'
}
export function addressLabel(row: Row) {
  if (!readable(row, 'addressDetail')) return valueText(row.party_name || row.contact_name)
  return valueText(row.address_short_name || row.party_name || row.address_detail || row.contact_name)
}
export function addressOptionLabel(row: Row) {
  const name = addressLabel(row)
  if (!readable(row, 'addressDetail')) return name || '客户地址'
  const location = [name, valueText(row.region), valueText(row.address_detail)]
  return [...new Set(location.filter(Boolean))].join(' · ') || '客户地址'
}
export function recordTitle(kind: MasterKind, row: Row) {
  if (kind === 'address') return addressLabel(row) || '客户地址'
  return valueText(row.cargo_name || row.driver_name || row.route_name || row.plate_no) || masterNames[kind]
}
export function recordSummary(kind: MasterKind, row: Row) {
  switch (kind) {
    case 'cargo': return cargoDescription.map(item => row[item.key])
    case 'address': {
      const title = addressLabel(row)
      const parts = readable(row, 'addressDetail') ? [row.contact_name, row.region, row.address_detail] : [row.contact_name]
      return parts.filter(part => valueText(part) !== title)
    }
    case 'driver': return [readable(row, 'contactPhone') ? row.phone : '', object(row.carrier).company_name || row.company_name, row.license_type]
    case 'route': return [object(row.customer).customer_name, [addressLabel(object(row.origin_address)), addressLabel(object(row.destination_address))].filter(Boolean).join(' → ')]
    case 'vehicle': return [row.vehicle_type, row.company_name, row.primary_driver_name]
    case 'trailer': return [row.trailer_type, row.owner_name, row.default_tractor_plate_no]
  }
}
export interface MasterOption { id: string; name: string; detail?: string; disabled?: boolean }
export function codedOption(id: string, name: unknown, code: unknown): MasterOption {
  const title = valueText(name)
  const detail = valueText(code)
  if (!title || !detail || title === detail) return { id, name: title || detail }
  return { id, name: title, detail }
}
export type Lookup = 'material' | 'customer' | 'shipping' | 'receiving' | 'profile' | 'carrier' | 'driver' | 'tractor' | 'waypoint' | 'serviceWaybill' | 'blacklistDriver'
export interface Field {
  key: string; label: string; type?: 'number' | 'bool' | 'date' | 'tel'; required?: boolean; max?: number;
  lookup?: Lookup; dict?: string; access?: string; initial?: string; choices?: MasterOption[]
}
const field = (key: string, label: string, extra: Omit<Field, 'key' | 'label'> = {}): Field => ({ key, label, ...extra })
const cargoDescription = [field('cargo_code', '货物编码'), field('spec_model', '规格型号'), field('unit', '计量单位')]
const number = (key: string, label: string) => field(key, label, { type: 'number' })
const lookup = (key: string, label: string, source: Lookup, required = false) => field(key, label, { lookup: source, required })
const enabled = field('enabled', '资料状态', { type: 'bool', initial: 'true', choices: [{ id: 'true', name: '启用' }, { id: 'false', name: '停用' }] })
const remark = field('remark', '备注', { max: 500 })
const profile = lookup('vehicle_type_profile_id', '车型规格', 'profile', true)
const plate = field('plate_no', '车牌号', { required: true, max: 20 })
const carrier = lookup('carrier_id', '所属承运商', 'carrier', true)
const ownership = { dict: 'vehicleOwnership', required: true, initial: 'self_operated' }
const validity = { type: 'bool' as const, required: true, initial: 'false', choices: [{id:'false',name:'固定期限'},{id:'true',name:'长期有效'}] }
export function masterFields(kind: MasterKind, create: boolean, values: Record<string, string>, row: Row, invite = false, view = false): Field[] {
  let fields: Field[]
  switch (kind) {
    case 'cargo':
      fields = [number('weight_kg', '单件重量（kg）'), number('volume_m3', '单件体积（m³）'),
        number('length_m', '长（m）'), number('width_m', '宽（m）'), number('height_m', '高（m）'), number('value_amount', '货值（元）'), enabled, remark]
      if (create) fields.unshift(lookup('material_id', '物料', 'material', true))
      else if (view) fields.unshift(...cargoDescription)
      break
    case 'address': fields = [field('address_type', '地址类型', { dict: 'tmsAddressType', initial: 'shipping', required: true }),
      lookup('customer_id', '所属客户', 'customer'), field('party_name', '收发货单位', { max: 100 }),
      field('contact_name', '联系人', { required: true, max: 50 }), field('contact_phone', '联系电话', { required: true, type: 'tel', access: 'contactPhone', max: 20 }),
      field('address_short_name', '地址简称', { required: true, access: 'addressDetail', max: 20 }),
      field('region', '省 / 市 / 区', { required: true, access: 'addressDetail' }),
      field('address_detail', '详细地址', { required: true, access: 'addressDetail', max: 300 }), remark]; break
    case 'route': fields = [field('route_name', '线路名称', { required: true }), lookup('customer_id', '所属客户', 'customer', true),
      lookup('origin_address_id', '装货地址', 'shipping', true), lookup('destination_address_id', '卸货地址', 'receiving', true),
      number('distance_km', '线路里程（km）'), number('estimated_minutes', '预计时长（分钟）'),
      field('return_trip', '行程类型', { type: 'bool', initial: 'false', choices: [{ id: 'false', name: '单程' }, { id: 'true', name: '往返' }] }), enabled, remark]; break
    case 'driver': fields = invite ? [field('phone', '司机手机号', { required: true, type: 'tel', max: 16 }),
      field('driver_ownership', '司机归属', { dict: 'tmsDriverOwnership', required: true, initial: 'self' }), carrier]
      : [field('driver_name', '司机姓名', { required: true }), field('phone', '联系电话', { type: 'tel', access: 'contactPhone', required: true }),
        ...(create ? [field('driver_ownership', '司机归属', { dict: 'tmsDriverOwnership', required: true, initial: 'self' }), carrier,
          field('gender', '性别', { dict: 'sex', required: true }), field('id_card_no','身份证号',{required:true,max:18}),
          field('birth_date','出生日期',{type:'date',required:true}),field('id_card_long_term','身份证有效期',validity),
          field('id_card_valid_to','身份证有效期至',{type:'date',required:true}),field('license_long_term','驾驶证有效期',validity)] : []),
        field('driver_type', '司机类型', { dict: 'tmsDriverType', required: true, initial: 'primary' }), field('license_type', '准驾车型', { dict: 'tmsDriverLicenseType', required: true }),
        field('license_expire_date', '驾驶证有效期至', { type: 'date', required:create }), enabled, remark]; break
    case 'vehicle': fields = [plate, profile, field('vehicle_ownership', '车辆归属', ownership), carrier, lookup('primary_driver_id', '主驾司机', 'driver'),
      field('manufacturer', '制造商'), field('vin', '车辆识别代码', { max: 40, access: 'vehicleIdentifiers' }), remark]; break
    case 'trailer': fields = [plate, field('plate_color', '车牌颜色', { dict: 'vehiclePlateColor', required: true }),
      profile, field('owner_name', '行驶证所有人', { required: true, max: 100 }), field('ownership', '车辆归属', ownership), carrier,
      field('brand_model', '品牌型号'), field('vin', '车辆识别代码', { max: 40 }), number('approved_load_kg', '核定载质量（kg）'),
      field('inspection_valid_until', '检验有效期至', { type: 'date' }), remark]; break
  }
  const access = object(row.field_access || row.fieldAccess)
  return fields.filter(item => {
    if (item.key === 'license_expire_date' && values.license_long_term === 'true') return false
    if (item.key === 'id_card_valid_to' && values.id_card_long_term === 'true') return false
    if (item.key === 'carrier_id') return (values.driver_ownership || values.vehicle_ownership || values.ownership) === 'carrier'
    return !item.access || create || (view ? row[item.key] != null && readable(row, item.access) : access[item.access] === 'edit')
  })
}
export function fieldValue(row: Row, f: Field, create: boolean) {
  if (create) return f.initial || ''
  const value = row[f.key]
  return typeof value === 'boolean' ? String(value) : valueText(value)
}
export function fieldError(f: Field, value: string) {
  if (f.required && !value.trim()) return (f.lookup || f.dict || f.choices ? '请选择' : '请填写') + f.label
  if (!value) return ''
  if (f.key === 'id_card_no' && !/^[1-9]\d{5}(?:(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]|\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3})$/.test(value)) return '请填写有效的身份证号'
  if (f.type === 'tel' && !/^(?:\+?\d{7,15}|0\d{2,3}-\d{7,8})$/.test(value)) return '请填写有效的联系电话'
  if (f.type === 'number' && (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(Number(value)))) return '请填写有效的非负数'
  if ((f.key === 'estimated_minutes' && !Number.isInteger(Number(value))) || (['distance_km', 'estimated_minutes'].includes(f.key) && Number(value) <= 0)) return '里程和时长须大于零，时长请填整分钟'
  return ''
}
