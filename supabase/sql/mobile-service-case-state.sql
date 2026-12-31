-- Uni request does not support PATCH on all targets. Keep Web's SELECT and UPDATE policies in force.
create or replace function public.tms_mobile_change_service_case_state(
  p_id uuid, p_expected text, p_status text
) returns text
language plpgsql security invoker
set search_path = ''
as $$
declare
  next_state text;
begin
  if auth.uid() is null then
    raise exception '请先登录' using errcode='42501';
  end if;
  if p_expected not in ('pending','replied') or p_status not in ('replied','closed')
     or p_status is null or p_expected is null or p_status = p_expected then
    raise exception '服务单状态无效' using errcode='22023';
  end if;
  update public.tms_service_case as c
     set status = p_status, update_time = now()
   where c.id = p_id and c.status = p_expected
     and (p_status = 'closed' or exists (
       select 1 from public.tms_service_case_reply as r
       where r.tenant_id = c.tenant_id and r.service_case_id = c.id
     ))
  returning c.status into next_state;
  if not found then
    raise exception '请刷新服务单并检查状态和权限' using errcode='P0002';
  end if;
  return next_state;
end
$$;
revoke all on function public.tms_mobile_change_service_case_state(uuid,text,text) from public, anon;
grant execute on function public.tms_mobile_change_service_case_state(uuid,text,text) to authenticated;
