import { rpc } from './staff'
import { ApiError } from '../supabase'
import type { CertificateTarget, MessageCertificate } from '../messages/message-links'

const types: Record<string, string> = {
  driver_license: '驾驶证', identity_card: '身份证', professional_qualification: '从业资格证',
  vehicle_registration: '行驶证', road_transport: '道路运输证', compulsory_insurance: '交强险',
  commercial_insurance: '商业险', vehicle_tax: '车船税', annual_inspection: '车辆年检'
}
export const certificateTypeName = (code: string) => types[code] || '证件'
export type RenewalForm = { number: string; expires: string; issued: string; starts: string; responsible: string }

export async function renewalRecords(token: string, target: CertificateTarget) {
  let original: MessageCertificate | undefined
  let renewal: MessageCertificate | undefined
  const size = 25
  for (let offset = 0;; offset += size) {
    const result = await rpc<{ records: MessageCertificate[]; total: number }>(token, 'vms_list_certificates_secure', {
      p_from: offset, p_to: offset + size - 1, p_subject_type: target.subjectType, p_subject_id: target.subjectId, p_status: null, p_keyword: null
    })
    for (const row of result.records) {
      if (row.subjectType !== target.subjectType || row.subjectId !== target.subjectId || (row.sourceKind && row.sourceKind !== 'certificate')) continue
      if (row.id === target.id) original = row
      if (row.renewalOfId === target.id) renewal = row
    }
    if ((original && renewal) || result.records.length < size || offset + size >= result.total) break
  }
  if (!original || !Object.prototype.hasOwnProperty.call(types, original.certificateType)) throw new ApiError(404, '')
  return { original, renewal: renewal?.certificateType === original.certificateType ? renewal : undefined }
}

export async function renewalOwners(token: string, target: CertificateTarget) {
  const users = await rpc<Array<{ id: string; nickName?: string; userName?: string }>>(token, 'vms_list_certificate_responsible_options_secure', {
    p_subject_id: target.subjectId, p_subject_type: target.subjectType
  })
  return users.flatMap(user => user.id && (user.nickName || user.userName) ? [{ id: user.id, name: user.nickName || user.userName || '' }] : [])
}

export async function createRenewal(token: string, original: MessageCertificate, form: RenewalForm) {
  const record = await rpc<MessageCertificate>(token, 'vms_save_certificate_secure', {
    p_id: null,
    p_payload: { renewal_of_id: original.id, subject_type: original.subjectType, subject_id: original.subjectId,
      certificate_type: original.certificateType, certificate_no: form.number.trim(), expires_on: form.expires,
      issue_date: form.issued || null, valid_from: form.starts || null, responsible_user_id: form.responsible }
  })
  if (!record.id || record.id === original.id || record.renewalOfId !== original.id || record.subjectId !== original.subjectId ||
      record.subjectType !== original.subjectType || record.certificateType !== original.certificateType || record.expiresOn !== form.expires) {
    throw new ApiError(502, '')
  }
  return record
}
