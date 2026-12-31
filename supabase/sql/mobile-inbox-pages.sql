-- Mobile message history uses the same recipient, tenant and category rules as the header.
create or replace function public.get_my_notification_page(
  p_unread_only boolean default false, p_before_time timestamptz default null, p_before_id uuid default null
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $page$
declare
  recipient uuid := app_private.current_app_user_id();
  tenant uuid := app_private.current_user_tenant_id();
  result jsonb;
begin
  if auth.uid() is null or recipient is null or tenant is null then
    raise exception '当前登录用户未绑定业务账号' using errcode = '42501';
  end if;
  if (p_before_time is null) <> (p_before_id is null) then
    raise exception '消息分页游标不完整' using errcode = '22023';
  end if;
  with page as materialized (
    select n.id, n.create_time, jsonb_build_object('id', n.id, 'category', n.category, 'title', n.title,
      'content', n.content, 'createdAt', n.create_time, 'isRead', n.is_read,
      'routePath', n.route_path, 'routeQuery', n.route_query) as item
    from public.sys_notification n
    where n.tenant_id = tenant and n.recipient_user_id = recipient
      and (n.category in ('notice','message') or (n.category = 'todo' and not n.is_read))
      and (not coalesce(p_unread_only,false) or (n.category in ('notice','message') and not n.is_read))
      and (p_before_time is null or (n.create_time,n.id) < (p_before_time,p_before_id))
    order by n.create_time desc,n.id desc limit 31
  ), visible as (select * from page order by create_time desc,id desc limit 30)
  select jsonb_build_object(
    'items',coalesce(jsonb_agg(v.item order by v.create_time desc,v.id desc),'[]'::jsonb),
    'nextCursor',case when (select count(*) from page) > 30 then
      (select jsonb_build_object('createdAt',create_time,'id',id) from visible order by create_time,id limit 1) end,
    'unread',(select count(*) from public.sys_notification n where n.tenant_id=tenant and n.recipient_user_id=recipient
      and n.category in ('notice','message') and not n.is_read)
  ) into result from visible v;
  return result;
end
$page$;
revoke all on function public.get_my_notification_page(boolean,timestamptz,uuid) from public, anon;
grant execute on function public.get_my_notification_page(boolean,timestamptz,uuid) to authenticated;

-- The existing Edge verifies the live session. Its service-only dispatcher validates
-- the customer binding before passing this record to the private helper.
create or replace function tms_shipper_private.messages_page(
  account tms_shipper_private.accounts, unread_only boolean, before_time timestamptz, before_id uuid
) returns jsonb
language plpgsql stable security invoker set search_path = '' as $customer$
declare
  result jsonb;
begin
  if (before_time is null) <> (before_id is null) then
    raise exception '消息分页游标不完整' using errcode='22023';
  end if;
  with updates as not materialized (
    select o.id,o.order_no,o.order_status,o.update_time,coalesce(m.seen_update_time>=o.update_time,false) as is_read
    from public.tms_order o
    left join tms_shipper_private.message_reads m on m.order_id=o.id and m.auth_user_id=account.auth_user_id
    where o.tenant_id=account.tenant_id and o.shipping_customer_id=account.customer_id
  ), page as materialized (
    select * from updates where (not coalesce(unread_only,false) or not is_read)
      and (before_time is null or (update_time,id)<(before_time,before_id))
    order by update_time desc,id desc limit 31
  ), visible as (select * from page order by update_time desc,id desc limit 30)
  select jsonb_build_object('items',coalesce(jsonb_agg(jsonb_build_object(
    'id',v.id,'orderNo',v.order_no,'status',v.order_status,'createdAt',v.update_time,'isRead',v.is_read
  ) order by v.update_time desc,v.id desc),'[]'::jsonb),
    'nextCursor',case when (select count(*) from page)>30 then
      (select jsonb_build_object('createdAt',update_time,'id',id) from visible order by update_time,id limit 1) end,
    'unread',(select count(*) from updates where not is_read)
  ) into result from visible v;
  return result;
end
$customer$;
revoke all on function tms_shipper_private.messages_page(tms_shipper_private.accounts,boolean,timestamptz,uuid)
  from public,anon,authenticated;

-- Retain the deployed dispatcher's other actions and the old array response for older clients.
do $install$
declare
  original text := pg_get_functiondef('public.tms_shipper_mobile(uuid,text,jsonb)'::regprocedure);
  branch text := E'  when ''messages'' then\n    return coalesce((';
  replacement text := $branch$  when 'messages' then
    if p_params->'page' = 'true'::jsonb then
      return tms_shipper_private.messages_page(v_account, p_params->'unreadOnly' = 'true'::jsonb, v_cursor_time, v_cursor_id);
    end if;
    return coalesce(($branch$;
begin
  if position('tms_shipper_private.messages_page(' in original) > 0 then return; end if;
  if position(branch in original) = 0 then raise exception '消息分支已变更，请核对部署版本'; end if;
  execute replace(original,branch,replacement);
end
$install$;
notify pgrst, 'reload schema';
