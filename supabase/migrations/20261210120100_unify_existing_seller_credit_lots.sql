-- Complete seller unified-pool migration: merge existing balances and shared member caps.
create or replace function private.group_allowance(p_user uuid, p_group uuid, p_kind text)
returns integer
language plpgsql
stable
security definer
set search_path = 'pg_catalog', 'pg_temp'
as $function$
declare
  s record;
  m record;
  v_pool integer;
  v_lim integer;
  v_used integer;
begin
  select * into s from public.pro_subscriptions where id = p_group;
  if not found then return 0; end if;
  if p_user = s.owner_id then return 1000000000; end if;

  select * into m from public.pro_members
   where subscription_id = p_group and user_id = p_user;
  if not found or m.status <> 'active' or s.status not in ('active','grace') then
    return 0;
  end if;

  select coalesce(sum(lt.amount),0)::integer into v_pool
    from public.credit_lots lt
   where lt.group_id = p_group
     and (lt.kind = p_kind or (s.side = 'seller' and p_kind in ('chat','photo') and lt.kind = 'general'))
     and (lt.expires_at is null or lt.expires_at > now())
     and ((lt.source = 'included' and lt.created_at >= s.cycle_start)
          or lt.source in ('promo','sponsored'));

  v_lim := coalesce(m.member_limit, ceil(v_pool * 0.4)::integer);

  select greatest(coalesce(-sum(mv.delta),0),0)::integer into v_used
    from public.credit_movements mv
    join public.credit_lots lt on lt.id = mv.lot_id
   where lt.group_id = p_group
     and (lt.kind = p_kind or (s.side = 'seller' and p_kind in ('chat','photo') and lt.kind = 'general'))
     and mv.user_id = p_user
     and (mv.reason like 'reserve:%' or mv.reason like 'release:%')
     and (lt.expires_at is null or lt.expires_at > now())
     and ((lt.source = 'included' and lt.created_at >= s.cycle_start and mv.created_at >= s.cycle_start)
          or lt.source in ('promo','sponsored'));

  return greatest(v_lim - v_used,0);
end
$function$;

-- Reclassifying lots changes only their category, never amount or remaining credits.
update public.credit_lots
   set kind = 'general'
 where side = 'seller' and kind in ('chat','photo');
