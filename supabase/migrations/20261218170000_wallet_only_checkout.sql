-- VAlex : tout s'achète depuis le portefeuille.
--
-- 1. Le portefeuille a deux soldes : disponible (balance_cents) et bloqué
--    (blocked_cents). L'argent d'une vente arrive côté bloqué du vendeur et
--    n'est libéré qu'à la réception confirmée.
-- 2. Commandes, abonnements Pro, crédits IA et publicités se paient depuis le
--    portefeuille. Les remboursements retournent dans le portefeuille.
-- 3. Le vendeur a 24 h pour accepter. Le code/QR de réception et le délai de
--    livraison ne démarrent qu'après acceptation.
-- 4. Les commandes jamais payées expirent et remettent le stock en vente.
-- 5. Le cron de remboursement Kobara (401 en boucle) est retiré.

-- ---------------------------------------------------------------------------
-- 1. Schéma
-- ---------------------------------------------------------------------------
alter table public.buyer_wallets
  add column if not exists blocked_cents bigint not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'buyer_wallets_blocked_nonneg') then
    alter table public.buyer_wallets
      add constraint buyer_wallets_blocked_nonneg check (blocked_cents >= 0);
  end if;
end $$;

alter table public.orders
  add column if not exists paid_from_wallet boolean not null default false;
alter table public.ad_campaigns
  add column if not exists paid_from_wallet boolean not null default false;

alter table public.buyer_wallet_transactions
  drop constraint if exists buyer_wallet_transactions_transaction_type_check;
alter table public.buyer_wallet_transactions
  add constraint buyer_wallet_transactions_transaction_type_check
  check (transaction_type = any (array['topup','purchase','refund','adjustment',
    'withdrawal','transfer_sent','transfer_received','sale_release']));

create table if not exists public.wallet_checkouts (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references public.profiles(id),
  idempotency_key text not null,
  cart_hash text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  unique (buyer_id, idempotency_key)
);
alter table public.wallet_checkouts enable row level security;
revoke all on public.wallet_checkouts from anon, authenticated;

insert into public.app_settings(key, value)
values ('order_delivery_hours', '72')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Mouvements du portefeuille (internes, jamais appelables par le client)
-- ---------------------------------------------------------------------------
create or replace function private.wallet_tx(
  p_user uuid, p_key text, p_type text, p_amount bigint,
  p_purpose text, p_ref text default null, p_memo text default null)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  w public.buyer_wallets%rowtype;
  old public.buyer_wallet_transactions%rowtype;
  nb bigint;
begin
  if p_user is null or p_key is null or length(trim(p_key)) < 8
     or coalesce(p_amount, 0) <= 0 then
    raise exception 'Paramètres de transaction invalides.';
  end if;
  if p_type not in ('purchase', 'refund', 'sale_release', 'adjustment') then
    raise exception 'Type de transaction invalide.';
  end if;

  select * into old from public.buyer_wallet_transactions where idempotency_key = p_key;
  if found then return old.balance_after_cents; end if;

  insert into public.buyer_wallets(user_id) values (p_user) on conflict (user_id) do nothing;
  select * into w from public.buyer_wallets where user_id = p_user for update;

  if p_type = 'purchase' then
    if w.balance_cents < p_amount then
      raise exception 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
        ceil((p_amount - w.balance_cents) / 100.0);
    end if;
    nb := w.balance_cents - p_amount;
  else
    nb := w.balance_cents + p_amount;
  end if;

  update public.buyer_wallets set balance_cents = nb, updated_at = now() where user_id = p_user;
  insert into public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents, balance_after_cents,
    purpose, reference_id, memo)
  values (p_user, p_key, p_type, p_amount, nb, p_purpose, p_ref, p_memo);
  return nb;
end $$;

create or replace function private.wallet_hold_add(p_order uuid, p_seller uuid, p_amount bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(p_amount, 0) <= 0 then raise exception 'Montant à bloquer invalide.'; end if;
  insert into public.buyer_wallets(user_id) values (p_seller) on conflict (user_id) do nothing;
  perform 1 from public.buyer_wallets where user_id = p_seller for update;
  update public.buyer_wallets
     set blocked_cents = blocked_cents + p_amount, updated_at = now()
   where user_id = p_seller;
  insert into public.wallet_holds(order_id, user_id, amount_cents)
  values (p_order, p_seller, p_amount);
end $$;

create or replace function private.wallet_release_hold(p_order uuid, p_memo text default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  h public.wallet_holds%rowtype;
  o_number text;
begin
  select * into h from public.wallet_holds where order_id = p_order for update;
  if not found or h.status <> 'held' then return false; end if;

  perform 1 from public.buyer_wallets where user_id = h.user_id for update;
  update public.buyer_wallets
     set blocked_cents = blocked_cents - h.amount_cents, updated_at = now()
   where user_id = h.user_id;
  perform private.wallet_tx(
    h.user_id, 'sale-release:' || p_order::text, 'sale_release', h.amount_cents,
    'sale_release', p_order::text,
    coalesce(nullif(trim(p_memo), ''), 'Vente libérée : réception confirmée'));
  update public.wallet_holds set status = 'released', released_at = now() where id = h.id;

  select number into o_number from public.orders where id = p_order;
  perform public.notify_user(
    h.user_id, 'wallet_release', 'Paiement disponible',
    'Le paiement de la commande ' || coalesce(o_number, '') ||
      ' est maintenant disponible dans votre portefeuille.',
    'wallet-release:' || p_order::text,
    jsonb_build_object('order_id', p_order, 'amount_cents', h.amount_cents));
  return true;
end $$;

create or replace function private.wallet_refund_order(p_order uuid, p_reason text default null)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  h public.wallet_holds%rowtype;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable.'; end if;
  if not o.paid_from_wallet then return false; end if;

  select * into h from public.wallet_holds where order_id = p_order for update;
  if not found then raise exception 'Aucun montant bloqué pour cette commande.'; end if;
  if h.status = 'refunded' then return true; end if;
  if h.status = 'released' then
    raise exception 'Les fonds ont déjà été versés au vendeur : remboursement manuel requis.';
  end if;

  perform 1 from public.buyer_wallets
   where user_id in (h.user_id, o.buyer_id) order by user_id for update;
  update public.buyer_wallets
     set blocked_cents = blocked_cents - h.amount_cents, updated_at = now()
   where user_id = h.user_id;
  perform private.wallet_tx(
    o.buyer_id, 'order-refund:' || p_order::text, 'refund', h.amount_cents,
    'order_refund', p_order::text,
    'Remboursement commande ' || o.number);
  update public.wallet_holds set status = 'refunded', released_at = now() where id = h.id;

  update public.orders
     set payment_status = 'refunded',
         fulfillment_state = 'refunded',
         status = 'cancelled',
         refund_due = false,
         updated_at = now()
   where id = p_order;

  insert into public.order_events(order_id, status, actor_id, note)
  values (p_order, 'refunded', null,
    'Remboursement intégral crédité sur votre portefeuille VAlex.');
  return true;
end $$;

-- Un ancien événement « remboursement en attente du transfert Kobara » ne doit
-- jamais s'écrire après un remboursement déjà fait dans le portefeuille.
create or replace function private.order_event_wallet_filter()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status = 'refund_pending' and exists (
    select 1 from public.orders o
    where o.id = new.order_id and o.paid_from_wallet and o.payment_status = 'refunded'
  ) then
    return null;
  end if;
  return new;
end $$;

drop trigger if exists order_events_wallet_filter on public.order_events;
create trigger order_events_wallet_filter
  before insert on public.order_events
  for each row execute function private.order_event_wallet_filter();

-- Libération automatique du solde bloqué quand la commande est livrée.
create or replace function private.orders_wallet_release_trg()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.paid_from_wallet
     and new.status::text = 'delivered'
     and old.status::text is distinct from 'delivered'
     and not exists (
       select 1 from public.disputes d
       where d.order_id = new.id and d.status in ('open', 'under_review')) then
    perform private.wallet_release_hold(new.id, 'Réception confirmée');
  end if;
  return null;
end $$;

drop trigger if exists orders_wallet_release on public.orders;
create trigger orders_wallet_release
  after update of status on public.orders
  for each row execute function private.orders_wallet_release_trg();

-- Le délai de livraison ne démarre qu'à l'acceptation par le vendeur.
create or replace function private.orders_start_delivery_clock()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.seller_decision = 'accepted'
     and old.seller_decision is distinct from 'accepted'
     and new.due_by is null
     and coalesce(new.delivery_mode, '') <> 'relay' then
    new.due_by := now() + make_interval(hours => coalesce(
      (select nullif(value, '')::int from public.app_settings where key = 'order_delivery_hours'), 72));
  end if;
  return new;
end $$;

drop trigger if exists orders_start_delivery_clock on public.orders;
create trigger orders_start_delivery_clock
  before update of seller_decision on public.orders
  for each row execute function private.orders_start_delivery_clock();

-- ---------------------------------------------------------------------------
-- 3. Achat d'une commande (un ou plusieurs vendeurs) avec le portefeuille
-- ---------------------------------------------------------------------------
create or replace function public.wallet_checkout(
  p_orders jsonb, p_address uuid, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_key text := trim(coalesce(p_idempotency_key, ''));
  v_hash text;
  v_prev public.wallet_checkouts%rowtype;
  v_entry jsonb;
  v_shop uuid;
  v_items jsonb;
  v_pickup boolean;
  v_note text;
  v_order record;
  v_ids uuid[] := '{}'::uuid[];
  v_id uuid;
  v_total bigint;
  v_bal bigint;
  v_seller uuid;
  v_shop_name text;
  o public.orders%rowtype;
  v_out jsonb := '[]'::jsonb;
  v_result jsonb;
begin
  if me is null then raise exception 'Connectez-vous pour commander.'; end if;
  perform private.take_limit('wallet_checkout', 10, interval '10 minutes');

  if length(v_key) < 16 or length(v_key) > 120 then
    raise exception 'Clé de commande invalide.';
  end if;
  if p_orders is null or jsonb_typeof(p_orders) <> 'array'
     or jsonb_array_length(p_orders) < 1 or jsonb_array_length(p_orders) > 10 then
    raise exception 'Le panier doit contenir entre 1 et 10 boutiques.';
  end if;
  if coalesce((select value from public.app_settings where key = 'online_pay'), 'off') <> 'on' then
    raise exception 'Les commandes sont temporairement indisponibles.';
  end if;
  if exists (select 1 from public.profiles where id = me and is_blocked) then
    raise exception 'Ce compte ne peut pas passer de commande.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('wallet-checkout:' || me::text || ':' || v_key, 0));
  v_hash := md5(p_orders::text || coalesce(p_address::text, ''));

  select * into v_prev from public.wallet_checkouts
   where buyer_id = me and idempotency_key = v_key;
  if found then
    if v_prev.cart_hash <> v_hash then
      raise exception 'Cette clé a déjà été utilisée pour un autre panier.';
    end if;
    return v_prev.result || jsonb_build_object('reused', true);
  end if;

  if (select count(distinct value->>'shop_id') from jsonb_array_elements(p_orders))
     <> jsonb_array_length(p_orders) then
    raise exception 'Une boutique apparaît plusieurs fois dans le panier.';
  end if;

  for v_entry in select value from jsonb_array_elements(p_orders) loop
    if jsonb_typeof(v_entry) <> 'object' then raise exception 'Une ligne de commande est invalide.'; end if;
    v_shop := nullif(trim(v_entry->>'shop_id'), '')::uuid;
    v_items := v_entry->'items';
    v_pickup := coalesce((v_entry->>'pickup')::boolean, false);
    v_note := nullif(trim(v_entry->>'note'), '');
    if v_shop is null then raise exception 'Une boutique du panier est manquante.'; end if;
    if nullif(trim(v_entry->>'relay_id'), '') is not null then
      raise exception 'La livraison par relais VAlex n''est pas encore disponible.';
    end if;
    if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) < 1
       or jsonb_array_length(v_items) > 100 then
      raise exception 'La liste des articles d''une boutique est invalide.';
    end if;
    if (select count(distinct value->>'variant_id') from jsonb_array_elements(v_items))
       <> jsonb_array_length(v_items) then
      raise exception 'Un article apparaît plusieurs fois dans une même boutique.';
    end if;

    select * into v_order from public.place_order(
      v_shop, v_items, case when v_pickup then null else p_address end,
      'online', null, v_note, v_pickup);
    if v_order.order_id is null then
      raise exception 'La commande d''une boutique n''a pas pu être créée.';
    end if;
    v_ids := array_append(v_ids, v_order.order_id);
  end loop;

  select coalesce(sum(total_cents), 0) into v_total from public.orders where id = any(v_ids);
  insert into public.buyer_wallets(user_id) values (me) on conflict (user_id) do nothing;
  select balance_cents into v_bal from public.buyer_wallets where user_id = me for update;
  if v_bal < v_total then
    raise exception 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
      ceil((v_total - v_bal) / 100.0);
  end if;

  foreach v_id in array v_ids loop
    select * into o from public.orders where id = v_id for update;
    select s.owner_id, s.name into v_seller, v_shop_name from public.shops s where s.id = o.shop_id;

    perform private.wallet_tx(
      me, 'order-pay:' || o.id::text, 'purchase', o.total_cents,
      'order', o.id::text, 'Commande ' || o.number);

    -- Les deux colonnes changent ensemble : le déclencheur d'acceptation
    -- démarre alors le compte à rebours de 24 h du vendeur.
    update public.orders
       set payment_status = 'received', fulfillment_state = 'paid',
           paid_from_wallet = true, updated_at = now()
     where id = o.id;

    select * into o from public.orders where id = v_id;
    perform private.wallet_hold_add(o.id, v_seller, o.total_cents);
    insert into public.order_events(order_id, status, actor_id, note)
    values (o.id, 'paid', me, 'Payée avec le portefeuille VAlex.');

    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'order_id', o.id, 'order_number', o.number, 'shop_id', o.shop_id,
      'shop_name', v_shop_name, 'total_cents', o.total_cents, 'accept_by', o.accept_by));
  end loop;

  select balance_cents into v_bal from public.buyer_wallets where user_id = me;
  v_result := jsonb_build_object(
    'ok', true, 'orders', v_out, 'total_cents', v_total,
    'balance_cents', v_bal, 'reused', false);
  insert into public.wallet_checkouts(buyer_id, idempotency_key, cart_hash, result)
  values (me, v_key, v_hash, v_result);
  return v_result;
end $$;

revoke all on function public.wallet_checkout(jsonb, uuid, text) from public, anon;
grant execute on function public.wallet_checkout(jsonb, uuid, text) to authenticated, service_role;

-- Plus aucune nouvelle commande par le circuit Kobara / Tranzak direct.
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'checkout_place_order_group%'
  loop
    execute format('revoke execute on function %s from authenticated', r.sig);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Les deux soldes visibles
-- ---------------------------------------------------------------------------
create or replace function public.my_buyer_wallet()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare me uuid := auth.uid(); b public.buyer_wallets%rowtype;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  select * into b from public.buyer_wallets where user_id = me;
  return jsonb_build_object(
    'currency', 'HTG',
    'balance_cents', coalesce(b.balance_cents, 0),
    'balance_gds', coalesce(b.balance_cents, 0)::numeric / 100,
    'blocked_cents', coalesce(b.blocked_cents, 0),
    'blocked_gds', coalesce(b.blocked_cents, 0)::numeric / 100);
end $$;

-- L'ancienne vue « portefeuille vendeur » lit maintenant le même portefeuille.
create or replace function public.my_wallet()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare me uuid := auth.uid(); b public.buyer_wallets%rowtype;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  select * into b from public.buyer_wallets where user_id = me;
  return jsonb_build_object(
    'currency', 'HTG',
    'available_cents', coalesce(b.balance_cents, 0),
    'blocked_cents', coalesce(b.blocked_cents, 0),
    'withdrawable_cents', coalesce(b.balance_cents, 0),
    'holds_cents', coalesce(b.blocked_cents, 0));
end $$;

-- Le code de réception n'existe pour l'acheteur qu'après l'acceptation.
create or replace function public.my_receipt_code(o uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select private.valex_code_decrypt(s.receipt_code_ciphertext)
  from public.order_secrets s join public.orders x on x.id = s.order_id
  where s.order_id = o and x.buyer_id = auth.uid()
    and x.status::text <> 'cancelled'
    and (x.payment_method <> 'online' or x.seller_decision = 'accepted');
$$;

-- ---------------------------------------------------------------------------
-- 5. Remboursements : tout passe par une seule fonction, désormais portefeuille
-- ---------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('private.queue_kobara_order_refund_legacy(uuid,text)') is null then
    alter function private.queue_kobara_order_refund(uuid, text)
      rename to queue_kobara_order_refund_legacy;
  end if;
end $$;

create or replace function private.queue_kobara_order_refund(p_order uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private, pg_temp
as $$
begin
  if exists (select 1 from public.orders where id = p_order and paid_from_wallet) then
    perform private.wallet_refund_order(p_order, p_reason);
    return null;
  end if;
  return private.queue_kobara_order_refund_legacy(p_order, p_reason);
end $$;

-- Le versement forcé par un litige suit la même règle.
create or replace function public.wallet_release_order(p_order uuid, p_memo text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  h record;
  o record;
  v_tx uuid;
begin
  select * into o from public.orders where id = p_order for update;
  if o.id is null then raise exception 'Commande introuvable.'; end if;
  if o.status = 'cancelled' then
    raise exception 'Les fonds ne peuvent pas etre liberes dans cet etat.';
  end if;
  if exists (select 1 from public.disputes d
             where d.order_id = p_order and d.status in ('open', 'under_review')) then
    raise exception 'Un litige est ouvert : liberation impossible.';
  end if;
  if o.paid_from_wallet then
    perform private.wallet_release_hold(p_order, p_memo);
    return null;
  end if;

  select * into h from public.wallet_holds where order_id = p_order for update;
  if h.id is null then raise exception 'Aucun fonds bloque pour cette commande.'; end if;
  if h.status <> 'held' then raise exception 'Les fonds ne sont plus bloques.'; end if;
  v_tx := public.wallet_move(
    h.user_id, h.amount_cents, 'blocked', 'available',
    'release:' || p_order::text, p_order,
    coalesce(nullif(trim(p_memo), ''), 'Reception confirmee'));
  update public.wallet_holds set status = 'released', released_at = now() where id = h.id;
  return v_tx;
end $$;

create or replace function public.dispute_decide(p_dispute uuid, p_decision text, p_note text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid;
  d record;
  o record;
begin
  me := public.require_role(array['admin', 'owner', 'moderator'], true);
  if p_decision not in ('release', 'refund', 'reject') then
    raise exception 'Decision inconnue.';
  end if;
  if p_note is null or length(trim(p_note)) < 10 then
    raise exception 'Une justification ecrite est requise.';
  end if;

  select * into d from public.disputes where id = p_dispute for update;
  if d.id is null then raise exception 'Litige introuvable.'; end if;
  if d.status not in ('open', 'under_review') then
    raise exception 'Ce litige est deja clos.';
  end if;

  select * into o from public.orders where id = d.order_id for update;

  if p_decision = 'release' then
    update public.orders
       set fulfillment_state = 'confirmed_received', status = 'delivered',
           confirmed_at = coalesce(confirmed_at, now()), updated_at = now()
     where id = o.id;
    if o.paid_from_wallet then
      perform private.wallet_release_hold(o.id, 'Litige résolu en faveur du vendeur');
    elsif exists (select 1 from public.wallet_holds where order_id = o.id and status = 'held') then
      perform public.wallet_release_order(o.id, 'Litige resolu en faveur du vendeur');
    end if;
  elsif p_decision = 'refund' then
    if o.paid_from_wallet then
      perform private.wallet_refund_order(o.id, p_note);
    else
      update public.orders set fulfillment_state = 'refund_pending', updated_at = now()
       where id = o.id;
    end if;
  else
    update public.orders set fulfillment_state = 'delivered_pending_confirmation', updated_at = now()
     where id = o.id;
  end if;

  update public.disputes
     set status = case when p_decision = 'reject' then 'rejected' else 'resolved' end,
         decision = p_decision, decision_note = trim(p_note), decided_by = me,
         decided_at = now(), updated_at = now()
   where id = d.id;

  insert into public.order_events(order_id, status, actor_id, note)
  values (o.id, 'dispute_' || p_decision, me, trim(p_note));

  perform public.log_security_event(
    'dispute_decided', 'critical', 'dispute', d.id::text,
    jsonb_build_object('decision', p_decision, 'order_id', o.id));
  return p_decision;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Expiration : commandes payées non acceptées (24 h) ET commandes jamais
--    payées (le stock reste bloqué sinon).
-- ---------------------------------------------------------------------------
create or replace function public.expire_pending_orders()
returns integer
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id from public.orders
    where payment_method = 'online'
      and payment_status in ('received', 'paid')
      and fulfillment_state = 'paid'
      and seller_decision = 'pending'
      and paid_at is not null
      and accept_by <= now()
    order by accept_by
    for update skip locked
  loop
    perform public._restock(r.id);
    update public.orders
       set status = 'cancelled', fulfillment_state = 'refund_pending',
           seller_decision = 'expired', seller_decided_at = now(), refund_due = true,
           cancel_reason = 'Le vendeur n’a pas accepté la commande dans les 24 heures.',
           updated_at = now()
     where id = r.id;
    insert into public.order_events(order_id, status, actor_id, note)
    values (r.id, 'expired', null,
      'Délai d’acceptation du vendeur dépassé : 24 heures après le paiement confirmé.');
    perform private.queue_kobara_order_refund(
      r.id, 'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.');
    insert into public.order_events(order_id, status, actor_id, note)
    values (r.id, 'refund_pending', null,
      'Le remboursement est en attente de confirmation du transfert.');
    n := n + 1;
  end loop;

  -- Commandes jamais payées : on libère le stock.
  for r in
    select o.id from public.orders o
    where o.payment_method = 'online'
      and o.payment_status = 'unpaid'
      and o.status = 'pending'
      and o.fulfillment_state = 'pending_payment'
      and o.created_at < now() - interval '1 hour'
      and not exists (
        select 1 from public.checkout_group_orders c
        join public.checkout_groups g on g.id = c.checkout_group_id
        where c.order_id = o.id and g.status = 'paid')
    order by o.created_at
    for update of o skip locked
  loop
    perform public._restock(r.id);
    update public.orders
       set status = 'cancelled', fulfillment_state = 'cancelled',
           cancel_reason = 'Commande non payée : annulée automatiquement, le stock est de nouveau en vente.',
           updated_at = now()
     where id = r.id;
    insert into public.order_events(order_id, status, actor_id, note)
    values (r.id, 'cancelled', null,
      'Commande non payée après 1 heure : annulée automatiquement, stock remis en vente.');
    n := n + 1;
  end loop;

  update public.orders
     set refund_due = true, updated_at = now()
   where status = 'shipped' and payment_method = 'online'
     and due_by is not null and due_by < now() - interval '24 hours'
     and not refund_due;

  return n;
end $$;

-- ---------------------------------------------------------------------------
-- 7. Abonnements Pro, crédits IA, publicités depuis le portefeuille
-- ---------------------------------------------------------------------------
-- Correctif : pro_subscriptions n'a pas de colonne « side » (le côté vient du plan).
create or replace function private.pro_grant_included(p_sub uuid, p_prefix text)
returns void
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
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
  select * into p from public.pro_plans where code = s.plan_code;
  if not found then return; end if;

  v_exp := s.expires_at + interval '72 hours';
  v_grp := case when p.shared then s.id else null end;
  v_amount := case when p.side = 'seller' then p.inc_chat + p.inc_photo else p.inc_chat end;
  v_kind := case when p.side = 'seller' then 'general' else 'chat' end;
  if v_amount > 0 then
    perform public.svc_credit_grant(
      s.owner_id, p.side, v_kind, 'included', v_amount, v_exp,
      'Plan ' || p.code || ' - credits IA unifies',
      p_prefix || ':unified', v_grp);
  end if;
  delete from public.pro_quotas where subscription_id = p_sub;
end $$;

create or replace function private.pro_error_text(p_error text)
returns text
language sql
immutable
as $$
  select case p_error
    when 'already_subscribed' then 'Vous avez déjà ce plan Pro.'
    when 'no_shop' then 'Créez d’abord votre boutique pour prendre un plan vendeur.'
    when 'unknown_plan' then 'Plan introuvable.'
    when 'not_renewable' then 'Cet abonnement ne peut pas être renouvelé maintenant.'
    when 'unknown_subscription' then 'Abonnement introuvable.'
    when 'unknown_pack' then 'Pack de crédits introuvable.'
    when 'not_a_group_plan' then 'Ce plan n’est pas un plan partagé.'
    when 'invalid_capacity' then 'Capacité demandée invalide.'
    else 'Achat impossible (' || coalesce(p_error, 'erreur') || ').'
  end
$$;

create or replace function public.pro_subscribe_wallet(p_plan text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_ref text := 'wallet-pro:' || gen_random_uuid()::text;
  r jsonb;
  v_price numeric;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  perform private.take_limit('wallet_pro', 10, interval '10 minutes');
  r := public.svc_pro_subscribe(me, p_plan, v_ref);
  if not coalesce((r->>'ok')::boolean, false) then
    raise exception '%', private.pro_error_text(r->>'error');
  end if;
  select price_gds into v_price from public.pro_plans where code = p_plan;
  perform private.wallet_tx(me, v_ref, 'purchase', round(v_price * 100)::bigint,
    'pro_subscription', r->>'subscription_id', 'Abonnement Pro ' || p_plan);
  return r || jsonb_build_object('paid_cents', round(v_price * 100)::bigint);
end $$;

create or replace function public.pro_renew_wallet(p_sub uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_ref text := 'wallet-pro:' || gen_random_uuid()::text;
  r jsonb;
  v_owner uuid;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  select owner_id into v_owner from public.pro_subscriptions where id = p_sub;
  if v_owner is null or v_owner <> me then raise exception 'Accès refusé.'; end if;
  perform private.take_limit('wallet_pro', 10, interval '10 minutes');
  r := public.svc_pro_renew(p_sub, v_ref);
  if not coalesce((r->>'ok')::boolean, false) then
    raise exception '%', private.pro_error_text(r->>'error');
  end if;
  perform private.wallet_tx(me, v_ref, 'purchase', round((r->>'amount_gds')::numeric * 100)::bigint,
    'pro_renewal', p_sub::text, 'Renouvellement Pro');
  return r;
end $$;

create or replace function public.pro_expand_wallet(p_sub uuid, p_to_capacity integer)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_ref text := 'wallet-pro:' || gen_random_uuid()::text;
  r jsonb;
  v_owner uuid;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  select owner_id into v_owner from public.pro_subscriptions where id = p_sub;
  if v_owner is null or v_owner <> me then raise exception 'Accès refusé.'; end if;
  perform private.take_limit('wallet_pro', 10, interval '10 minutes');
  r := public.svc_pro_expand(p_sub, p_to_capacity, v_ref);
  if not coalesce((r->>'ok')::boolean, false) then
    raise exception '%', private.pro_error_text(r->>'error');
  end if;
  perform private.wallet_tx(me, v_ref, 'purchase', round((r->>'amount_gds')::numeric * 100)::bigint,
    'pro_expand', p_sub::text, 'Agrandissement du plan Pro');
  return r;
end $$;

create or replace function public.credits_buy_wallet(p_pack text)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_ref text := 'wallet-credits:' || gen_random_uuid()::text;
  r jsonb;
  v_price numeric;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  perform private.take_limit('wallet_credits', 10, interval '10 minutes');
  select price_gds into v_price from public.credit_packs where code = p_pack and active;
  if v_price is null then raise exception 'Pack de crédits introuvable.'; end if;
  r := public.svc_credit_record_purchase(me, p_pack, v_ref);
  if not coalesce((r->>'ok')::boolean, false) then
    raise exception '%', private.pro_error_text(r->>'error');
  end if;
  perform private.wallet_tx(me, v_ref, 'purchase', round(v_price * 100)::bigint,
    'ai_credits', p_pack, 'Crédits IA ' || p_pack);
  return r || jsonb_build_object('paid_cents', round(v_price * 100)::bigint);
end $$;

revoke all on function public.pro_subscribe_wallet(text) from public, anon;
revoke all on function public.pro_renew_wallet(uuid) from public, anon;
revoke all on function public.pro_expand_wallet(uuid, integer) from public, anon;
revoke all on function public.credits_buy_wallet(text) from public, anon;
grant execute on function public.pro_subscribe_wallet(text) to authenticated;
grant execute on function public.pro_renew_wallet(uuid) to authenticated;
grant execute on function public.pro_expand_wallet(uuid, integer) to authenticated;
grant execute on function public.credits_buy_wallet(text) to authenticated;

-- Publicité : débit du portefeuille unique.
create or replace function public.ad_purchase(
  p_shop uuid, p_tier text, p_duration_hours integer, p_title text,
  p_image_path text default null, p_target_url text default null,
  p_idempotency_key text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_id uuid;
  v_shop record;
  v_price bigint;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    raise exception 'Cle d''idempotence invalide.';
  end if;
  if p_title is null or length(trim(p_title)) < 3 then raise exception 'Titre de publicite requis.'; end if;
  if p_image_path is null or length(trim(p_image_path)) < 3 then raise exception 'Image de publicite requise.'; end if;
  if not public.owns_shop(p_shop) then raise exception 'Acces refuse.'; end if;

  select * into v_shop from public.shops where id = p_shop;
  if v_shop.id is null then raise exception 'Boutique introuvable.'; end if;
  if not v_shop.is_active or v_shop.status::text <> 'approved' then
    raise exception 'La boutique doit etre active et approuvee.';
  end if;

  v_price := public.ad_price(p_tier, p_duration_hours);

  insert into public.ad_campaigns(
    shop_id, tier, duration_hours, price_cents, title, image_path, target_url,
    status, moderation_status, idempotency_key
  ) values (
    p_shop, p_tier, p_duration_hours, v_price, trim(p_title),
    nullif(trim(p_image_path), ''), nullif(trim(p_target_url), ''),
    'pending_payment', 'pending', trim(p_idempotency_key))
  on conflict (idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select id into v_id from public.ad_campaigns where idempotency_key = trim(p_idempotency_key);
    return v_id;
  end if;

  perform private.wallet_tx(me, 'ad-pay:' || v_id::text, 'purchase', v_price,
    'ad_campaign', v_id::text, 'Publicité ' || p_tier);

  update public.ad_campaigns
     set status = 'queued', queued_at = now(), paid_from_wallet = true, updated_at = now()
   where id = v_id;

  insert into public.ad_events(campaign_id, event_type, actor_id, detail)
  values (v_id, 'purchased', me,
    jsonb_build_object('tier', p_tier, 'duration_hours', p_duration_hours, 'price_cents', v_price));
  return v_id;
end $$;

-- Refus d'une publicité payée : l'argent retourne dans le portefeuille.
do $$
begin
  if to_regprocedure('private.ad_moderate_legacy(uuid,text,text)') is null then
    alter function public.ad_moderate(uuid, text, text) set schema private;
    alter function private.ad_moderate(uuid, text, text) rename to ad_moderate_legacy;
  end if;
end $$;

create or replace function public.ad_moderate(p_campaign uuid, p_status text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  me uuid;
  c record;
begin
  me := public.require_role(array['admin', 'owner', 'moderator'], true);
  select * into c from public.ad_campaigns where id = p_campaign for update;
  if p_status = 'rejected' and c.id is not null and c.paid_from_wallet
     and c.status in ('queued', 'pending_payment') then
    perform private.wallet_tx(
      public.ad_shop_owner(c.shop_id), 'ad-refund:' || c.id::text, 'refund', c.price_cents,
      'ad_refund', c.id::text, 'Publicité refusée : remboursement');
    update public.ad_campaigns
       set status = 'rejected', moderation_status = 'rejected',
           moderation_note = nullif(trim(p_note), ''), updated_at = now()
     where id = c.id;
    insert into public.ad_events(campaign_id, event_type, actor_id, detail)
    values (c.id, 'moderated', me,
      jsonb_build_object('status', p_status, 'note', nullif(trim(p_note), '')));
    perform public.ad_tick();
    return 'rejected';
  end if;
  return private.ad_moderate_legacy(p_campaign, p_status, p_note);
end $$;

revoke all on function public.ad_moderate(uuid, text, text) from public, anon;
grant execute on function public.ad_moderate(uuid, text, text) to authenticated, service_role;
revoke all on function public.ad_purchase(uuid, text, integer, text, text, text, text) from public, anon;
grant execute on function public.ad_purchase(uuid, text, integer, text, text, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. Le cron de remboursement Kobara échoue en 401 depuis des jours : retiré.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from cron.job where jobname = 'valex-kobara-refund-dispatch') then
    perform cron.unschedule('valex-kobara-refund-dispatch');
  end if;
end $$;
