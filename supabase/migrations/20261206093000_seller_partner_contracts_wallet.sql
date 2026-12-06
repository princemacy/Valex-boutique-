-- VAlex partner invitation + one-year seller/influencer agreement.
-- Feature branch only; review and deploy through normal migration pipeline.
create table if not exists public.seller_partner_invitations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  invited_email text not null,
  token_hash text not null unique,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled','expired')),
  expires_at timestamptz not null default now() + interval '72 hours',
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists seller_partner_invites_owner_status on public.seller_partner_invitations(seller_id,status,created_at desc);
create index if not exists seller_partner_invites_shop on public.seller_partner_invitations(shop_id,created_at desc);

create table if not exists public.seller_partner_agreements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  partner_id uuid not null references auth.users(id) on delete cascade,
  invitation_id uuid not null unique references public.seller_partner_invitations(id),
  contract_version text not null default 'VALEX-PARTNER-1.0',
  commission_rate_bps integer not null default 500 check (commission_rate_bps = 500),
  term_days integer not null default 365 check (term_days = 365),
  status text not null default 'active' check (status in ('active','expired','revoked','renewed')),
  permissions text[] not null default '{}'::text[],
  permissions_updated_at timestamptz not null default now(),
  accepted_terms boolean not null default true check (accepted_terms),
  accepted_at timestamptz not null default now(),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '365 days',
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id),
  revocation_reason text,
  commission_tail_until timestamptz,
  renewed_from uuid references public.seller_partner_agreements(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (seller_id <> partner_id),
  check (ends_at > starts_at)
);
create index if not exists seller_partner_agreements_partner on public.seller_partner_agreements(partner_id,status,ends_at desc);
create index if not exists seller_partner_agreements_shop on public.seller_partner_agreements(shop_id,status,ends_at desc);

alter table public.seller_partner_invitations enable row level security;
alter table public.seller_partner_agreements enable row level security;
revoke all on public.seller_partner_invitations from anon, authenticated;
revoke all on public.seller_partner_agreements from anon, authenticated;
grant select on public.seller_partner_invitations to authenticated;
grant select on public.seller_partner_agreements to authenticated;

drop policy if exists seller_partner_invites_read_participants on public.seller_partner_invitations;
create policy seller_partner_invites_read_participants on public.seller_partner_invitations
for select to authenticated using (seller_id = auth.uid() or accepted_by = auth.uid());

drop policy if exists seller_partner_agreements_read_participants on public.seller_partner_agreements;
create policy seller_partner_agreements_read_participants on public.seller_partner_agreements
for select to authenticated using (seller_id = auth.uid() or partner_id = auth.uid());

create or replace function public.seller_partner_invite_create(p_shop_id uuid, p_email text)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email,'')));
  v_token text;
  v_id uuid;
  v_shop public.shops%rowtype;
  v_exp timestamptz := now() + interval '72 hours';
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if v_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Adresse e-mail invalide.';
  end if;
  if exists(select 1 from auth.users where id=v_user and lower(email)=v_email) then
    raise exception 'Vous ne pouvez pas vous inviter vous-même.';
  end if;
  select * into v_shop from public.shops where id=p_shop_id and owner_id=v_user for update;
  if v_shop.id is null then raise exception 'Seul le propriétaire peut inviter un partenaire pour cette boutique.'; end if;
  perform private.take_limit('seller_partner_invite',8,interval '1 hour');
  update public.seller_partner_invitations set status='cancelled',updated_at=now()
  where seller_id=v_user and shop_id=p_shop_id and invited_email=v_email and status='pending';
  v_token := encode(extensions.gen_random_bytes(32),'hex');
  insert into public.seller_partner_invitations(shop_id,seller_id,invited_email,token_hash,expires_at)
  values(p_shop_id,v_user,v_email,encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),v_exp)
  returning id into v_id;
  return jsonb_build_object('invitation_id',v_id,'token',v_token,'email',v_email,'expires_at',v_exp,'commission_rate_bps',500,'term_days',365);
end;
$$;

create or replace function public.seller_partner_invitation_decide(p_token text,p_accept boolean,p_permissions text[] default '{}'::text[])
returns uuid
language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_inv public.seller_partner_invitations%rowtype;
  v_id uuid;
  v_allowed text[] := array['products.read','products.create','products.update','products.delete','media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'];
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  select lower(email) into v_email from auth.users where id=v_user and email_confirmed_at is not null;
  if v_email is null then raise exception 'Confirmez votre adresse e-mail VAlex avant de répondre.'; end if;
  if coalesce(p_token,'')='' then raise exception 'Invitation invalide.'; end if;
  select * into v_inv from public.seller_partner_invitations
  where token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
  for update;
  if v_inv.id is null or v_inv.status<>'pending' or v_inv.expires_at<=now() then
    raise exception 'Invitation expirée, annulée ou déjà utilisée.';
  end if;
  if v_email<>v_inv.invited_email then raise exception 'Cette invitation a été envoyée à une autre adresse e-mail.'; end if;
  if v_user=v_inv.seller_id then raise exception 'Le vendeur ne peut pas accepter sa propre invitation.'; end if;
  if not p_accept then
    update public.seller_partner_invitations set status='declined',accepted_by=v_user,accepted_at=now(),updated_at=now() where id=v_inv.id;
    return null;
  end if;
  if p_permissions is null or not (p_permissions <@ v_allowed) then
    raise exception 'Liste de permissions invalide.';
  end if;
  if exists(select 1 from public.seller_partner_agreements where shop_id=v_inv.shop_id and partner_id=v_user and status='active' and ends_at>now()) then
    raise exception 'Un partenariat actif existe déjà pour ce compte et cette boutique.';
  end if;
  insert into public.seller_partner_agreements(shop_id,seller_id,partner_id,invitation_id,permissions,accepted_terms,commission_rate_bps,term_days,starts_at,ends_at)
  values(v_inv.shop_id,v_inv.seller_id,v_user,v_inv.id,'{}'::text[],true,500,365,now(),now()+interval '365 days')
  returning id into v_id;
  update public.seller_partner_invitations set status='accepted',accepted_by=v_user,accepted_at=now(),updated_at=now() where id=v_inv.id;
  return v_id;
end;
$$;

create or replace function public.seller_partner_permissions_set(p_agreement_id uuid,p_permissions text[])
returns boolean
language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare v_user uuid:=auth.uid(); v_allowed text[]:=array['products.read','products.create','products.update','products.delete','media.manage','metrics.views','orders.read','orders.customer_name','shop.content.update'];
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  if p_permissions is null or not (p_permissions <@ v_allowed) then raise exception 'Permissions invalides.'; end if;
  update public.seller_partner_agreements set permissions=p_permissions,permissions_updated_at=now(),updated_at=now()
  where id=p_agreement_id and seller_id=v_user and status='active' and ends_at>now()
  and exists(select 1 from public.shops s where s.id=shop_id and s.owner_id=v_user);
  return found;
end;
$$;

create or replace function public.seller_partner_revoke(p_agreement_id uuid,p_reason text default null)
returns boolean
language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Connectez-vous.'; end if;
  update public.seller_partner_agreements set status='revoked',permissions='{}'::text[],permissions_updated_at=now(),
    revoked_at=now(),revoked_by=v_user,revocation_reason=nullif(left(trim(coalesce(p_reason,'')),500),''),
    commission_tail_until=now()+interval '365 days',updated_at=now()
  where id=p_agreement_id and seller_id=v_user and status='active'
    and exists(select 1 from public.shops s where s.id=shop_id and s.owner_id=v_user);
  return found;
end;
$$;

revoke all on function public.seller_partner_invite_create(uuid,text) from public,anon;
revoke all on function public.seller_partner_invitation_decide(text,boolean,text[]) from public,anon;
revoke all on function public.seller_partner_permissions_set(uuid,text[]) from public,anon;
revoke all on function public.seller_partner_revoke(uuid,text) from public,anon;
grant execute on function public.seller_partner_invite_create(uuid,text) to authenticated;
grant execute on function public.seller_partner_invitation_decide(text,boolean,text[]) to authenticated;
grant execute on function public.seller_partner_permissions_set(uuid,text[]) to authenticated;
grant execute on function public.seller_partner_revoke(uuid,text) to authenticated;

-- Partner commission records reuse the existing commission/refund/release ledger,
-- so settled commissions credit the account's normal VAlex wallet atomically.
alter table public.influencer_commissions alter column attribution_id drop not null;
alter table public.influencer_commissions add column if not exists seller_partner_agreement_id uuid references public.seller_partner_agreements(id) on delete restrict;
create index if not exists influencer_commissions_partner_agreement on public.influencer_commissions(seller_partner_agreement_id) where seller_partner_agreement_id is not null;
do $$ begin
  if not exists(select 1 from pg_constraint where conname='influencer_commission_source_required') then
    alter table public.influencer_commissions add constraint influencer_commission_source_required
      check (attribution_id is not null or seller_partner_agreement_id is not null);
  end if;
end $$;

create or replace function private.influencer_order_commission()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_attr public.influencer_shop_attributions%rowtype;
  v_agreement public.seller_partner_agreements%rowtype;
  v_base bigint; v_amount bigint; v_rate integer; v_hold integer;
  v_partner uuid; v_seller uuid; v_attribution uuid; v_agreement_id uuid;
begin
  if new.status::text<>'delivered' or new.payment_status not in ('received','paid') then return new; end if;
  if old.status::text='delivered' and new.payment_status is not distinct from old.payment_status then return new; end if;

  select * into v_agreement from public.seller_partner_agreements a
  where a.shop_id=new.shop_id and new.created_at>=a.starts_at and new.created_at<a.ends_at
    and a.status in ('active','expired','revoked')
    and (a.status<>'revoked' or (a.revoked_at is not null and new.created_at<a.revoked_at))
  order by a.starts_at desc limit 1;

  if v_agreement.id is not null then
    v_partner:=v_agreement.partner_id; v_seller:=v_agreement.seller_id;
    v_rate:=v_agreement.commission_rate_bps; v_agreement_id:=v_agreement.id; v_attribution:=null;
  else
    select * into v_attr from public.influencer_shop_attributions a
    where a.shop_id=new.shop_id and new.created_at>=a.starts_at and new.created_at<a.ends_at
    order by a.starts_at desc limit 1;
    if v_attr.id is null then return new; end if;
    if exists(select 1 from public.referral_attributions r where r.shop_id=new.shop_id and r.status='active') then return new; end if;
    v_partner:=v_attr.influencer_id; v_seller:=v_attr.seller_id;
    v_rate:=v_attr.commission_rate_bps; v_attribution:=v_attr.id; v_agreement_id:=null;
  end if;

  v_base:=greatest(coalesce(new.subtotal_cents,0)-coalesce(new.discount_cents,0),0);
  v_amount:=(v_base*v_rate+5000)/10000;
  if v_base<=0 or v_amount<=0 then return new; end if;
  select commission_hold_days into v_hold from public.influencer_program_config where singleton=true;
  v_hold:=coalesce(v_hold,7);
  insert into public.influencer_commissions(order_id,shop_id,seller_id,influencer_id,attribution_id,seller_partner_agreement_id,base_cents,rate_bps,amount_cents,status,available_at)
  values(new.id,new.shop_id,v_seller,v_partner,v_attribution,v_agreement_id,v_base,v_rate,v_amount,'pending',coalesce(new.delivered_at,now())+make_interval(days=>v_hold))
  on conflict(order_id) do nothing;
  return new;
end;
$$;

-- Label the partner's 5% correctly in the wallet ledger; preserve the existing
-- lock, debt-offset, idempotency, and refund/dispute protections.

-- Refunds after a partner payout can create a debt owed directly to the seller.
-- Future partner commissions repay this balance before becoming withdrawable.
create table if not exists public.seller_partner_commission_debts (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references auth.users(id) on delete restrict,
  seller_id uuid not null references auth.users(id) on delete restrict,
  commission_id uuid not null references public.influencer_commissions(id) on delete restrict,
  amount_cents bigint not null check (amount_cents>0),
  outstanding_cents bigint not null check (outstanding_cents>=0 and outstanding_cents<=amount_cents),
  reason text not null default 'refund_reversal',
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists seller_partner_debts_partner_due
  on public.seller_partner_commission_debts(partner_id,created_at) where outstanding_cents>0;
alter table public.seller_partner_commission_debts enable row level security;
revoke all on public.seller_partner_commission_debts from anon,authenticated;
create or replace function private.influencer_commission_release_due(p_limit integer default 200)
returns jsonb language plpgsql security definer
set search_path = public, private, pg_temp
as $$
declare
  v_c public.influencer_commissions%rowtype;
  v_debt public.influencer_commission_debts%rowtype;
  v_seller_debt public.seller_partner_commission_debts%rowtype;
  v_debt_total bigint; v_offset bigint; v_take bigint; v_remaining bigint;
  v_seller_debt_total bigint; v_seller_offset bigint; v_seller_take bigint;
  v_net bigint; v_tx uuid; v_released integer:=0; v_skipped integer:=0;
  v_limited integer:=least(greatest(coalesce(p_limit,200),1),500);
  v_memo text;
begin
  for v_c in select * from public.influencer_commissions
    where status='pending' and available_at is not null and available_at<=now()
    order by available_at limit v_limited for update skip locked
  loop
    begin
      if exists(select 1 from public.orders o where o.id=v_c.order_id and o.status::text='cancelled') then
        update public.influencer_commissions set status='cancelled',updated_at=now() where id=v_c.id;
        v_skipped:=v_skipped+1; continue;
      end if;
      if to_regclass('public.disputes') is not null and exists(select 1 from public.disputes d where d.order_id=v_c.order_id and d.status in ('open','under_review')) then
        v_skipped:=v_skipped+1; continue;
      end if;
      v_remaining:=greatest(v_c.amount_cents-v_c.reversed_cents-v_c.offset_cents,0);
      select coalesce(sum(outstanding_cents),0) into v_debt_total from public.influencer_commission_debts where user_id=v_c.influencer_id and outstanding_cents>0;
      v_offset:=least(v_remaining,v_debt_total); v_net:=v_remaining-v_offset; v_tx:=null;
      v_seller_offset:=0;
      if v_c.seller_partner_agreement_id is not null then
        select coalesce(sum(outstanding_cents),0) into v_seller_debt_total
        from public.seller_partner_commission_debts where partner_id=v_c.influencer_id and outstanding_cents>0;
        v_seller_offset:=least(greatest(v_remaining-v_offset,0),v_seller_debt_total);
        v_net:=v_remaining-v_offset-v_seller_offset;
      end if;
      v_memo:=case when v_c.seller_partner_agreement_id is not null then 'Commission partenaire VAlex 5 %' else 'Commission influenceur historique' end;
      if v_c.seller_partner_agreement_id is not null and v_remaining>0 then
        -- Contractual commission is borne by the seller. Split its debit
        -- between the partner payout, partner-debt recovery, and seller
        -- reimbursement of any previously recorded partner refund debt.
        v_tx:=public.ledger_post(
          'seller-partner-commission:'||v_c.id::text,'reward',v_remaining,
          jsonb_build_array(
            jsonb_build_object('account_id',public.wallet_account_for(v_c.seller_id),'bucket','available','amount_cents',-v_remaining),
            jsonb_build_object('account_id',public.wallet_account_for(v_c.influencer_id),'bucket','available','amount_cents',v_net),
            jsonb_build_object('account_id',public.platform_account('valex_referral_expense'),'bucket','available','amount_cents',v_offset),
            jsonb_build_object('account_id',public.wallet_account_for(v_c.seller_id),'bucket','available','amount_cents',v_seller_offset)
          ),v_c.order_id,null,v_memo,null
        );
      elsif v_net>0 then
        v_tx:=public.ledger_post(
          'influencer-commission:'||v_c.id::text,'reward',v_net,
          jsonb_build_array(
            jsonb_build_object('account_id',public.platform_account('valex_referral_expense'),'bucket','available','amount_cents',-v_net),
            jsonb_build_object('account_id',public.wallet_account_for(v_c.influencer_id),'bucket','available','amount_cents',v_net)
          ),v_c.order_id,null,v_memo,null
        );
      end if;
      for v_debt in select * from public.influencer_commission_debts where user_id=v_c.influencer_id and outstanding_cents>0 order by created_at for update
      loop
        exit when v_offset<=0;
        v_take:=least(v_debt.outstanding_cents,v_offset);
        update public.influencer_commission_debts set outstanding_cents=outstanding_cents-v_take,
          settled_at=case when outstanding_cents-v_take=0 then now() else settled_at end where id=v_debt.id;
        v_offset:=v_offset-v_take;
      end loop;
      for v_seller_debt in select * from public.seller_partner_commission_debts
        where partner_id=v_c.influencer_id and outstanding_cents>0 order by created_at for update
      loop
        exit when v_seller_offset<=0;
        v_seller_take:=least(v_seller_debt.outstanding_cents,v_seller_offset);
        update public.seller_partner_commission_debts
        set outstanding_cents=outstanding_cents-v_seller_take,
            settled_at=case when outstanding_cents-v_seller_take=0 then now() else settled_at end
        where id=v_seller_debt.id;
        v_seller_offset:=v_seller_offset-v_seller_take;
      end loop;
      update public.influencer_commissions set status='available',ledger_tx_id=v_tx,
        offset_cents=(v_remaining-v_net),updated_at=now() where id=v_c.id;
      v_released:=v_released+1;
    exception when others then v_skipped:=v_skipped+1;
    end;
  end loop;
  return jsonb_build_object('released',v_released,'skipped',v_skipped);
end;
$$;

create or replace function private.influencer_commission_refund_reversal()
returns trigger language plpgsql security definer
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
  select * into v_c from public.influencer_commissions where order_id=new.order_id for update;
  if v_c.id is null or v_c.status in ('cancelled','reversed') then return new; end if;
  select total_cents into v_total from public.orders where id=new.order_id;
  v_rev:=least(v_c.amount_cents-v_c.reversed_cents-v_c.offset_cents,
    ceil(v_c.amount_cents::numeric*new.amount_cents::numeric/greatest(v_total,1))::bigint);
  if v_rev<=0 then return new; end if;
  if v_c.status='pending' then
    update public.influencer_commissions set reversed_cents=reversed_cents+v_rev,
      status=case when reversed_cents+v_rev+offset_cents>=amount_cents then 'cancelled' else status end,
      updated_at=now() where id=v_c.id;
    return new;
  end if;
  begin
    v_tx:=public.ledger_post(
      'influencer-refund-reversal:'||v_c.id::text||':'||new.id::text,'refund',v_rev,
      jsonb_build_array(
        jsonb_build_object('account_id',public.wallet_account_for(v_c.influencer_id),'bucket','available','amount_cents',-v_rev),
        jsonb_build_object('account_id',case when v_c.seller_partner_agreement_id is not null
          then public.wallet_account_for(v_c.seller_id) else public.platform_account('valex_referral_expense') end,
          'bucket','available','amount_cents',v_rev)
      ),new.order_id,null,
      case when v_c.seller_partner_agreement_id is not null
        then 'Remboursement commission partenaire au vendeur'
        else 'Correction commission influenceur apres remboursement' end,null
    );
    update public.influencer_commissions set reversed_cents=reversed_cents+v_rev,reversal_tx_id=v_tx,
      status=case when reversed_cents+v_rev+offset_cents>=amount_cents then 'reversed' else status end,
      updated_at=now() where id=v_c.id;
  exception when others then
    if v_c.seller_partner_agreement_id is not null then
      insert into public.seller_partner_commission_debts(partner_id,seller_id,commission_id,amount_cents,outstanding_cents,reason)
      values(v_c.influencer_id,v_c.seller_id,v_c.id,v_rev,v_rev,'refund_reversal');
    else
      insert into public.influencer_commission_debts(user_id,commission_id,amount_cents,outstanding_cents,reason)
      values(v_c.influencer_id,v_c.id,v_rev,v_rev,'refund_reversal');
    end if;
    update public.influencer_commissions set reversed_cents=reversed_cents+v_rev,
      status=case when reversed_cents+v_rev+offset_cents>=amount_cents then 'reversed' else status end,
      updated_at=now() where id=v_c.id;
  end;
  return new;
end;
$$;
