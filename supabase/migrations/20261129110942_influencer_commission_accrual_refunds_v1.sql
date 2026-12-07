alter table public.influencer_commissions
  add column if not exists offset_cents bigint not null default 0
  check (offset_cents >= 0 and reversed_cents + offset_cents <= amount_cents);

create table if not exists public.influencer_commission_debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  commission_id uuid not null references public.influencer_commissions(id) on delete restrict,
  amount_cents bigint not null check (amount_cents > 0),
  outstanding_cents bigint not null check (outstanding_cents >= 0),
  reason text not null default 'refund_reversal',
  created_at timestamptz not null default now(),
  settled_at timestamptz,
  check (outstanding_cents <= amount_cents)
);
create index if not exists influencer_commission_debts_user_idx
  on public.influencer_commission_debts(user_id,created_at)
  where outstanding_cents>0;
alter table public.influencer_commission_debts enable row level security;
revoke all on public.influencer_commission_debts from anon,authenticated;
grant select on public.influencer_commission_debts to authenticated;
drop policy if exists influencer_commission_debts_owner_read on public.influencer_commission_debts;
create policy influencer_commission_debts_owner_read on public.influencer_commission_debts
for select to authenticated
using (user_id=(select auth.uid()) or (select public.is_admin()));

create or replace function private.influencer_order_commission()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_attr public.influencer_shop_attributions%rowtype;
  v_base bigint;
  v_amount bigint;
  v_rate integer;
  v_hold integer;
begin
  if new.status::text <> 'delivered' or new.payment_status not in ('received','paid') then
    return new;
  end if;
  if old.status::text='delivered'
     and new.payment_status is not distinct from old.payment_status then
    return new;
  end if;

  select * into v_attr
  from public.influencer_shop_attributions a
  where a.shop_id=new.shop_id
    and new.created_at>=a.starts_at
    and new.created_at<a.ends_at
  order by a.starts_at desc
  limit 1;
  if v_attr.id is null then return new; end if;

  -- Prevent double payment if a legacy store-referral attribution is also present.
  if exists (
    select 1 from public.referral_attributions r
    where r.shop_id=new.shop_id and r.status='active'
  ) then
    return new;
  end if;

  v_base := greatest(coalesce(new.subtotal_cents,0)-coalesce(new.discount_cents,0),0);
  v_rate := v_attr.commission_rate_bps;
  v_amount := (v_base*v_rate+5000)/10000;
  if v_base<=0 or v_amount<=0 then return new; end if;

  select commission_hold_days into v_hold
  from public.influencer_program_config where singleton=true;
  v_hold := coalesce(v_hold,7);

  insert into public.influencer_commissions(
    order_id,shop_id,seller_id,influencer_id,attribution_id,
    base_cents,rate_bps,amount_cents,status,available_at
  ) values (
    new.id,new.shop_id,v_attr.seller_id,v_attr.influencer_id,v_attr.id,
    v_base,v_rate,v_amount,'pending',
    coalesce(new.delivered_at,now())+make_interval(days=>v_hold)
  )
  on conflict(order_id) do nothing;

  return new;
end;
$$;

drop trigger if exists influencer_order_commission on public.orders;
create trigger influencer_order_commission
after update of status,payment_status on public.orders
for each row execute function private.influencer_order_commission();

create or replace function private.influencer_commission_refund_reversal()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_c public.influencer_commissions%rowtype;
  v_total bigint;
  v_rev bigint;
  v_tx uuid;
begin
  if new.status<>'completed' then return new; end if;
  if tg_op='UPDATE' and old.status='completed' then return new; end if;

  select * into v_c
  from public.influencer_commissions
  where order_id=new.order_id
  for update;
  if v_c.id is null or v_c.status in ('cancelled','reversed') then
    return new;
  end if;

  select total_cents into v_total
  from public.orders where id=new.order_id;
  v_rev := least(
    v_c.amount_cents-v_c.reversed_cents-v_c.offset_cents,
    ceil(v_c.amount_cents::numeric*new.amount_cents::numeric/greatest(v_total,1))::bigint
  );
  if v_rev<=0 then return new; end if;

  if v_c.status='pending' then
    update public.influencer_commissions
    set reversed_cents=reversed_cents+v_rev,
        status=case
          when reversed_cents+v_rev+offset_cents>=amount_cents then 'cancelled'
          else status end,
        updated_at=now()
    where id=v_c.id;
    return new;
  end if;

  begin
    v_tx := public.ledger_post(
      'influencer-refund-reversal:'||v_c.id::text||':'||new.id::text,
      'refund',
      v_rev,
      jsonb_build_array(
        jsonb_build_object('account_id',public.wallet_account_for(v_c.influencer_id),
          'bucket','available','amount_cents',-v_rev),
        jsonb_build_object('account_id',public.platform_account('valex_referral_expense'),
          'bucket','available','amount_cents',v_rev)
      ),
      new.order_id,null,
      'Correction commission influenceur apres remboursement',null
    );
    update public.influencer_commissions
    set reversed_cents=reversed_cents+v_rev,
        reversal_tx_id=v_tx,
        status=case
          when reversed_cents+v_rev+offset_cents>=amount_cents then 'reversed'
          else status end,
        updated_at=now()
    where id=v_c.id;
  exception when others then
    insert into public.influencer_commission_debts(
      user_id,commission_id,amount_cents,outstanding_cents,reason
    ) values (
      v_c.influencer_id,v_c.id,v_rev,v_rev,'refund_reversal'
    );
    update public.influencer_commissions
    set reversed_cents=reversed_cents+v_rev,
        status=case
          when reversed_cents+v_rev+offset_cents>=amount_cents then 'reversed'
          else status end,
        updated_at=now()
    where id=v_c.id;
  end;

  return new;
end;
$$;

drop trigger if exists influencer_commission_refund_reversal on public.refunds;
create trigger influencer_commission_refund_reversal
after insert or update of status on public.refunds
for each row execute function private.influencer_commission_refund_reversal();

create or replace function private.influencer_commission_release_due(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_c public.influencer_commissions%rowtype;
  v_debt public.influencer_commission_debts%rowtype;
  v_debt_total bigint;
  v_offset bigint;
  v_take bigint;
  v_remaining bigint;
  v_net bigint;
  v_tx uuid;
  v_released integer:=0;
  v_skipped integer:=0;
  v_limited integer:=least(greatest(coalesce(p_limit,200),1),500);
begin
  for v_c in
    select * from public.influencer_commissions
    where status='pending' and available_at is not null and available_at<=now()
    order by available_at
    limit v_limited
    for update skip locked
  loop
    begin
      if exists (
        select 1 from public.orders o
        where o.id=v_c.order_id and o.status::text='cancelled'
      ) then
        update public.influencer_commissions
        set status='cancelled',updated_at=now()
        where id=v_c.id;
        v_skipped:=v_skipped+1;
        continue;
      end if;

      if to_regclass('public.disputes') is not null and exists (
        select 1 from public.disputes d
        where d.order_id=v_c.order_id and d.status in ('open','under_review')
      ) then
        v_skipped:=v_skipped+1;
        continue;
      end if;

      v_remaining:=greatest(v_c.amount_cents-v_c.reversed_cents-v_c.offset_cents,0);
      select coalesce(sum(outstanding_cents),0) into v_debt_total
      from public.influencer_commission_debts
      where user_id=v_c.influencer_id and outstanding_cents>0;
      v_offset:=least(v_remaining,v_debt_total);
      v_net:=v_remaining-v_offset;
      v_tx:=null;

      if v_net>0 then
        v_tx:=public.ledger_post(
          'influencer-commission:'||v_c.id::text,
          'reward',
          v_net,
          jsonb_build_array(
            jsonb_build_object('account_id',public.platform_account('valex_referral_expense'),
              'bucket','available','amount_cents',-v_net),
            jsonb_build_object('account_id',public.wallet_account_for(v_c.influencer_id),
              'bucket','available','amount_cents',v_net)
          ),
          v_c.order_id,null,
          'Commission influenceur 2 %',null
        );
      end if;

      -- Apply debt offsets only after a successful ledger posting (or full offset).
      for v_debt in
        select * from public.influencer_commission_debts
        where user_id=v_c.influencer_id and outstanding_cents>0
        order by created_at
        for update
      loop
        exit when v_offset<=0;
        v_take:=least(v_debt.outstanding_cents,v_offset);
        update public.influencer_commission_debts
        set outstanding_cents=outstanding_cents-v_take,
            settled_at=case when outstanding_cents-v_take=0 then now() else settled_at end
        where id=v_debt.id;
        v_offset:=v_offset-v_take;
      end loop;

      update public.influencer_commissions
      set status='available',
          ledger_tx_id=v_tx,
          offset_cents=(v_remaining-v_net),
          updated_at=now()
      where id=v_c.id;
      v_released:=v_released+1;
    exception when others then
      v_skipped:=v_skipped+1;
    end;
  end loop;
  return jsonb_build_object('released',v_released,'skipped',v_skipped);
end;
$$;

create or replace function public.admin_influencer_commission_release(p_limit integer default 200)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_result jsonb;
begin
  if not public.is_admin() then raise exception 'Acces reserve aux administrateurs.'; end if;
  v_result:=private.influencer_commission_release_due(p_limit);
  insert into public.admin_logs(admin_id,action,target_type,details)
  values(auth.uid(),'influencer_commission_release','influencer_commissions',v_result);
  return v_result;
end;
$$;
revoke all on function public.admin_influencer_commission_release(integer) from public,anon;
grant execute on function public.admin_influencer_commission_release(integer) to authenticated;

do $$
begin
  if not exists (
    select 1 from cron.job where jobname='influencer_commission_release'
  ) then
    perform cron.schedule(
      'influencer_commission_release',
      '*/15 * * * *',
      'select private.influencer_commission_release_due(200);'
    );
  end if;
end;
$$;
