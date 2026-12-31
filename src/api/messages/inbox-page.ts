import type { OrderUpdate } from '../types'
import { rpc, type StaffMessage } from '../staff/staff'
import { request } from '../supabase'

export interface MessageCursor { createdAt: string; id: string }
export interface MessagePage<T> { items: T[]; unread: number; nextCursor: MessageCursor | null }

function checked<T extends { id: string; createdAt: string }>(page: MessagePage<T>, previous: MessageCursor | null) {
  if (!page || !Array.isArray(page.items) || !Number.isSafeInteger(page.unread) || page.unread < 0 ||
      page.items.some(row => !row?.id || !row.createdAt)) throw new Error('Invalid message page')
  const next = page.nextCursor
  if (next !== null && (!next?.id || !next.createdAt || !page.items.length ||
      (previous?.id === next.id && previous.createdAt === next.createdAt))) throw new Error('Invalid message cursor')
  return page
}

export async function staffInboxPage(token: string, unreadOnly: boolean, cursor: MessageCursor | null) {
  const page = await rpc<MessagePage<StaffMessage>>(token, 'get_my_notification_page', {
    p_unread_only: unreadOnly, p_before_time: cursor?.createdAt ?? null, p_before_id: cursor?.id ?? null
  })
  return checked(page, cursor)
}

export async function customerInboxPage(token: string, unreadOnly: boolean, cursor: MessageCursor | null) {
  const page = await request<MessagePage<OrderUpdate>>('/functions/v1/tms-shipper', {
    action: 'messages', params: { page: true, unreadOnly, cursor }
  }, token)
  return checked(page, cursor)
}
