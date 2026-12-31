import type { CustomerStatementCursor, CustomerStatementPage, OrderList, OrderQuery } from '../types'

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

export function validateOrderPage(page: OrderList, cursor: OrderQuery['cursor']) {
  checkPage(page, cursor)
  if (page.nextCursor && !nonempty(page.nextCursor.createdAt)) throw new Error('Invalid order cursor')
  return page
}

export function validateStatementPage(page: CustomerStatementPage, cursor: CustomerStatementCursor | null) {
  checkPage(page, cursor)
  if (page.nextCursor && page.nextCursor.periodEnd !== null && !nonempty(page.nextCursor.periodEnd)) {
    throw new Error('Invalid statement cursor')
  }
  return page
}
