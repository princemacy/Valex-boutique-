-- Advertising campaigns paid through Kobara's hosted checkout.
-- Campaign moderation refunds rejected external payments into the seller's VAlex wallet.

create table if not exists public.ad_payment_attempts (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique references public.ad_campaigns(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  provider text not null default 'kobara' check (provider = 'kobara'),
  checkout_method text not null default 'kobara' check (checkout_method = 'kobara'),
  payment_method text check (payment_method in ('kobara','moncash','natcash')),
  environment text not null default 'live' check (environment in ('live','test')),
  amount_cents bigint not null check (amount_cents > 0),
  provider_fee_cents bigint not null default 0 check (provider_fee_cents >= 0),
  provider_net_cents bigint check (provider_net_cents >= 0),
  status text not null default 'created'
    check (status in ('created','pending','paid','failed','expired','review','refunded_to_wallet')),
  idempotency_key text not null unique,
  provider_payment_id text unique,
  provider_reference text,
  checkout_url text,
  provider_event_id text,
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  paid_at timestamptz,
  refund_tx uuid references public.ledger_transactions(id),
  wallet_refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ad_payment_amount_split check (
    provider_fee_cents <= amount_cents
    and (provider_net_cents is null or provider_net_cents + provider_fee_cents = amount_cents)
  )
);

create index if not exists ad_payment_attempts_user_recent_idx
  on public.ad_payment_attempts(user_id, created_at desc);
create index if not exists ad_payment_attempts_status_idx
  on public.ad_payment_attempts(status, expires_at);

alter table public.ad_payment_attempts enable row level security;
revoke all on table public.ad_payment_attempts from anon, authenticated;
grant all on table public.ad_payment_attempts to service_role;

create or replace function public.ad_payment_settle(
  p_attempt_id uuid,
  p_environment text,
  p_event_id text,
  p_event_type text,
  p_payment_id text,
  p_reference text,
  p_method text,
  p_amount_cents bigint,
  p_fee_cents bigint default 0
)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  a public.ad_payment_attempts%rowtype;
  c public.ad_campaigns%rowtype;
  v_fee bigint;
  v_net bigint;
  v_clearing uuid;
  v_ads_revenue uuid;
  v_kobara_cost uuid;
  v_tx uuid;
  v_lines jsonb;
begin
  if p_attempt_id is null
     or p_environment <> 'live'
     or p_event_id is null or length(trim(p_event_id)) < 4
     or p_payment_id is null or length(trim(p_payment_id)) < 4
     or p_method not in ('kobara','moncash','natcash') then
    raise exception 'Evenement publicitaire invalide.';
  end if;

  select * into a
  from public.ad_payment_attempts
  where id = p_attempt_id
  for update;
  if not found then raise exception 'Tentative publicitaire introuvable.'; end if;

  select * into c
  from public.ad_campaigns
  where id = a.campaign_id
  for update;
  if not found then raise exception 'Campagne publicitaire introuvable.'; end if;

  if a.provider <> 'kobara' or a.environment <> p_environment then
    raise exception 'Environnement ou fournisseur de paiement incoherent.';
  end if;
  if a.provider_payment_id is not null and a.provider_payment_id <> p_payment_id then
    raise exception 'Identifiant Kobara different de la session initiale.';
  end if;
  if a.status = 'paid' then
    if a.provider_payment_id = p_payment_id then return 'duplicate_paid'; end if;
    raise exception 'Cette campagne a deja ete reglee avec une autre reference.';
  end if;
  if a.status = 'refunded_to_wallet' then return 'already_refunded_to_wallet'; end if;
  if a.status not in ('created','pending','review') then return a.status; end if;
  if c.status <> 'pending_payment' then
    raise exception 'La campagne n''attend plus de paiement.';
  end if;

  if p_event_type = 'payment.failed' then
    update public.ad_payment_attempts
    set status = 'failed',
        provider_payment_id = coalesce(provider_payment_id, p_payment_id),
        provider_reference = coalesce(provider_reference, p_reference),
        provider_event_id = p_event_id,
        updated_at = now()
    where id = a.id;
    update public.ad_campaigns
    set status = 'cancelled', updated_at = now()
    where id = c.id and status = 'pending_payment';
    insert into public.ad_events(campaign_id,event_type,actor_id,detail)
    values(c.id,'payment_failed',a.user_id,jsonb_build_object('provider','kobara','payment_id',p_payment_id));
    return 'failed';
  elsif p_event_type = 'payment.expired' then
    update public.ad_payment_attempts
    set status = 'expired',
        provider_payment_id = coalesce(provider_payment_id, p_payment_id),
        provider_reference = coalesce(provider_reference, p_reference),
        provider_event_id = p_event_id,
        updated_at = now()
    where id = a.id;
    update public.ad_campaigns
    set status = 'cancelled', updated_at = now()
    where id = c.id and status = 'pending_payment';
    insert into public.ad_events(campaign_id,event_type,actor_id,detail)
    values(c.id,'payment_expired',a.user_id,jsonb_build_object('provider','kobara','payment_id',p_payment_id));
    return 'expired';
  elsif p_event_type <> 'payment.succeeded' then
    return 'ignored';
  end if;

  if p_amount_cents is null or p_amount_cents <> a.amount_cents
     or p_amount_cents <> c.price_cents then
    raise exception 'Montant du paiement different du prix de la campagne.';
  end if;

  v_fee := coalesce(p_fee_cents,0);
  if v_fee < 0 or v_fee > p_amount_cents then
    raise exception 'Frais Kobara invalides.';
  end if;
  v_net := p_amount_cents - v_fee;

  v_clearing := public.platform_account('valex_clearing');
  v_ads_revenue := public.platform_account('ads_revenue');
  v_kobara_cost := public.platform_account('kobara_processing_fee');
  if v_clearing is null or v_ads_revenue is null or (v_fee > 0 and v_kobara_cost is null) then
    raise exception 'Comptes comptables du paiement publicitaire incomplets.';
  end if;

  if v_fee > 0 then
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id',v_clearing,'bucket','available','amount_cents',-p_amount_cents),
      jsonb_build_object('account_id',v_ads_revenue,'bucket','available','amount_cents',v_net),
      jsonb_build_object('account_id',v_kobara_cost,'bucket','available','amount_cents',v_fee)
    );
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id',v_clearing,'bucket','available','amount_cents',-p_amount_cents),
      jsonb_build_object('account_id',v_ads_revenue,'bucket','available','amount_cents',p_amount_cents)
    );
  end if;

  v_tx := public.ledger_post(
    'ad-kobara:' || a.id::text,
    'ads',
    p_amount_cents,
    v_lines,
    null,
    null,
    'Publicite payee via Kobara',
    a.user_id
  );

  update public.ad_payment_attempts
  set status = 'paid',
      payment_method = p_method,
      provider_payment_id = p_payment_id,
      provider_reference = coalesce(p_reference,provider_reference),
      provider_event_id = p_event_id,
      provider_fee_cents = v_fee,
      provider_net_cents = v_net,
      paid_at = now(),
      updated_at = now()
  where id = a.id;

  update public.ad_campaigns
  set status = 'queued',
      payment_tx = v_tx,
      queued_at = now(),
      updated_at = now()
  where id = c.id;

  insert into public.ad_events(campaign_id,event_type,actor_id,detail)
  values(c.id,'purchased',a.user_id,jsonb_build_object(
    'provider','kobara','payment_id',p_payment_id,'method',p_method,
    'price_cents',p_amount_cents,'provider_fee_cents',v_fee
  ));

  perform public.ad_tick();
  return 'paid';
end
$function$;

revoke all on function public.ad_payment_settle(uuid,text,text,text,text,text,text,bigint,bigint)
  from public, anon, authenticated;
grant execute on function public.ad_payment_settle(uuid,text,text,text,text,text,text,bigint,bigint)
  to service_role;

create or replace function public.ad_moderate(
  p_campaign uuid,
  p_status text,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  me uuid;
  c record;
  v_tx uuid;
  v_attempt public.ad_payment_attempts%rowtype;
  v_fee bigint := 0;
  v_revenue bigint := 0;
  v_lines jsonb;
begin
  me := public.require_role(array['admin', 'owner', 'moderator'], true);
  if p_status not in ('approved', 'rejected') then
    raise exception 'Decision de moderation inconnue.';
  end if;

  select * into c from public.ad_campaigns where id = p_campaign for update;
  if c.id is null then raise exception 'Publicite introuvable.'; end if;
  if c.status in ('expired', 'cancelled') then
    raise exception 'Cette publicite est deja terminee.';
  end if;
  if c.moderation_status = 'approved' and p_status = 'approved' then
    return 'approved';
  end if;

  if p_status = 'rejected' then
    if c.status = 'active' then
      raise exception 'Une publicite active ne peut pas etre rejetee sans arbitrage.';
    end if;
    if c.status <> 'rejected' then
      select * into v_attempt
      from public.ad_payment_attempts
      where campaign_id = c.id and status = 'paid'
      for update;

      if found then
        v_fee := least(c.price_cents,greatest(coalesce(v_attempt.provider_fee_cents,0),0));
        v_revenue := c.price_cents - v_fee;
        v_lines := jsonb_build_array(
          jsonb_build_object('account_id',public.platform_account('ads_revenue'),
            'bucket','available','amount_cents',-v_revenue),
          jsonb_build_object('account_id',public.platform_account('kobara_processing_fee'),
            'bucket','available','amount_cents',-v_fee),
          jsonb_build_object('account_id',public.wallet_account_for(public.ad_shop_owner(c.shop_id)),
            'bucket','available','amount_cents',c.price_cents)
        );
        select coalesce(jsonb_agg(e),'[]'::jsonb) into v_lines
        from jsonb_array_elements(v_lines) e
        where (e->>'amount_cents')::bigint <> 0;
        v_tx := public.ledger_post(
          'ad-refund:' || c.id::text, 'refund', c.price_cents, v_lines,
          null, null, 'Remboursement publicite refusee vers portefeuille VAlex', me
        );
        update public.ad_payment_attempts
        set status='refunded_to_wallet', refund_tx=v_tx,
            wallet_refunded_at=now(), updated_at=now()
        where id=v_attempt.id;
      else
        -- Anciennes campagnes payees depuis le portefeuille vendeur.
        v_tx := public.ledger_post(
          'ad-refund:' || c.id::text, 'refund', c.price_cents,
          jsonb_build_array(
            jsonb_build_object('account_id', public.platform_account('ads_revenue'),
              'bucket', 'available', 'amount_cents', -c.price_cents),
            jsonb_build_object('account_id', public.wallet_account_for(public.ad_shop_owner(c.shop_id)),
              'bucket', 'available', 'amount_cents', c.price_cents)
          ),
          null, null, 'Remboursement publicite refusee', me
        );
      end if;
    end if;

    update public.ad_campaigns
    set status = 'rejected',
        moderation_status = 'rejected',
        moderation_note = nullif(trim(p_note), ''),
        updated_at = now()
    where id = c.id;
  else
    update public.ad_campaigns
    set moderation_status = 'approved',
        moderation_note = nullif(trim(p_note), ''),
        updated_at = now()
    where id = c.id;
  end if;

  insert into public.ad_events(campaign_id, event_type, actor_id, detail)
  values (c.id, 'moderated', me,
    jsonb_build_object('status', p_status, 'note', nullif(trim(p_note), '')));

  perform public.ad_tick();
  return p_status;
end
$function$;
