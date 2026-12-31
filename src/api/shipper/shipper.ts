import { validateOrderPage, validateStatementPage } from './shipper-page'
import { request } from '../supabase'
import type {
  CustomerStatementCursor, CustomerStatementDetail, CustomerStatementPage, Dashboard, OrderCreated, OrderDetail, OrderList, OrderQuery,
  SavedItem, SavedItemInput, SavedItemKind, ShipmentDraft, ShipperProfile, Station
} from '../types'

export const fetchShipperProfile = (token: string) => shipperRequest<ShipperProfile>(token, 'profile')
export const fetchDashboard = (token: string) => shipperRequest<Dashboard>(token, 'dashboard')
export async function fetchOrders(token: string, query: OrderQuery) {
  const page = await shipperRequest<OrderList>(token, 'list', query)
  return validateOrderPage(page, query.cursor)
}
export const fetchOrder = (token: string, id: string) => shipperRequest<OrderDetail>(token, 'detail', { id })
export const fetchStations = (token: string) => shipperRequest<Station[]>(token, 'stations')
export const createOrder = (token: string, requestId: string, draft: ShipmentDraft) =>
  shipperRequest<OrderCreated>(token, 'create', { requestId, ...draft })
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
  return validateStatementPage(page, cursor)
}
export const fetchStatement = (token: string, id: string) =>
  shipperRequest<CustomerStatementDetail>(token, 'statement_detail', { id })

function shipperRequest<T>(token: string, action: string, params: object = {}) {
  return request<T>('/functions/v1/tms-shipper', { action, params }, token)
}
