create table if not exists public.influencer_commission_payout_allocations (
  id uuid primary key default gen_random_uuid(),
  withdrawal_id uuid not null references public.withdrawal_requests(id) on delete restrict,
  commission_id uuid not null references public.influencer_commissions(id) on delete restrict,
  influencer_id uuid not null references public.profiles(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'reserved'
    check (status in ('reserved','paid','released')),
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  unique(withdrawal_id,commission_id)
);
create index if not exists influencer_payout_allocations_commission_idx
  on public.influencer_commission_payout_allocations(commission_id,status);
create index if not exists influencer_payout_allocations_user_idx
  on public.influencer_commission_payout_allocations(influencer_id,status,created_at desc);
alter table public.influencer_commission_payout_allocations enable row level security;
revoke all on public.influencer_commission_payout_allocations from anon,authenticated;
grant select on public.influencer_commission_payout_allocations to authenticated;
drop policy if exists influencer_payout_allocations_owner_read on public.influencer_commission_payout_allocations;
create policy influencer_payout_allocations_owner_read
on public.influencer_commission_payout_allocations
for select to authenticated
using (influencer_id=(select auth.uid()) or (select public.is_admin()));

create or replace function private.influencer_withdrawal_allocation_sync()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
begin
  if new.status is not distinct from old.status then
    return new;
  end if;

  if new.status='paid' then
    update public.influencer_commission_payout_allocations
    set status='paid',settled_at=now()
    where withdrawal_id=new.id and status='reserved';

    update public.influencer_commissions c
    set status='paid',updated_at=now()
    where c.status='available'
      and greatest(c.amount_cents-c.reversed_cents-c.offset_cents,0) > 0
      and (
        select coalesce(sum(a.amount_cents),0)
        from public.influencer_commission_payout_allocations a
        where a.commission_id=c.id and a.status='paid'
      ) >= greatest(c.amount_cents-c.reversed_cents-c.offset_cents,0);
  elsif new.status in ('rejected','failed') then
    update public.influencer_commission_payout_allocations
    set status='released',settled_at=now()
    where withdrawal_id=new.id and status='reserved';
  end if;
  return new;
end;
$$;
drop trigger if exists influencer_withdrawal_allocation_sync on public.withdrawal_requests;
create trigger influencer_withdrawal_allocation_sync
after update of status on public.withdrawal_requests
for each row execute function private.influencer_withdrawal_allocation_sync();

create or replace function public.withdrawal_request(
  p_amount_cents bigint,
  p_provider text,
  p_destination text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_fee bigint;
  v_net bigint;
  v_existing uuid;
  v_id uuid;
  v_acct uuid;
  v_clear uuid;
  v_lines jsonb;
  v_rev uuid;
  v_commission public.influencer_commissions%rowtype;
  v_reserved bigint;
  v_available bigint;
  v_take bigint;
  v_remaining bigint;
begin
  if me is null then
    raise exception 'Connectez-vous pour demander un retrait.';
  end if;
  if not exists(select 1 from public.shops where owner_id=me)
     and not exists (
       select 1 from public.influencer_commissions
       where influencer_id=me and status in ('available','pending')
     ) then
    raise exception 'Un retrait est reserve aux vendeurs et aux influenceurs ayant gagne une commission.';
  end if;

  perform private.take_limit('withdrawal_request',3,interval '1 hour');
  if p_amount_cents is null or p_amount_cents < 1000 then
    raise exception 'Montant de retrait minimal : 10 GDS.';
  end if;
  if p_provider not in ('moncash','natcash') then
    raise exception 'Fournisseur de retrait inconnu.';
  end if;
  if p_destination is null or length(regexp_replace(p_destination,'\D','','g')) < 8 then
    raise exception 'Numero de retrait invalide.';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    raise exception 'Cle d''idempotence invalide.';
  end if;

  select id into v_existing
  from public.withdrawal_requests where idempotency_key=p_idempotency_key;
  if v_existing is not null then return v_existing; end if;

  v_fee := (public.fee_quote('withdrawal',p_amount_cents,false,false)->>'total_fee_cents')::bigint;
  v_net := greatest(p_amount_cents-v_fee,0);
  v_acct := public.wallet_account_for(me);
  v_clear := public.platform_account('withdrawal_clearing');

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id',v_acct,'bucket','available','amount_cents',-p_amount_cents),
    jsonb_build_object('account_id',v_clear,'bucket','available','amount_cents',v_net),
    jsonb_build_object('account_id',public.platform_account('valex_revenue'),'bucket','available','amount_cents',v_fee)
  );

  v_rev := public.ledger_post(
    'withdrawal:'||p_idempotency_key,'withdrawal',p_amount_cents,v_lines,
    null,null,'Demande de retrait '||p_provider,me
  );

  insert into public.withdrawal_requests(
    user_id,amount_cents,fee_cents,net_cents,provider,
    destination_masked,idempotency_key
  ) values (
    me,p_amount_cents,v_fee,v_net,p_provider,
    '****'||right(regexp_replace(p_destination,'\D','','g'),4),
    p_idempotency_key
  ) returning id into v_id;

  -- Reserve influencer commissions used by this withdrawal, FIFO.
  v_remaining := p_amount_cents;
  for v_commission in
    select * from public.influencer_commissions
    where influencer_id=me and status='available' and ledger_tx_id is not null
    order by available_at,created_at
    for update
  loop
    exit when v_remaining<=0;
    select coalesce(sum(amount_cents),0) into v_reserved
    from public.influencer_commission_payout_allocations
    where commission_id=v_commission.id and status in ('reserved','paid');
    v_available := greatest(
      v_commission.amount_cents-v_commission.reversed_cents-
      v_commission.offset_cents-v_reserved,0
    );
    v_take := least(v_available,v_remaining);
    if v_take>0 then
      insert into public.influencer_commission_payout_allocations(
        withdrawal_id,commission_id,influencer_id,amount_cents
      ) values (v_id,v_commission.id,me,v_take);
      v_remaining := v_remaining-v_take;
    end if;
  end loop;

  return v_id;
end;
$$;

create or replace function public.withdrawal_decide(
  p_id uuid,
  p_status text,
  p_ref text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid;
  w record;
  v_lines jsonb;
  v_tx uuid;
begin
  me := public.require_role(array['admin','owner'],true);
  if p_status not in ('approved','processing','paid','rejected','failed') then
    raise exception 'Statut de retrait inconnu.';
  end if;

  select * into w from public.withdrawal_requests where id=p_id for update;
  if w.id is null then raise exception 'Retrait introuvable.'; end if;
  if w.status in ('paid','rejected','failed') then
    raise exception 'Ce retrait est deja clos.';
  end if;

  if p_status in ('rejected','failed') then
    -- A failed external payout must return the full amount, including the VAlex fee, to the wallet.
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id',public.platform_account('withdrawal_clearing'),
        'bucket','available','amount_cents',-w.net_cents),
      jsonb_build_object('account_id',public.platform_account('valex_revenue'),
        'bucket','available','amount_cents',-w.fee_cents),
      jsonb_build_object('account_id',public.wallet_account_for(w.user_id),
        'bucket','available','amount_cents',w.amount_cents)
    );
    v_tx := public.ledger_post(
      'withdrawal-return:'||w.id::text,'adjustment',w.amount_cents,v_lines,
      null,null,
      case when p_status='failed' then 'Retrait echoue : retour integral' else 'Retrait refuse : retour integral' end,
      me
    );
  end if;

  update public.withdrawal_requests
  set status=p_status,
      decided_by=me,
      decided_at=now(),
      paid_ref=coalesce(nullif(trim(p_ref),''),paid_ref),
      note=coalesce(nullif(trim(p_note),''),note)
  where id=w.id;

  perform public.log_security_event(
    'withdrawal_decision','warning','withdrawal',w.id::text,
    jsonb_build_object('status',p_status,'amount_cents',w.amount_cents)
  );
  return w.id;
end;
$$;

create or replace function public.influencer_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_result jsonb;
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if not exists (
    select 1 from public.influencer_applications
    where user_id=v_user and status='verified'
  ) then raise exception 'Espace reserve aux influenceurs verifies.'; end if;

  select jsonb_build_object(
    'client_referrals',(
      select count(*) from public.influencer_client_attributions where influencer_id=v_user
    ),
    'seller_invitations_sent',(
      select count(*) from public.influencer_shop_invitations where influencer_id=v_user
    ),
    'seller_invitations_pending',(
      select count(*) from public.influencer_shop_invitations
      where influencer_id=v_user and status='pending' and expires_at>now()
    ),
    'seller_shops_authorized',(
      select count(*) from public.influencer_shop_access
      where influencer_id=v_user and status='active'
    ),
    'authorized_shops',(
      select coalesce(jsonb_agg(jsonb_build_object(
        'shop_id',s.id,'shop_name',s.name,'shop_slug',s.slug,
        'access_level',a.access_level,'permissions',a.permissions,'granted_at',a.granted_at
      ) order by a.granted_at desc),'[]'::jsonb)
      from public.influencer_shop_access a
      join public.shops s on s.id=a.shop_id
      where a.influencer_id=v_user and a.status='active'
    ),
    'attributed_orders',(
      select count(*) from public.influencer_commissions where influencer_id=v_user
    ),
    'views_visible',(
      select coalesce(sum(p.views),0)
      from public.influencer_shop_access a
      join public.products p on p.shop_id=a.shop_id
      where a.influencer_id=v_user and a.status='active'
        and 'metrics.views'=any(a.permissions)
    ),
    'commission_pending_cents',(
      select coalesce(sum(amount_cents-reversed_cents-offset_cents),0)
      from public.influencer_commissions
      where influencer_id=v_user and status='pending'
    ),
    'commission_available_cents',(
      select coalesce(sum(
        greatest(c.amount_cents-c.reversed_cents-c.offset_cents-coalesce(x.reserved,0),0)
      ),0)
      from public.influencer_commissions c
      left join lateral (
        select sum(a.amount_cents) reserved
        from public.influencer_commission_payout_allocations a
        where a.commission_id=c.id and a.status in ('reserved','paid')
      ) x on true
      where c.influencer_id=v_user and c.status='available'
    ),
    'commission_withdrawn_cents',(
      select coalesce(sum(amount_cents),0)
      from public.influencer_commission_payout_allocations
      where influencer_id=v_user and status='paid'
    ),
    'commission_withdrawal_pending_cents',(
      select coalesce(sum(amount_cents),0)
      from public.influencer_commission_payout_allocations
      where influencer_id=v_user and status='reserved'
    )
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.withdrawal_request(bigint,text,text,text) from public,anon;
grant execute on function public.withdrawal_request(bigint,text,text,text) to authenticated;
revoke all on function public.withdrawal_decide(uuid,text,text,text) from public,anon;
grant execute on function public.withdrawal_decide(uuid,text,text,text) to authenticated;
revoke all on function public.influencer_dashboard_summary() from public,anon;
grant execute on function public.influencer_dashboard_summary() to authenticated;
