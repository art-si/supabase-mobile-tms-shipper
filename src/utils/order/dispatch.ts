import type { WorkbenchCargo, WorkbenchRow } from '../../api/staff/staff'

export type PlanKind = 'single' | 'batch' | 'merge' | 'split'
export type Operator = 'self_operated' | 'carrier' | 'individual_driver'
export type SplitBasis = 'quantity' | 'weight' | 'volume'

export interface Resource {
  id: string
  plate_no?: string
  driver_name?: string
  company_name?: string
  carrier_id?: string | null
  carrier?: Resource | null
  primary_driver?: Resource | null
  agreement_id?: string | null
}

export interface Part {
  key: number
  mode: Operator | ''
  vehicle: Resource | null
  driver: Resource | null
  carrier: Resource | null
  account: string
  address: string
  departDate: string
  departTime: string
  arriveDate: string
  arriveTime: string
  amounts: string[]
  remark: string
}

export const basisFields = { quantity: 'quantity', weight: 'weight_kg', volume: 'volume_m3' } as const
export const basisUnits = { quantity: '件', weight: 'kg', volume: 'm³' } as const
export const permission = { single: 'dispatch', batch: 'dispatch', merge: 'merge', split: 'split' } as const
export const planLabels = { single: '整单配载', batch: '批量配载', merge: '合单配载', split: '拆单配载' } as const
export const availableCargo = (row: WorkbenchRow) => row.remaining_cargo_items ?? row.cargo_items ?? []
export const canMerge = (row: WorkbenchRow) => row.dispatch_status === 'pending' && row.order_config?.allow_consolidation === true

function localParts(value?: string) {
  const date = value ? new Date(value) : null
  if (!date || !Number.isFinite(date.getTime())) return ['', '']
  const pad = (n: number) => String(n).padStart(2, '0')
  return [
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-'),
    [pad(date.getHours()), pad(date.getMinutes())].join(':')
  ]
}

export function newPart(key: number, row: WorkbenchRow, mode: Operator | ''): Part {
  const [departDate, departTime] = localParts(row.departure_at)
  const [arriveDate, arriveTime] = localParts(row.arrival_at)
  return { key, mode, vehicle: null, driver: null, carrier: null, account: '', address: '',
    departDate, departTime, arriveDate, arriveTime, amounts: availableCargo(row).map(() => ''), remark: '' }
}

function allocations(row: WorkbenchRow, part: Part, basis: SplitBasis, split: boolean) {
  return {
    order_id: row.id,
    lines: availableCargo(row).flatMap((item, line_index) => {
      const amount = Number(part.amounts[line_index] || 0)
      const base = Number(item[basisFields[basis]] ?? 0)
      const ratio = split ? (base > 0 ? amount / base : 0) : 1
      const scaled = (field: keyof Pick<WorkbenchCargo, 'quantity' | 'weight_kg' | 'volume_m3'>) =>
        Number((Number(item[field] ?? 0) * ratio).toFixed(6))
      const quantity = scaled('quantity'), weight_kg = scaled('weight_kg'), volume_m3 = scaled('volume_m3')
      return quantity + weight_kg + volume_m3 > 0 ? [{ line_index, quantity, weight_kg, volume_m3 }] : []
    })
  }
}

export function selectionError(rows: WorkbenchRow[], kind: PlanKind, stage: 'list' | 'review') {
  // 列表可能省略 ID，只拦截已知冲突。重取原单后仍逐项严格核对。
  function conflicts(key: 'tenant_id' | 'origin_station_id' | 'destination_station_id') {
    const ids = rows.map(row => row[key])
    return new Set(stage === 'list' ? ids.filter(id => id?.trim()) : ids).size > 1
  }
  if ((stage === 'review' && !rows[0]?.tenant_id) || conflicts('tenant_id')) return '所选运单须属于同一企业。'
  if (kind === 'batch' && rows.length > 12) return '一次最多生成 12 张执行运单，请分次办理。'
  if (kind !== 'merge') return ''
  if (rows.length < 2) return '合单须选择至少两张允许合单的同线路运输单。'
  if (!rows.every(canMerge)) return '请只选择允许合单的待配载运输单。'
  if (conflicts('origin_station_id') || conflicts('destination_station_id')) return '合单运输单的始发站和目的站须一致。'
  return ''
}

export function planError(rows: WorkbenchRow[], kind: PlanKind, parts: Part[], basis: SplitBasis) {
  const first = rows[0]
  const error = selectionError(rows, kind, 'review')
  if (error) return error
  if (kind !== 'split' && rows.some(row => row.dispatch_status !== 'pending')) return '原单已有配载记录，请使用继续拆单。'
  if (kind === 'split' && (rows.length !== 1 || (parts.length < 2 && first.dispatch_status !== 'partial'))) return '首次拆单请安排至少两个运输批次。'
  for (const [index, part] of parts.entries()) {
    const label = kind === 'split' ? '第 ' + (index + 1) + ' 批' : ''
    if (!part.mode) return label + '请选择调度对象。'
    if (part.mode === 'self_operated' && !part.vehicle) return label + '请选择自营车辆。'
    if (part.mode === 'individual_driver' && !part.driver) return label + '请选择个体司机。'
    if (part.mode === 'carrier' && !part.carrier && !part.driver && !part.vehicle) return label + '请选择承运商、车辆或司机。'
    if (part.carrier && [part.driver, part.vehicle].some(item => item?.carrier_id && item.carrier_id !== part.carrier!.id))
      return label + '所选车辆、司机与承运商不匹配。'
    const start = Date.parse(part.departDate + 'T' + part.departTime)
    const end = Date.parse(part.arriveDate + 'T' + part.arriveTime)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return label + '请填写计划发车和到达时间。'
    if (end < start) return label + '到达时间不能早于发车时间。'
    if (kind === 'split' && part.amounts.some(value => value !== '' && (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value)))))
      return label + '请填写有效的非负分配量。'
    if (rows.some(row => !allocations(row, part, basis, kind === 'split').lines.length)) return label + '没有可配载的货量。'
  }
  if (kind === 'split') {
    for (const [index, cargo] of availableCargo(first).entries()) {
      const sum = parts.reduce((total, part) => total + Number(part.amounts[index] || 0), 0)
      if (sum > Number(cargo[basisFields[basis]] || 0) + 0.000001) return '第 ' + (index + 1) + ' 行货物的分配量超过剩余货量。'
    }
  }
  return ''
}

export function dispatchPlan(rows: WorkbenchRow[], kind: PlanKind, parts: Part[], basis: SplitBasis) {
  const groups = kind === 'batch' ? rows.map(row => ({ part: parts[0], orders: [row] })) : parts.map(part => ({ part, orders: rows }))
  return { kind: kind === 'batch' ? 'single' : kind, executions: groups.map(({ part, orders }) => ({
    dispatch_mode: part.mode,
    dispatch_vehicle_id: part.vehicle?.id || null,
    dispatch_driver_id: part.driver?.id || null,
    dispatch_agreement_id: part.mode === 'individual_driver' ? part.driver?.agreement_id || null : null,
    dispatch_carrier_id: part.carrier?.id || part.driver?.carrier_id || part.vehicle?.carrier_id || null,
    ...(part.account ? { carrier_billing_account_id: part.account } : {}),
    planned_departure_time: new Date(part.departDate + 'T' + part.departTime).toISOString(),
    planned_arrival_time: new Date(part.arriveDate + 'T' + part.arriveTime).toISOString(),
    receiving_address_id: part.address || null,
    dispatch_remark: part.remark.trim() || null,
    allocations: orders.map(row => allocations(row, part, basis, kind === 'split'))
  })) }
}

