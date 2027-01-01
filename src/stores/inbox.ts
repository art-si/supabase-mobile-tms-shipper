import { computed, ref, shallowRef, watch } from 'vue'
import { defineStore } from 'pinia'
import { readAllStaffMessages, readStaffMessage, type StaffMessage } from '@/api/staff/staff'
import { customerInboxPage, staffInboxPage, type MessageCursor } from '@/api/messages/inbox-page'
import type { OrderUpdate } from '@/api/types'
import { ApiError, userMessage } from '@/api/supabase'
import { useShipper } from '@/composables/useShipper'
import { statusAppearance } from '@/utils/orders'

export type InboxMessage = { id: string; title: string; content: string; createdAt: string; isRead: boolean } &
  ({ order: OrderUpdate } | { staff: StaffMessage })

export function messageKey(item: InboxMessage) {
  return 'staff' in item ? `${item.staff.category}:${item.id}` : `${item.id}:${item.createdAt}`
}

export function isTodo(item: InboxMessage) {
  return 'staff' in item && item.staff.category === 'todo'
}

export function isUnread(item: InboxMessage) {
  return !item.isRead && !isTodo(item)
}

export function messagePreview(item: InboxMessage) {
  if (!('staff' in item) || !item.title || !item.content.startsWith(item.title)) return item.content
  return item.content.slice(item.title.length).replace(/^[\s，,。:：·—-]+/, '')
}

// The customer feed contains one current update per order. Keep the timestamp in
// messageKey for marking a particular update read, not for retaining older rows.
function rowKey(item: InboxMessage) {
  return 'order' in item ? item.id : messageKey(item)
}

// Both feeds arrive newest first. An older page must not replace a newer row or
// undo a read that has already completed on this device.
function uniqueMessages(items: InboxMessage[]) {
  const seen = new Set<string>()
  return items.filter(item => {
    const key = rowKey(item)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export const useInboxStore = defineStore('shipper-inbox', () => {
  const { auth, readMessage, shipmentOwner } = useShipper()
  const owner = computed(() => shipmentOwner.value ? (auth.staff ? 'staff:' : 'shipper:') + shipmentOwner.value : '')
  const data = shallowRef<InboxMessage[] | null>(null)
  const unread = ref(0)
  const unreadOnly = ref(false)
  const cursor = shallowRef<MessageCursor | null>(null)
  const busy = ref(false)
  const loadingMore = ref(false)
  const error = ref('')
  const moreError = ref('')
  let pending: Promise<void> | undefined
  let version = 0
  let account = 0
  let revision = 0
  let loadedAt = 0
  let expanded = false

  function resetList() {
    version++
    pending = undefined
    data.value = cursor.value = null
    busy.value = loadingMore.value = expanded = false
    error.value = moreError.value = ''
    loadedAt = 0
  }
  watch(owner, () => {
    account++
    unread.value = 0
    unreadOnly.value = false
    resetList()
  }, { flush: 'sync' })

  async function snapshot(after: MessageCursor | null) {
    if (auth.staff) {
      const page = await auth.authenticated(token => staffInboxPage(token, unreadOnly.value, after))
      return { ...page, items: page.items.map(staff => ({
        id: staff.id, title: staff.title, content: staff.content || '', createdAt: staff.createdAt, isRead: staff.isRead, staff
      })) }
    }
    const page = await auth.authenticated(token => customerInboxPage(token, unreadOnly.value, after))
    return { ...page, items: page.items.map(order => ({
      id: order.id, title: '运输动态 · ' + statusAppearance(order.status, false).label,
      content: order.orderNo, isRead: order.isRead, createdAt: order.createdAt, order
    })) }
  }

  async function load(after: MessageCursor | null, reset: boolean) {
    const id = ++version
    if (after) { loadingMore.value = true; moreError.value = '' }
    else { busy.value = true; loadingMore.value = false; error.value = moreError.value = '' }
    try {
      // A read completed while this request was in flight changes both the filter and total.
      let before: number
      let page: Awaited<ReturnType<typeof snapshot>>
      do { before = revision; page = await snapshot(after) } while (id === version && before !== revision)
      if (id !== version) return
      unread.value = page.unread
      const current = data.value || []
      let rows: InboxMessage[] = page.items
      if (after) {
        rows = current.concat(rows)
        expanded = true
        cursor.value = page.nextCursor
      } else {
        // Keep older pages only when the new first page still joins them.
        // An entirely new page needs its own cursor so nothing is skipped.
        const last = page.items[page.items.length - 1]
        const boundary = !reset && expanded && page.nextCursor && last
          ? current.findIndex(item => messageKey(item) === messageKey(last)) : -1
        if (boundary >= 0 && boundary + 1 < current.length) {
          rows = rows.concat(current.slice(boundary + 1))
        } else {
          cursor.value = page.nextCursor
          expanded = false
          moreError.value = ''
        }
      }
      data.value = uniqueMessages(rows)
      loadedAt = Date.now()
    } catch (cause) {
      if (id !== version) return
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
        resetList()
        unread.value = 0
        error.value = userMessage(cause)
      } else if (after) moreError.value = userMessage(cause, '较早消息加载失败，请重试。')
      else error.value = userMessage(cause, '消息加载失败，请重新加载。')
    } finally {
      if (id === version) {
        busy.value = loadingMore.value = false
        pending = undefined
      }
    }
  }
  function refresh(force = false) {
    if (!owner.value || (!force && loadedAt && Date.now() - loadedAt < 30_000)) return Promise.resolve()
    if (pending && (!force || !loadingMore.value)) return pending
    pending = load(null, force)
    return pending
  }
  function append() {
    if (!owner.value || !cursor.value || pending) return pending || Promise.resolve()
    pending = load(cursor.value, false)
    return pending
  }
  function filter(onlyUnread: boolean) {
    if (onlyUnread === unreadOnly.value) return
    unreadOnly.value = onlyUnread
    resetList()
    void refresh(true)
  }
  async function acknowledge(item: InboxMessage) {
    const ownerAtStart = account
    if (!isUnread(item)) return
    if ('order' in item) await readMessage(item.id, item.createdAt)
    else await auth.authenticated(token => readStaffMessage(token, item.staff))
    if (ownerAtStart !== account) return
    revision++
    const key = messageKey(item)
    const target = rowKey(item)
    const old = data.value?.find(row => rowKey(row) === target)
    if (old && messageKey(old) !== key) return
    if (!old || isUnread(old)) unread.value = Math.max(0, unread.value - 1)
    if (data.value && old) data.value = unreadOnly.value ? data.value.filter(row => messageKey(row) !== key)
      : data.value.map(row => messageKey(row) === key ? { ...row, isRead: true } : row)
  }

  async function acknowledgeAll() {
    if (!auth.staff || !unread.value) return
    const ownerAtStart = account
    await auth.authenticated(readAllStaffMessages)
    if (ownerAtStart !== account) return
    revision++
    data.value = unreadOnly.value ? [] : data.value?.map(row => isUnread(row) ? { ...row, isRead: true } : row) || null
    unread.value = loadedAt = 0
    if (pending) await pending
    if (ownerAtStart === account) await refresh(true)
  }

  return { owner, data, unread, unreadOnly, cursor, busy, loadingMore, error, moreError, refresh, append, filter, acknowledge, acknowledgeAll }
})
