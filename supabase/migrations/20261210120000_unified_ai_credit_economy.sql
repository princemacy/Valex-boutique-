-- VAlex unified AI credit economy.
-- One fungible balance per account side: buyer chat credits; seller general credits.
-- Free plan refreshes every 30 days: buyer 50 credits, seller 65 credits.
-- Pro refreshes every 30 days with substantially larger finite grants:
-- buyer personal 500, buyer shared 900, seller personal 450, seller shared 900.
-- Existing server-side credit_costs determine the cost of every operation.

create or replace function private.credit_ensure_free_cycle(p_user uuid, p_side text)
returns void
language plpgsql
security definer
set search_path = 'public', 'private', 'pg_temp'
as $function$
declare
  v_start timestamptz := now();
  v_end timestamptz := now() + interval '30 days';
  v_id uuid;
  v_lot uuid;
  v_amount integer;
  v_kind text;
begin
  if p_side not in ('buyer','seller') then return; end if;
  if exists (
    select 1 from public.credit_cycles
    where user_id = p_user and side = p_side and cycle_end > now()
  ) then return; end if;

  insert into public.credit_cycles(user_id, side, plan, cycle_start, cycle_end)
  values (p_user, p_side, 'free', v_start, v_end)
  on conflict do nothing returning id into v_id;
  if v_id is null then return; end if;

  v_amount := case when p_side = 'buyer' then 50 else 65 end;
  v_kind := case when p_side = 'buyer' then 'chat' else 'general' end;

  insert into public.credit_lots(user_id, side, kind, source, amount, remaining, expires_at, reason, grant_key)
  values (p_user, p_side, v_kind, 'included', v_amount, v_amount, v_end,
          'Plan gratuit - credits IA unifies',
          'free:'||p_user||':'||p_side||':unified:'||to_char(v_start,'YYYYMMDDHH24MISS'))
  on conflict (grant_key) do nothing returning id into v_lot;

  if v_lot is not null then
    insert into public.credit_movements(user_id, side, kind, lot_id, delta, reason)
    values (p_user, p_side, v_kind, v_lot, v_amount, 'grant:free_unified');
  end if;
end
$function$;

create or replace function private.pro_grant_included(p_sub uuid, p_prefix text)
returns void
language plpgsql
security definer
set search_path = 'public', 'private', 'pg_temp'
as $function$
declare
  s record;
  p record;
  v_exp timestamptz;
  v_grp uuid;
  v_amount integer;
  v_kind text;
begin
  select * into s from public.pro_subscriptions where id = p_sub;
  if not found then return; end if;
  select * into p from public.pro_plans where code = s.plan_code and side = s.side;
  if not found then return; end if;

  v_exp := s.expires_at + interval '72 hours';
  v_grp := case when p.shared then s.id else null end;

  -- Combine chat + photo into one seller balance; buyers already use one chat pool.
  v_amount := case when p.side = 'seller' then p.inc_chat + p.inc_photo else p.inc_chat end;
  v_kind := case when p.side = 'seller' then 'general' else 'chat' end;
  if v_amount > 0 then
    perform public.svc_credit_grant(
      s.owner_id, p.side, v_kind, 'included', v_amount, v_exp,
      'Plan '||p.code||' - credits IA unifies',
      p_prefix||':unified', v_grp
    );
  end if;

  -- Visual and voice features now debit the unified credit wallet instead.
  delete from public.pro_quotas where subscription_id = p_sub;
end
$function$;

insert into public.credit_costs(code, side, kind, label, cost_min, cost_max, active)
values
  ('buyer_support','buyer','chat','Support IA',1,1,true),
  ('buyer_translate','buyer','chat','Traduction IA',1,1,true),
  ('seller_moderate','seller','chat','Modération IA',1,1,true),
  ('seller_fraud_scan','seller','chat','Analyse anti-fraude IA',2,2,true),
  ('seller_shop_layout','seller','chat','Mise en page IA Pro',5,5,true)
on conflict (code)
do update set side = excluded.side, kind = excluded.kind, label = excluded.label, cost_min = excluded.cost_min, cost_max = excluded.cost_max, active = true;

-- Plan credit amounts are finite per 30-day subscription cycle.
update public.pro_plans set inc_chat = 500, inc_photo = 0, quota_visual = 0, quota_voice_min = 0
where code = 'buyer_personal' and side = 'buyer';
update public.pro_plans set inc_chat = 900, inc_photo = 0, quota_visual = 0, quota_voice_min = 0
where code = 'buyer_shared' and side = 'buyer';
update public.pro_plans set inc_chat = 450, inc_photo = 0, quota_visual = 0, quota_voice_min = 0
where code = 'seller_personal' and side = 'seller';
update public.pro_plans set inc_chat = 900, inc_photo = 0, quota_visual = 0, quota_voice_min = 0
where code = 'seller_shared' and side = 'seller';

revoke all on function private.credit_ensure_free_cycle(uuid,text) from public, anon, authenticated;
grant execute on function private.credit_ensure_free_cycle(uuid,text) to service_role;
revoke all on function private.pro_grant_included(uuid,text) from public, anon, authenticated;
grant execute on function private.pro_grant_included(uuid,text) to service_role;
