import { createModuleInbox } from '@mobile-core/module-inbox'
import { showMobileNotice } from '@mobile-core/mobile-notice'
import { useAuthStore } from '@/stores/auth'
import { isWorkspaceKey, type WorkspaceKey } from './workspace'

// Only the tools exposed by each source application may be requested.
const tools: Record<string, WorkspaceKey[]> = {
  tms: [
    'pending', 'loaded', 'pickupAppointment', 'deliveryAppointment', 'exceptions', 'delivery',
    'waybillList', 'orderQuery', 'driverQuery', 'driver', 'driverCertification',
    'companyCertification', 'blacklist', 'serviceCase'
  ],
  vms: ['vehicle', 'trailer'],
  fms: [
    'travel', 'loan', 'reimbursement', 'repayment', 'receipt', 'refund', 'customerSettlement',
    'paymentRequest', 'payment', 'carrierSettlement', 'invoice'
  ]
}
const guardPath = '/pages/workspace/index?staff=1&key='
let requestedBy: string | undefined
let opening: { url: string; owner: string } | undefined
const inbox = createModuleInbox(({ kind, source, key }) => {
  if (kind !== 'staff' || !Object.prototype.hasOwnProperty.call(tools, source) ||
    !isWorkspaceKey(key) || !tools[source].includes(key)) return ''
  const auth = useAuthStore()
  requestedBy = auth.active ? (auth.staff ? auth.user?.id ?? '' : '') : undefined
  return guardPath + key
})

// A signed-out request is bound to the first successful login. A signed-in
// request stays bound to the original employee, even during navigation.
export function takeStaffEntry() {
  const auth = useAuthStore()
  if (!auth.active) return ''
  const url = inbox.take()
  if (url) opening = { url, owner: auth.staff ? requestedBy ?? auth.user?.id ?? '' : '' }
  return url
}

export function receiveStaffEntry() {
  inbox.receive()
  const pages = getCurrentPages()
  const route = pages[pages.length - 1]?.route
  if (!route || route === 'pages/login/index' || route === '/pages/login/index') return
  const url = takeStaffEntry()
  if (!url) return
  const entry = opening
  uni.navigateTo({ url, fail() {
    if (opening === entry) opening = undefined
    showMobileNotice({ title: '暂时无法打开业务，请返回后重试。', kind: 'error' })
  } })
}

export function claimStaffEntry(key: WorkspaceKey | undefined) {
  const entry = opening
  opening = undefined
  const auth = useAuthStore()
  return () => !!key && !!entry?.owner && entry.url === guardPath + key &&
    auth.active && auth.staff && auth.user?.id === entry.owner
}
