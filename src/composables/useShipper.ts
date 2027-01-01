import { onShow } from '@dcloudio/uni-app'
import { computed, onScopeDispose, readonly, ref, shallowRef } from 'vue'
import { createLatestRequest } from '@mobile-core/latest-request'
import {
  createOrder, deleteItem, fetchDashboard, fetchOrder, fetchOrders, fetchSavedItems, fetchShipperProfile,
  fetchStatement, fetchStatementsPage, fetchStations, readUpdate, saveItem
} from '@/api/shipper/shipper'
import { ApiError, userMessage } from '@/api/supabase'
import type { CustomerStatementCursor, OrderCreated, OrderQuery, SavedItemInput, SavedItemKind, ShipmentDraft } from '@/api/types'
import { useAuthStore } from '@/stores/auth'

const shipmentRevision = ref(0)
const lastShipment = shallowRef<{ owner: string; receipt: OrderCreated }>()

/** Do not reuse another account's list or reload an unchanged tab on every show. */
export function useShipmentRefresh(refresh: () => Promise<void>) {
  const auth = useAuthStore()
  let shown: number | undefined
  onShow(() => {
    if (shown !== shipmentRevision.value) void refresh()
    else auth.guard()
  })
  return {
    invalidate() { shown = undefined },
    markShown() { shown = shipmentRevision.value }
  }
}

export function useShipper() {
  const auth = useAuthStore()
  const shipmentOwner = computed(() => auth.session?.user?.id)
  async function profile() {
    const owner = shipmentOwner.value
    const result = await auth.authenticated(fetchShipperProfile)
    if (owner && owner === shipmentOwner.value) auth.shipmentEntry = result.canCreate === true
    return result
  }
  async function dashboard() {
    const owner = shipmentOwner.value
    const result = await auth.authenticated(fetchDashboard)
    if (owner && owner === shipmentOwner.value) auth.shipmentEntry = result.profile.canCreate === true
    return result
  }
  return {
    auth,
    shipmentOwner,
    shipmentRevision: readonly(shipmentRevision),
    shipmentReceipt: (id: string) => {
      const recent = lastShipment.value
      return recent?.receipt.id === id && recent.owner === shipmentOwner.value ? recent.receipt : undefined
    },
    profile,
    dashboard,
    showShipment: computed(() => !auth.staff && auth.shipmentEntry === true),
    list: (query: OrderQuery) => auth.authenticated((token) => fetchOrders(token, query)),
    detail: (id: string) => auth.authenticated((token) => fetchOrder(token, id)),
    stations: () => auth.authenticated(fetchStations),
    readMessage: (id: string, createdAt: string) => auth.authenticated((token) => readUpdate(token, id, createdAt)),
    savedItems: (kind: SavedItemKind) => auth.authenticated((token) => fetchSavedItems(token, kind)),
    saveItem: (kind: SavedItemKind, input: SavedItemInput) => auth.authenticated((token) => saveItem(token, kind, input)),
    deleteItem: (kind: SavedItemKind, id: string) => auth.authenticated((token) => deleteItem(token, kind, id)),
    statementsPage: (cursor: CustomerStatementCursor | null) => auth.authenticated((token) => fetchStatementsPage(token, cursor)),
    statement: (id: string) => auth.authenticated((token) => fetchStatement(token, id)),
    create: async (requestId: string, draft: ShipmentDraft) => {
      const owner = shipmentOwner.value
      if (!(await profile()).canCreate) {
        throw new ApiError(403, 'SHIPPER_READ_ONLY')
      }
      if (!owner || shipmentOwner.value !== owner) throw new ApiError(401, '')
      const result = await auth.authenticated((token) => createOrder(token, requestId, draft))
      if (owner && owner === shipmentOwner.value) lastShipment.value = { owner, receipt: result }
      shipmentRevision.value++
      return result
    }
  }
}

export function usePageResource<T>(fetch: () => Promise<T>, fallback: string) {
  const data = shallowRef<T | null>(null)
  const busy = ref(false)
  const error = ref('')
  const requests = createLatestRequest()
  onScopeDispose(requests.invalidate)
  function reset() {
    requests.invalidate()
    data.value = null
    busy.value = false
    error.value = ''
  }
  async function load() {
    if (busy.value) return
    const isCurrent = requests.start()
    busy.value = true
    error.value = ''
    try {
      const result = await fetch()
      if (isCurrent()) data.value = result
    } catch (cause) {
      if (isCurrent()) {
        data.value = null
        error.value = userMessage(cause, fallback)
      }
    } finally {
      if (isCurrent()) busy.value = false
    }
  }
  // Pulling a picker must keep its rows and draft mounted. The picker owns the
  // refresh indicator and retry. A reset or a new selection retires the request.
  async function refresh(allowed: () => boolean) {
    if (busy.value || data.value === null || !allowed()) return
    const isCurrent = requests.start()
    try {
      const next = await fetch()
      if (isCurrent() && allowed()) data.value = next
    } catch (cause) {
      if (isCurrent() && allowed()) throw cause
    }
  }
  return { data, busy, error, load, reset, refresh }
}
