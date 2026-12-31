import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { photoFormat, type MobileFile } from '@mobile-core/mobile-file-picker'
import { localIsoCalendarDate } from '@mobile-core/iso-calendar-date'
import { createRecordId } from '@mobile-core/record-id'
import { read } from './business'
import { ApiError, request, SUPABASE_KEY, SUPABASE_URL } from './supabase'

const root = '/storage/v1/object/public/attachments/'
const canonical = (import.meta.env.VITE_SUPABASE_URL || SUPABASE_URL).replace(/\/+$/, '')
const documents: Record<string, string> = {
  pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}
export const fileLimit = 20 * 1024 * 1024
export const photoAccept = '.jpg,.jpeg,.png,.webp,.gif'
export const fileAccept = photoAccept + ',.pdf,.doc,.docx,.xls,.xlsx'

export function attachmentPath(url: string) {
  const base = [canonical, SUPABASE_URL].find(endpoint => endpoint && url.startsWith(endpoint + root))
  if (!base) return ''
  const path = url.slice((base + root).length)
  return /^[a-z0-9_/-][a-z0-9._/-]*$/i.test(path) && !path.includes('..') && !path.startsWith('/') ? path : ''
}
export function attachmentPreview(url: string) {
  const path = attachmentPath(url)
  return path ? SUPABASE_URL + root + path : ''
}
function invalid(message: string): never { throw new ApiError(400, 'FILE_INVALID', message) }

function fileType(bytes: ArrayBuffer, name: string, imagesOnly: boolean) {
  const suffix = name.split('.').pop()?.toLowerCase() || ''
  if (!imagesOnly && Object.prototype.hasOwnProperty.call(documents, suffix)) {
    const header = new Uint8Array(bytes)
    const signature = suffix === 'pdf' ? [37, 80, 68, 70, 45]
      : suffix.endsWith('x') ? [80, 75, 3, 4] : [208, 207, 17, 224, 161, 177, 26, 225]
    if (!signature.every((value, i) => header[i] === value)) invalid('文件内容与扩展名不符，请检查后重新选择。')
    return { suffix, mime: documents[suffix] }
  }
  try { return photoFormat(bytes) }
  catch { return invalid(imagesOnly ? '请选择 JPG、PNG、WebP 或 GIF 图片。' : '请选择图片、PDF、Word 或 Excel 文件。') }
}

const certificationBucket = 'tms-company-certification-private'
async function store(token: string, path: string, data: ArrayBuffer, mime: string, bucket = 'attachments') {
  return new Promise<void>((resolve, reject) => {
    uni.request({
      url: SUPABASE_URL + '/storage/v1/object/' + bucket + '/' + path, data, method: 'POST', timeout: 90000,
      header: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + token, 'Content-Type': mime, 'x-upsert': String(bucket === 'attachments') },
      success: ({ statusCode }) => statusCode >= 200 && statusCode < 300 ? resolve() : reject(new ApiError(statusCode, 'FILE_UPLOAD')),
      fail: () => reject(new ApiError(0, 'FILE_UPLOAD'))
    })
  })
}

type CertificationBucket = typeof certificationBucket | 'tms-driver-private'
export async function uploadCertificateFile(token: string, tenant: string, uid: string, file: MobileFile, document: boolean,
  bucket: CertificationBucket = certificationBucket) {
  if (![tenant, uid].every(id => /^[a-f0-9-]{36}$/.test(id))) throw new ApiError(403, '')
  if (!file.size || file.size > 15 * 1024 * 1024) invalid('请上传 15 MB 以内的非空文件。')
  const bytes = await file.arrayBuffer()
  const { suffix, mime } = fileType(bytes, file.name, !document)
  if (bytes.byteLength !== file.size || !['jpg', 'png', 'webp'].includes(suffix) && !(document && suffix === 'pdf')) {
    invalid('请核对文件格式和大小。')
  }
  const path = [tenant, uid, createRecordId() + '.' + suffix].join('/')
  await store(token, path, bytes, mime, bucket)
  return path
}

export async function certificatePreview(token: string, tenant: string, path: string, bucket: CertificationBucket = certificationBucket) {
  if (!path.startsWith(tenant + '/') || !/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/.test(path)) {
    throw new ApiError(403, '')
  }
  const result = await request<{ signedURL: string }>('/storage/v1/object/sign/' + bucket + '/' + path, { expiresIn: 900 }, token)
  if (!result.signedURL?.startsWith('/object/sign/' + bucket + '/' + path + '?token=')) throw new ApiError(403, '')
  return SUPABASE_URL + '/storage/v1' + result.signedURL
}

// Match Web Pro's hash, storage directory and public URL even when WeChat transports via a proxy.
export async function uploadAttachment(token: string, uid: string, tenant: string, file: MobileFile,
  imagesOnly: boolean, current: () => boolean) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(tenant)) invalid('请先选择单据所属企业。')
  if (!file.size || file.size > fileLimit || !file.name.trim() || file.name.length > 200 || /[\\/\u0000-\u001f]/.test(file.name)) {
    invalid('请检查文件名，并选择 20 MB 以内的非空文件。')
  }
  const bytes = await file.arrayBuffer()
  if (bytes.byteLength !== file.size) invalid('文件已变更，请重新选择。')
  const { suffix, mime } = fileType(bytes, file.name, imagesOnly)
  const hash = bytesToHex(sha256(new Uint8Array(bytes)))
  const actors = await read(token, 'sys_user', {
    select: 'tenant_id,user_name,nick_name', auth_user_id: 'eq.' + uid, deleted_at: 'is.null', status: 'eq.1', limit: 2
  })
  if (!current() || actors.length !== 1 || actors[0].tenant_id !== tenant) throw new ApiError(403, '')
  const author = String(actors[0].user_name || actors[0].nick_name || '')
  async function find() {
    const [row] = await read(token, 'sys_attachment', {
      select: 'url,origin_name', tenant_id: 'eq.' + tenant, hash: 'eq.' + hash, order: 'create_time.desc', limit: 1
    })
    if (!row) return
    const url = String(row.url || '')
    const path = attachmentPath(url)
    if (!path.startsWith(tenant + '/') || !path.split('/').pop()?.startsWith(hash + '.') ||
      !new RegExp('\\.' + (suffix === 'jpg' ? 'jpe?g' : suffix) + '$', 'i').test(path)) invalid('无法核对已有附件，请联系管理员。')
    return { url, name: String(row.origin_name || file.name) }
  }
  const existing = await find()
  if (existing) return existing
  const directory = tenant + '/' + localIsoCalendarDate(Date.now()).replace(/-/g, '/')
  const objectName = hash + '.' + suffix
  const path = directory + '/' + objectName
  if (!current()) throw new ApiError(403, '')
  await store(token, path, bytes, mime)
  if (!current()) throw new ApiError(403, '')
  const url = canonical + root + path
  await request('/rest/v1/sys_attachment', {
    tenant_id: tenant, storage_mode: 'supabase', origin_name: file.name, object_name: objectName, hash,
    mime_type: mime, storage_path: directory, suffix, size_byte: file.size, size_info: (file.size / 1024).toFixed(2) + ' KB',
    url, create_by: author, update_by: author, remark: ''
  }, token)
  const saved = await find()
  if (!saved || saved.url !== url) invalid('未确认附件保存结果，请重新选择以核对。')
  return saved
}

export async function attachmentNames(token: string, urls: string[]) {
  const valid = urls.filter(url => attachmentPath(url)).slice(0, 12)
  if (!valid.length) return {}
  const entries = await read(token, 'sys_attachment', { select: 'url,origin_name', url: 'in.(' + valid.map(url => '"' + url + '"').join(',') + ')' })
  return Object.fromEntries(entries.filter(item => valid.includes(String(item.url)) && item.origin_name)
    .map(item => [String(item.url), String(item.origin_name)]))
}
