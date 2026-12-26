import { request } from './supabase'

export interface SetupScope {
  owner: string
  tenant: string
  code: string
  label: string
  employee: string
}
interface Membership {
  auth_user_id: string
  tenant_id: string
  hr_employee_id: string | null
  tenant: { id: string; tenant_name: string; tenant_code: string; status: string } | null
}

// Test-only tools must never infer a tenant from local storage, a page query or display text.
export async function setupScope(token: string, expectedOwner?: string): Promise<SetupScope | null> {
  const { id } = await request<{ id: string }>('/auth/v1/user', {}, token, 'GET')
  if (!id || typeof id !== 'string' || (expectedOwner && expectedOwner !== id)) return null
  const select = 'auth_user_id,tenant_id,hr_employee_id,tenant:sys_tenant!sys_user_tenant_id_fkey(id,tenant_name,tenant_code,status)'
  const users = await request<Membership[]>('/rest/v1/sys_user?select=' + encodeURIComponent(select)
    + '&auth_user_id=eq.' + encodeURIComponent(id) + '&status=eq.1&deleted_at=is.null&limit=2', {}, token, 'GET')
  if (!Array.isArray(users) || users.length !== 1 || users[0]?.auth_user_id !== id) return null
  const user = users[0]
  const tenant = user.tenant
  if (!tenant || !tenant.id || tenant.id !== user.tenant_id || tenant.status !== '1' || !tenant.tenant_name ||
    typeof tenant.tenant_code !== 'string' || !/^qa-[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(tenant.tenant_code)) return null
  return { owner: id, tenant: tenant.id, code: tenant.tenant_code,
    label: tenant.tenant_name + ' · ' + tenant.tenant_code, employee: user.hr_employee_id || '' }
}
