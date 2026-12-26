import type { OrderFilter, OrderGroup, OrderStatus, ShipmentContact } from '@/api/types'
import type { MobileStatusTone } from '@mobile-core/theme'

export const ORDER_FILTERS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待发运' },
  { value: 'in_progress', label: '履约中' },
  { value: 'signed', label: '已签收' },
  { value: 'cancelled', label: '已取消' }
]

export function orderMetrics(counts?: Partial<Record<OrderGroup, number>>) {
  return ORDER_FILTERS.flatMap(({ value: key, label }) => {
    if (key === 'all' || key === 'cancelled') return []
    const count = counts?.[key]
    const known = typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
    return [{ key, label, value: known ? count : '—', unit: known ? '单' : '' }]
  })
}

const ORDER_STATUS: Record<OrderStatus, { label: string; group: OrderGroup }> = {
  created: { label: '已提交', group: 'pending' },
  pending_load: { label: '待配载', group: 'pending' },
  partially_dispatched: { label: '部分配载', group: 'pending' },
  pending_order: { label: '待接单', group: 'pending' },
  pending_pickup: { label: '待提货', group: 'pending' },
  transporting: { label: '运输中', group: 'in_progress' },
  partially_signed: { label: '部分签收', group: 'in_progress' },
  signed: { label: '已签收', group: 'signed' },
  completed: { label: '已完成', group: 'signed' },
  cancelled: { label: '已取消', group: 'cancelled' }
}

const BATCH_LABELS: Record<string, string> = {
  pending: '待接单',
  accepted: '待提货',
  loading: '装货中',
  transporting: '运输中',
  unloading: '待签收',
  signed: '已签收',
  completed: '已完成',
  cancelled: '已取消'
}

const GROUP_TONES: Record<OrderGroup, MobileStatusTone> = {
  pending: 'orange',
  in_progress: 'blue',
  signed: 'green',
  cancelled: 'gray'
}

const SHIPMENT_STEPS = ['发货委托', '配载派车', '司机接单', '运输签收'] as const

const SHIPMENT_PROGRESS: Record<OrderStatus, { current: number; note: string } | null> = {
  created: { current: 1, note: '委托已提交，等待物流服务商配载派车。' },
  pending_load: { current: 1, note: '配载派车后，指定司机才能接单。' },
  partially_dispatched: { current: 1, note: '部分货物已配载，其余批次仍待安排。各批次状态见下方。' },
  pending_order: { current: 2, note: '已配载，等待司机接单。' },
  pending_pickup: { current: 3, note: '司机已接单，等待提货。' },
  transporting: { current: 3, note: '货物运输中，可查看各批次进度。' },
  partially_signed: { current: 3, note: '部分批次已签收，其余签收结果待更新。' },
  signed: { current: 3, note: '订单已签收，可在下方查看已归档的回单。' },
  completed: { current: 3, note: '运输已完成，可在下方查看已归档的回单。' },
  cancelled: null,
}

export function shipmentProgress(status: OrderStatus) {
  const state = SHIPMENT_PROGRESS[status]
  return state ? { steps: SHIPMENT_STEPS, ...state } : null
}

export function orderGroup(status: OrderStatus): OrderGroup {
  return ORDER_STATUS[status]?.group ?? 'pending'
}

export function statusAppearance(status: string, batch: boolean): { label: string; tone: MobileStatusTone } {
  if (!batch) {
    const order = ORDER_STATUS[status as OrderStatus]
    return order ? { label: order.label, tone: GROUP_TONES[order.group] } : { label: '待同步', tone: 'gray' }
  }
  const label = BATCH_LABELS[status] || '待同步'
  if (status === 'signed' || status === 'completed') return { label, tone: 'green' }
  if (status === 'cancelled') return { label, tone: 'gray' }
  if (status === 'pending' || status === 'accepted') return { label, tone: 'orange' }
  return { label, tone: 'blue' }
}

export function formatTime(value: string | null, includeYear = false) {
  if (!value) return '—'
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return '—'
  const chinaTime = new Date(timestamp + 8 * 60 * 60 * 1000).toISOString()
  return chinaTime.slice(includeYear ? 0 : 5, 16).replace('T', ' ')
}

export function openOrder(id: string) {
  uni.navigateTo({ url: `/pages/order/detail?id=${encodeURIComponent(id)}` })
}

export function openOrders(filter: OrderFilter = 'all') {
  uni.reLaunch({ url: `/pages/order/index?filter=${filter}` })
}

export function openShipmentForm() {
  uni.navigateTo({ url: '/pages/order/create' })
}

export function normalizeContact(contact: ShipmentContact): ShipmentContact {
  return { name: contact.name.trim(), phone: contact.phone.trim(), address: contact.address.trim() }
}

export function isContactPhone(value: string) {
  return /^\+?[0-9][0-9() \-]{4,22}[0-9]$/.test(value)
}
