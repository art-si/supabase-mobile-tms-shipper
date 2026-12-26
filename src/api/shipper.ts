import { request } from './supabase'
import type {
  CustomerStatementCursor, CustomerStatementDetail, CustomerStatementPage, Dashboard, OrderCreated, OrderDetail, OrderList, OrderQuery,
  OrderUpdate, SavedItem, SavedItemInput, SavedItemKind, ShipmentDraft, ShipperProfile, Station
} from './types'

export const fetchShipperProfile = (token: string) => shipperRequest<ShipperProfile>(token, 'profile')
export const fetchDashboard = (token: string) => shipperRequest<Dashboard>(token, 'dashboard')
export async function fetchOrders(token: string, query: OrderQuery) {
  const page = await shipperRequest<OrderList>(token, 'list', query)
  checkPage(page, query.cursor)
  if (page.nextCursor && !nonempty(page.nextCursor.createdAt)) throw new Error('Invalid order cursor')
  return page
}
export const fetchOrder = (token: string, id: string) => shipperRequest<OrderDetail>(token, 'detail', { id })
export const fetchStations = (token: string) => shipperRequest<Station[]>(token, 'stations')
export const createOrder = (token: string, requestId: string, draft: ShipmentDraft) =>
  shipperRequest<OrderCreated>(token, 'create', { requestId, ...draft })
export const fetchUpdates = (token: string) => shipperRequest<OrderUpdate[]>(token, 'messages')
export const readUpdate = (token: string, id: string, createdAt: string) =>
  shipperRequest<boolean>(token, 'read_message', { id, createdAt })
export const fetchSavedItems = (token: string, kind: SavedItemKind) =>
  shipperRequest<SavedItem[]>(token, 'saved_items', { kind })
export const saveItem = (token: string, kind: SavedItemKind, input: SavedItemInput) =>
  shipperRequest<SavedItem>(token, 'save_item', { kind, ...input })
export const deleteItem = (token: string, kind: SavedItemKind, id: string) =>
  shipperRequest<boolean>(token, 'delete_item', { kind, id })
export async function fetchStatementsPage(token: string, cursor: CustomerStatementCursor | null) {
  const page = await shipperRequest<CustomerStatementPage>(token, 'statements_page', cursor ? { cursor } : {})
  checkPage(page, cursor)
  if (page.nextCursor && page.nextCursor.periodEnd !== null && !nonempty(page.nextCursor.periodEnd)) {
    throw new Error('Invalid statement cursor')
  }
  return page
}
export const fetchStatement = (token: string, id: string) =>
  shipperRequest<CustomerStatementDetail>(token, 'statement_detail', { id })

function nonempty(value: unknown) {
  return typeof value === 'string' && value.trim().length > 0
}

// Validate before publishing either the first page or an append. A malformed
// success response must take the existing retry path without erasing good rows.
function checkPage(page: OrderList | CustomerStatementPage, previous: { id: string } | null) {
  if (!Array.isArray(page?.items) || page.items.some(item => !nonempty(item?.id))) {
    throw new Error('Invalid shipper list')
  }
  const next = page.nextCursor
  if (next !== null && (!page.items.length || !nonempty(next?.id) || next.id === previous?.id)) {
    throw new Error('Invalid shipper cursor')
  }
}

function shipperRequest<T>(token: string, action: string, params: object = {}) {
  return request<T>('/functions/v1/tms-shipper', { action, params }, token)
}
