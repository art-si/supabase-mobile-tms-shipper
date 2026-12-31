import { rpc, type StaffMessage } from '../staff/staff'
import { isWorkspaceKey, MASTER_DATA, staffWorkspaceUrl, WORKSPACES, type WorkspaceKey } from '@/utils/workspace'

function recordId(value: unknown) {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : ''
}

export function relatedWorkspace(message: StaffMessage, permits: (key: WorkspaceKey) => boolean) {
  const query = message.routeQuery
  let key = Object.keys(WORKSPACES).filter(isWorkspaceKey).find(key => WORKSPACES[key].path === message.routePath)
  const id = recordId(query?.recordId ?? query?.id ?? query?.waybillId ?? query?.orderId)
  if (key === 'open' && (query?.id || query?.orderId)) key = 'pending'
  if (!key || !permits(key)) return
  let url = staffWorkspaceUrl(key)
  if (id && MASTER_DATA.includes(key)) url = '/pages/mine/MasterRecord?key=' + key + '&id=' + id
  if (id && (key === 'pending' || key === 'loaded')) url = '/pages/order/Dispatch?mode=' + key + '&id=' + id
  if (message.routePath === '/tms/basic-data/contract' && recordId(query?.contractId)) url += '&id=' + recordId(query?.contractId)
  if (key === 'approval' && recordId(query?.instanceId)) {
    const tab = query?.tab === 'handled' || query?.tab === 'initiated' ? query.tab : 'pending'
    url += '&id=' + recordId(query?.instanceId) + '&tab=' + tab
  }
  return { title: WORKSPACES[key].title, url }
}

export function certificateTarget(message: StaffMessage) {
  if (message.routePath !== '/vms/certificate-center') return
  const query = message.routeQuery
  return readCertificateTarget(query?.certificateId, query?.subjectType, query?.subjectId)
}

export function readCertificateTarget(rawId: unknown, subjectType: unknown, rawSubjectId: unknown) {
  const id = recordId(rawId)
  const subjectId = recordId(rawSubjectId)
  if (id && subjectId && (subjectType === 'driver' || subjectType === 'vehicle')) return { id, subjectType, subjectId }
}

export type CertificateTarget = NonNullable<ReturnType<typeof certificateTarget>>
export interface MessageCertificate {
  id: string; subjectType: string; subjectId: string; subjectLabel: string; expiresOn: string;
  responsibleName: string; status: string; sourceKind?: string; certificateType: string
  responsibleUserId?: string | null; renewalOfId?: string | null
}

function reminderFields({ id, subjectType, subjectId, subjectLabel, expiresOn, responsibleName, status, sourceKind,
  certificateType, responsibleUserId, renewalOfId }: MessageCertificate) {
  return { id, subjectType, subjectId, subjectLabel, expiresOn, responsibleName, status, sourceKind,
    certificateType, responsibleUserId, renewalOfId }
}

export async function fetchMessageCertificate(token: string, target: CertificateTarget) {
  const pageSize = 25
  for (let offset = 0;; offset += pageSize) {
    const result = await rpc<{ records: MessageCertificate[]; total: number }>(token, 'vms_list_certificates_secure', {
      p_from: offset, p_to: offset + pageSize - 1, p_subject_type: target.subjectType, p_subject_id: target.subjectId,
      p_status: null, p_keyword: null
    })
    const record = result.records.find(row => row.id === target.id && row.subjectId === target.subjectId && row.subjectType === target.subjectType)
    if (record) return reminderFields(record)
    if (result.records.length < pageSize || offset + pageSize >= result.total) return null
  }
}

export const handleMessageCertificate = (token: string, id: string) =>
  rpc<MessageCertificate>(token, 'vms_mark_certificate_handled_secure', { p_id: id }).then(reminderFields)
