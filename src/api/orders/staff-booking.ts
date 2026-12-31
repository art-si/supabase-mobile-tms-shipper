import { UserFacingError } from '@mobile-core/user-facing-error'
import { readWebDictionary, readWebDictionaryPages } from '@mobile-core/web-dictionary'
import { useAuthStore } from '@/stores/auth'
import {
  orderFields, type Choice, type ContractLine, type Customer, type Field,
  type Options, type OrderContract, type Side, type Vehicle,
} from '@/utils/order/staff-booking'
import { ApiError, request, userMessage } from '../supabase'

type Payload = Record<string, unknown>
const isRecordId = (id: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
function plain(value: unknown): value is Payload {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function read(row: Payload, key: string) {
  const value = row[key] ?? row[key.replace(/[A-Z]/g, c => '_' + c.toLowerCase())]
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
}

export class UnconfirmedOrder extends UserFacingError {
  constructor() { super('未能确认保存结果，请在待配载运单中核对后再操作。') }
}
export function bookingMessage(cause: unknown) {
  return cause instanceof UserFacingError ? cause.message : userMessage(cause, '无法完成开单操作，请重试。')
}

export function orderSession() {
  const auth = useAuthStore()
  const owner = auth.session?.user.id
  function guard() {
    if (!owner || owner !== auth.session?.user.id || !auth.staff || !auth.permits('open')) {
      throw new UserFacingError('开单权限已变更，请重新进入。')
    }
  }
  async function get(path: string, data?: Payload, tenantId?: string) {
    guard()
    const result = await auth.authenticated(token => request<unknown>(path, data, token, data ? 'POST' : 'GET', tenantId))
    guard()
    return result
  }
  async function tenant() {
    const uid = await get('/auth/v1/user')
    if (!plain(uid) || uid.id !== owner || !owner || !isRecordId(owner)) throw new UserFacingError('无法确认当前账号。')
    const members = await get('/rest/v1/sys_user?select=tenant_id&auth_user_id=eq.' + owner + '&status=eq.1&deleted_at=is.null&limit=2')
    const id = Array.isArray(members) && members.length === 1 && plain(members[0]) ? read(members[0], 'tenantId') : ''
    if (!isRecordId(id)) throw new UserFacingError('未找到当前账号的开单企业。')
    return id
  }
  async function save(tenantId: string, payload: Payload, contractId: string | null = null) {
    await auth.loadStaffAccess(true)
    guard()
    if (tenantId !== await tenant()) throw new UserFacingError('企业已切换，请重新进入发货开单。')
    try {
      const result = await auth.authenticated(token => {
        guard()
        return request<unknown>('/rest/v1/rpc/tms_create_order_with_contract_secure',
          { p_payload: payload, p_contract_id: contractId }, token, 'POST', tenantId)
      }, { retryUnauthorized: false })
      guard()
      if (!plain(result) || !isRecordId(read(result, 'id'))) throw new UnconfirmedOrder()
      return { id: read(result, 'id'), orderNo: read(result, 'orderNo') }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) {
        if (cause.status === 409) throw new UserFacingError('单号冲突或关联资料已变化，请核对后再试。')
        if (cause.status === 400) throw new UserFacingError(userMessage(cause, '单据未保存，请核对客户、站点和计费方式。'))
        throw cause
      }
      // The staff RPC has no idempotency key. Leave the submit action locked after an ambiguous write.
      throw new UnconfirmedOrder()
    }
  }
  return { get, tenant, save }
}
export type Booking = ReturnType<typeof orderSession>

const contractPageSize = 20
export async function bookingContracts(session: Booking, tenant: string, customerId: string, keyword: string, offset: number) {
  const path = '/rest/v1/rpc/tms_list_order_contract_candidates_v2?offset=' + offset + '&limit=' + contractPageSize
  const rows = await session.get(path, { p_customer_id: customerId, p_keyword: keyword.trim() || null }, tenant)
  if (!Array.isArray(rows)) throw new UserFacingError('合同列表加载失败')
  const records: OrderContract[] = rows.flatMap(row => plain(row) && isRecordId(read(row, 'id')) && read(row, 'customerId') === customerId ?
    [{ id: read(row, 'id'), name: read(row, 'contractName'), number: read(row, 'contractNo'), customerId }] : [])
  return { records, next: rows.length === contractPageSize ? offset + rows.length : null }
}

export async function bookingContractLines(session: Booking, tenant: string, contractId: string, keyword: string, offset: number) {
  const path = '/rest/v1/rpc/tms_list_order_contract_details?offset=' + offset + '&limit=' + contractPageSize
  const rows = await session.get(path, { p_contract_id: contractId, p_keyword: keyword.trim() || null }, tenant)
  if (!Array.isArray(rows)) throw new UserFacingError('合同明细加载失败')
  const records: ContractLine[] = []
  for (const row of rows) {
    if (!plain(row) || read(row, 'contractId') !== contractId || !read(row, 'key') || !read(row, 'cargoDescription')) continue
    const raw = read(row, 'transportUnitPrice')
    const price = raw !== '' && Number.isFinite(Number(raw)) ? Number(raw) : null
    records.push({ id: read(row, 'key'), contractId, name: read(row, 'cargoDescription'),
      cargoId: read(row, 'cargoId') || null, cargoCode: read(row, 'cargoCode'), unit: read(row, 'unit'), unitPrice: price })
  }
  return { records, next: rows.length === contractPageSize ? offset + rows.length : null }
}

async function stations(session: Booking, tenant: string, role: 'shipping' | 'arrival') {
  const query = '/rest/v1/mdm_station?select=id,station_name,stationRoleFilter:tms_station_role!inner(role_type)'
    + '&enabled=eq.true&tenant_id=eq.' + tenant + '&stationRoleFilter.role_type=eq.' + role + '&order=sort.asc,station_code.asc,id.asc'
  const entries = await readWebDictionaryPages((offset, limit) => session.get(query + '&offset=' + offset + '&limit=' + limit))
  const result = entries.flatMap(row => plain(row) && isRecordId(read(row, 'id')) && read(row, 'stationName')
    ? [{ id: read(row, 'id'), name: read(row, 'stationName') }] : [])
  if (!result.length) throw new UserFacingError(role === 'shipping' ? '当前租户没有已启用的发货站点' : '当前租户没有已启用的到货站点')
  return result
}

export async function orderOptions(session: Booking): Promise<Options> {
  const tenant = await session.tenant()
  const dictionary = (code: string) => readWebDictionary(path => session.get(path), code)
  const options = {} as Record<Field, Choice[]>
  const [shipping, receiving, rules, units] = await Promise.all([
    stations(session, tenant, 'shipping'), stations(session, tenant, 'arrival'),
    session.get('/rest/v1/sys_document_number_rule?select=auto_enabled&tenant_id=eq.' + tenant + '&rule_key=eq.tms.order&enabled=eq.true&limit=1'),
    dictionary('tmsCargoUnit'),
    ...orderFields.map(async ([key, label, code]) => {
      const choices = await dictionary(code)
      if (!choices.length) throw new UserFacingError('暂无可选的' + label + '，请联系管理员核对字典')
      options[key] = choices
    }),
  ] as const)
  if (!Array.isArray(rules)) throw new UserFacingError('无法获取单号规则')
  return { ...options, shipping, receiving, units, manual: rules[0]?.auto_enabled === false, tenant }
}

export async function customers(session: Booking, tenant: string, side: Side, text: string, offset: number) {
  const result = await session.get('/rest/v1/rpc/tms_list_customer_selector_secure', {
    p_address_type: side, p_from: offset, p_to: offset + 19, p_keyword: text.trim() || null,
  }, tenant)
  if (!plain(result) || !Array.isArray(result.records) || typeof result.total !== 'number') throw new UserFacingError('客户列表加载失败')
  const entries: Customer[] = []
  for (const row of result.records) {
    if (!plain(row) || read(row, 'tenantId') !== tenant || !isRecordId(read(row, 'id')) || !read(row, 'customerName')) continue
    const access = plain(row.field_access) ? row.field_access : {}
    const editable = (field: string) => ['read', 'edit'].includes(read(access, field))
    const region = Array.isArray(row.region) ? row.region.join('') : read(row, 'region')
    const address = editable('addressDetail') ? read(row, 'addressDetail') : ''
    entries.push({
      id: read(row, 'id'), name: read(row, 'customerName'), code: read(row, 'customerCode'),
      contact: read(row, 'contactName'), phone: editable('contactPhone') ? read(row, 'contactPhone') : '',
      address: address && region && !address.startsWith(region) ? region + address : address,
      longitude: address ? read(row,'longitude') : '', latitude: address ? read(row,'latitude') : '',
    })
  }
  return { entries, next: result.records.length && offset + result.records.length < result.total ? offset + result.records.length : null }
}

export async function vehicles(session: Booking, tenant: string) {
  const result = await session.get('/rest/v1/rpc/vms_list_vehicle_type_profiles_secure', {
    p_tenant_id: tenant, p_vehicle_id: null, p_carrier_id: null, p_include_disabled: false,
  })
  if (!Array.isArray(result)) throw new UserFacingError('车辆规格加载失败')
  const metric = (row: Payload, key: string) => Number(read(row, key)) || null
  const profiles: Vehicle[] = []
  for (const row of result) {
    if (!plain(row) || !read(row, 'id') || !read(row, 'category') || read(row, 'status') === '2') continue
    const category = read(row, 'category'), length = metric(row, 'lengthM'), volume = metric(row, 'volumeM3'), tons = metric(row, 'loadTons')
    const name = [category, length && length + ' 米', tons && tons + ' 吨', volume && volume + ' 方'].filter(Boolean).join(' · ')
    profiles.push({ id: read(row, 'id'), name, category, length, volume, tons })
  }
  if (!profiles.length) throw new UserFacingError('暂无可用车型，请核对车型资料')
  return profiles
}
