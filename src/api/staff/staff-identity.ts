import { request } from '../supabase'

// Same staff profile and tenant relationship used by the Web user center.
export async function fetchStaffIdentity(token: string, owner: string) {
  const select = 'nick_name,user_name,avatar,tenant:sys_tenant!sys_user_tenant_id_fkey(tenant_name)'
  const rows = await request<Array<{
    nick_name?: string; user_name?: string; avatar?: string; tenant?: { tenant_name?: string } | null
  }>>('/rest/v1/sys_user?select=' + encodeURIComponent(select) + '&auth_user_id=eq.' + encodeURIComponent(owner)
    + '&status=eq.1&deleted_at=is.null&limit=2', {}, token, 'GET')
  const person = Array.isArray(rows) && rows.length === 1 ? rows[0] : undefined
  return { displayName: person?.nick_name?.trim() || person?.user_name?.trim() || '',
    avatarUrl: person?.avatar, customerName: '', tenantName: person?.tenant?.tenant_name?.trim() || '' }
}
