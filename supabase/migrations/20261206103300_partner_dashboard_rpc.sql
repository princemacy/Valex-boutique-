-- Dedicated seller-partner dashboard: server-side aggregates and scoped commission history.
-- Never grant direct table access to commission records for dashboard rendering.
create or replace function public.seller_partner_dashboard_summary()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_agreements jsonb;
  v_invites jsonb;
  v_commissions jsonb;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;

  select jsonb_build_object(
    'as_partner', count(*) filter (where partner_id=v_user),
    'as_seller', count(*) filter (where seller_id=v_user),
    'active_partner', count(*) filter (where partner_id=v_user and status='active' and ends_at>now()),
    'active_seller', count(*) filter (where seller_id=v_user and status='active' and ends_at>now()),
    'expiring_30_days', count(*) filter (where (partner_id=v_user or seller_id=v_user) and status='active' and ends_at>now() and ends_at<=now()+interval '30 days')
  ) into v_agreements
  from public.seller_partner_agreements
  where partner_id=v_user or seller_id=v_user;

  select jsonb_build_object(
    'sent',count(*) filter(where seller_id=v_user),
    'pending',count(*) filter(where seller_id=v_user and status='pending' and expires_at>now()),
    'accepted',count(*) filter(where seller_id=v_user and status='accepted'),
    'expired',count(*) filter(where seller_id=v_user and (status='expired' or (status='pending' and expires_at<=now()))),
    'declined',count(*) filter(where seller_id=v_user and status='declined')
  ) into v_invites
  from public.seller_partner_invitations where seller_id=v_user;

  select jsonb_build_object(
    'partner_total_cents',coalesce(sum(amount_cents),0),
    'partner_net_cents',coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)),0),
    'partner_pending_cents',coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)) filter(where influencer_id=v_user and status='pending'),0),
    'partner_credited_cents',coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)) filter(where status='available' and ledger_tx_id is not null),0),
    'seller_partner_cost_cents',coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)) filter(where seller_id=v_user),0),
    'seller_partner_pending_cents',coalesce(sum(greatest(amount_cents-reversed_cents-offset_cents,0)) filter(where seller_id=v_user and status='pending'),0),
    'partner_refund_debt_cents',(select coalesce(sum(outstanding_cents),0) from public.seller_partner_commission_debts where partner_id=v_user),
    'partner_orders',count(distinct order_id) filter(where influencer_id=v_user),
    'seller_orders',count(distinct order_id) filter(where seller_id=v_user)
  ) into v_commissions
  from public.influencer_commissions
  where seller_partner_agreement_id is not null
    and (influencer_id=v_user or seller_id=v_user);

  return jsonb_build_object('agreements',coalesce(v_agreements,'{}'::jsonb),
    'invitations',coalesce(v_invites,'{}'::jsonb),'commissions',coalesce(v_commissions,'{}'::jsonb),
    'generated_at',now());
end;
$$;

create or replace function public.seller_partner_commission_history(p_side text default 'partner',p_limit integer default 40)
returns table (
  commission_id uuid,
  shop_name text,
  base_cents bigint,
  amount_cents bigint,
  net_cents bigint,
  reversed_cents bigint,
  offset_cents bigint,
  status text,
  rate_bps integer,
  created_at timestamptz,
  available_at timestamptz,
  credited boolean
)
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare v_user uuid:=auth.uid(); v_side text:=lower(coalesce(p_side,'partner'));
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if v_side not in ('partner','seller') then raise exception 'Mode de consultation invalide.'; end if;
  return query
    select c.id,s.name,c.base_cents,c.amount_cents,
      greatest(c.amount_cents-c.reversed_cents-c.offset_cents,0),
      c.reversed_cents,c.offset_cents,c.status,c.rate_bps,c.created_at,c.available_at,
      (c.status='available' and c.ledger_tx_id is not null)
    from public.influencer_commissions c
    left join public.shops s on s.id=c.shop_id
    where c.seller_partner_agreement_id is not null
      and case when v_side='partner' then c.influencer_id=v_user else c.seller_id=v_user end
    order by c.created_at desc
    limit least(greatest(coalesce(p_limit,40),1),100);
end;
$$;

revoke all on function public.seller_partner_dashboard_summary() from public,anon;
revoke all on function public.seller_partner_commission_history(text,integer) from public,anon;
grant execute on function public.seller_partner_dashboard_summary() to authenticated;
grant execute on function public.seller_partner_commission_history(text,integer) to authenticated;

comment on function public.seller_partner_dashboard_summary() is
'Scoped summary for authenticated seller-partner dashboard; returns only counts and commission totals for the caller.';
comment on function public.seller_partner_commission_history(text,integer) is
'Scoped seller-partner commission history; excludes customer details and order identifiers.';

create or replace function public.seller_partner_invitation_cancel(p_invitation_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
declare v_user uuid:=auth.uid();
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  update public.seller_partner_invitations i
  set status='cancelled',updated_at=now()
  where i.id=p_invitation_id and i.seller_id=v_user and i.status='pending'
    and exists(select 1 from public.shops s where s.id=i.shop_id and s.owner_id=v_user);
  return found;
end;
$$;
revoke all on function public.seller_partner_invitation_cancel(uuid) from public,anon;
grant execute on function public.seller_partner_invitation_cancel(uuid) to authenticated;
comment on function public.seller_partner_invitation_cancel(uuid) is
'Allows only the owning seller to cancel their own pending invitation.';
