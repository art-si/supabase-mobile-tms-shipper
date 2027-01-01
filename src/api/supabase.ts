import { requestSupabaseData } from '@mobile-core/supabase-rest'
import { runtimeFailure } from '@mobile-core/runtime-failure'
import { parseLoginAccount } from '@mobile-core/account'
import { authErrorCode, refreshGrantPath } from '@mobile-core/session-snapshot'
import type { Session } from './types'
import { numberRuleMessage } from '@/utils/records/number-rule'

const URL = (
  // #ifdef MP-WEIXIN
  import.meta.env.VITE_SUPABASE_MP_URL ||
  // #endif
  import.meta.env.VITE_SUPABASE_URL || ''
).replace(/\/+$/, '')
const KEY = import.meta.env.VITE_SUPABASE_KEY?.trim() || ''

export { URL as SUPABASE_URL, KEY as SUPABASE_KEY }
export const hasSupabaseConfig = Boolean(URL && KEY)

const errorMessages: Record<string, string> = {
  invalid_credentials: '手机号、邮箱或密码不正确。',
  invalid_account: '请输入有效的手机号或邮箱。',
  AMBIGUOUS_ACCOUNT: '该手机号对应多个账号，请使用邮箱登录。',
  WORKFLOW_NOT_CONFIGURED: '此业务尚未启用审批流程。请联系管理员配置后再提交。',
  email_not_confirmed: '请验证邮箱后再登录。',
  phone_not_confirmed: '请验证手机号后再登录。',
  SHIPPER_NOT_BOUND: '此账号尚未开通货主服务，请联系物流服务商。',
  SHIPPER_READ_ONLY: '当前账号可以查单；提交发货委托请联系服务商开通。',
  SHIPPER_ORDER_NOT_FOUND: '找不到这张订单，请返回订单列表。',
  SHIPPER_RECORD_NOT_FOUND: '此记录已变更或不可查看。',
  SHIPPER_ORDER_INPUT: '请核对站点、收发货信息和货物数量。',
  SHIPPER_NUMBER_RULE: '服务商尚未启用运输单自动编号，请联系服务商。',
  SHIPPER_REQUEST_USED: '这次提交已处理，请到订单列表核对。',
  SHIPPER_UNAVAILABLE: '货主服务暂时不可用，请稍后重试。'
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly networkMessage?: string) {
    super(code)
    this.name = 'ApiError'
  }
}

export function userMessage(error: unknown, fallback = '请求失败，请稍后重试。'): string {
  if (!(error instanceof ApiError)) return fallback
  const known = Object.prototype.hasOwnProperty.call(errorMessages, error.code) ? errorMessages[error.code] : undefined
  if (known) return known
  if (error.status === 401) return '登录已过期，请重新登录。'
  if (error.status === 403 || error.code === '42501') return '账号暂无此项权限，请联系管理员。'
  if (error.status === 429) return '操作过于频繁，请稍后再试。'
  if (error.status === 404 && error.code === 'NOT_FOUND') return '货主服务尚未发布，请联系服务商。'
  return error.networkMessage ?? fallback
}

export function request<T>(path: string, data: object = {}, token?: string, method: 'POST' | 'GET' = 'POST', tenantId?: string): Promise<T> {
  if (!hasSupabaseConfig) {
    return Promise.reject(new ApiError(0, '', '尚未配置货主服务，请联系管理员。'))
  }
  return new Promise((resolve, reject) => {
    requestSupabaseData(path, {
      url: `${URL}${path}`,
      method,
      timeout: 15_000,
      header: {
        apikey: KEY,
        'Content-Type': 'application/json',
        ...(tenantId ? { 'x-art-tenant-scope': tenantId } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      data,
      success({ statusCode, data: body }) {
        if (statusCode >= 200 && statusCode < 300) {
          resolve(body as T)
        } else {
          const noFlow = path.startsWith('/rest/v1/rpc/') && statusCode === 400 &&
            (body as { message?: string } | null)?.message === '当前业务类型没有已启用的审批流程'
          reject(new ApiError(statusCode, noFlow ? 'WORKFLOW_NOT_CONFIGURED' : authErrorCode(body),
            path.startsWith('/rest/v1/rpc/') ? numberRuleMessage(body) : undefined))
        }
      },
      fail(failure) {
        const message = runtimeFailure(failure) === 'domain'
          ? '小程序请求域名尚未配置，请联系管理员。'
          : '网络连接失败，请检查网络后重试。'
        reject(new ApiError(0, '', message))
      }
    })
  })
}

export async function loginWithPassword(identifier: string, password: string) {
  const account = parseLoginAccount(identifier)
  if (!account) throw new ApiError(400, 'invalid_account')
  const passwordEndpoint = '/auth/v1/token?grant_type=password'
  if (account.type === 'email') return request<Session>(passwordEndpoint, { email: account.value, password })

  // TMS login phones belong to customer or staff profiles. Only the server
  // can disambiguate those identities before checking the password.
  const phone = account.local.replace(/^\+86(?=1\d{10}$)/, '')
  const result = await request<{ session: Session }>('/functions/v1/login-with-phone', { app: 'shipper', phone, password }, KEY)
  if (!result?.session?.access_token) throw new ApiError(502, 'INVALID_LOGIN_SESSION', '登录服务暂时不可用，请稍后重试。')
  return result.session
}

export async function exchangeWechatPhoneCode(phoneCode: string) {
  const session = await request<Session>('/functions/v1/mobile-wechat-auth', { app: 'shipper', phoneCode }, KEY)
  if (
    typeof session?.access_token !== 'string' || !session.access_token ||
    typeof session.refresh_token !== 'string' || !session.refresh_token ||
    !Number.isFinite(session.expires_in) || session.expires_in <= 0 ||
    (session.expires_at !== undefined && (!Number.isFinite(session.expires_at) || session.expires_at <= 0)) ||
    typeof session.user?.id !== 'string' || !session.user.id
  ) throw new ApiError(502, 'INVALID_LOGIN_SESSION')
  return session
}

export async function bindWechatPhoneCode(phoneCode: string, token: string) {
  const result = await request<{ bound?: boolean }>('/functions/v1/mobile-wechat-auth', { app: 'shipper', action: 'bind', phoneCode }, token)
  if (result?.bound !== true) throw new ApiError(502, 'WECHAT_PHONE_UNAVAILABLE')
}

export const refreshToken = (refresh_token: string) =>
  request<Session>(refreshGrantPath, { refresh_token })

export function fetchAccountUser(token: string) {
  return request<{ id: string; user_metadata?: Record<string, unknown> }>('/auth/v1/user', {}, token, 'GET')
}

export const revokeSession = (token: string) => request<void>('/auth/v1/logout?scope=local', {}, token)

export function receiptUrl(path: string) {
  return `${URL}/storage/v1/object/public/attachments/${path.split('/').map(encodeURIComponent).join('/')}`
}
