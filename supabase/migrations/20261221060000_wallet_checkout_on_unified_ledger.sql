-- VAlex : le paiement par portefeuille utilise le portefeuille unifié
-- (wallet_accounts : solde disponible + solde bloqué, registre équilibré).
-- Remplace les écritures de 20261218170000 qui visaient buyer_wallets.

-- Les deux soldes visibles : source unique = wallet_accounts.
create or replace function public.my_wallet()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare me uuid := auth.uid(); a public.wallet_accounts%rowtype;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  select * into a from public.wallet_accounts where user_id = me;
  return jsonb_build_object(
    'currency', 'HTG',
    'available_cents', coalesce(a.available_cents, 0),
    'blocked_cents', coalesce(a.blocked_cents, 0),
    'withdrawable_cents', coalesce(a.available_cents, 0),
    'holds_cents', coalesce(a.blocked_cents, 0));
end $$;

-- Débit / crédit simple du solde disponible (Pro, crédits IA, publicités, remboursements de pub).
create or replace function private.wallet_tx(
  p_user uuid, p_key text, p_type text, p_amount bigint,
  p_purpose text, p_ref text default null, p_memo text default null)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_acct uuid;
  v_avail bigint;
  r jsonb;
begin
  if p_user is null or p_key is null or length(trim(p_key)) < 8
     or coalesce(p_amount, 0) <= 0 then
    raise exception 'Paramètres de transaction invalides.';
  end if;
  if p_type not in ('purchase', 'refund') then
    raise exception 'Type de transaction invalide.';
  end if;

  if p_type = 'purchase' then
    v_acct := public.wallet_account_for(p_user);
    select available_cents into v_avail from public.wallet_accounts where id = v_acct for update;
    if v_avail < p_amount
       and not exists (select 1 from public.buyer_wallet_transactions where idempotency_key = p_key) then
      raise exception 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
        ceil((p_amount - v_avail) / 100.0);
    end if;
  end if;

  r := public.buyer_wallet_post(p_user, p_key, p_type, p_amount, p_purpose, p_ref, null, null, p_memo);
  return (r->>'balance_cents')::bigint;
end $$;

-- Paiement d'une commande : acheteur (disponible) -> vendeur (bloqué), en une écriture équilibrée.
create or replace function private.wallet_order_pay(
  p_buyer uuid, p_seller uuid, p_order uuid, p_amount bigint, p_number text)
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_b uuid;
  v_s uuid;
  v_avail bigint;
begin
  if coalesce(p_amount, 0) <= 0 then raise exception 'Montant invalide.'; end if;
  if exists (select 1 from public.buyer_wallet_transactions where idempotency_key = 'order-pay:' || p_order::text) then
    select available_cents into v_avail from public.wallet_accounts where user_id = p_buyer;
    return v_avail;
  end if;
  v_b := public.wallet_account_for(p_buyer);
  v_s := public.wallet_account_for(p_seller);
  select available_cents into v_avail from public.wallet_accounts where id = v_b for update;
  if v_avail < p_amount then
    raise exception 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
      ceil((p_amount - v_avail) / 100.0);
  end if;
  perform public.ledger_post(
    'order-pay:' || p_order::text, 'sale', p_amount,
    jsonb_build_array(
      jsonb_build_object('account_id', v_b, 'bucket', 'available', 'amount_cents', -p_amount),
      jsonb_build_object('account_id', v_s, 'bucket', 'blocked', 'amount_cents', p_amount)),
    p_order, null, 'Commande ' || coalesce(p_number, ''), p_buyer);
  select available_cents into v_avail from public.wallet_accounts where id = v_b;
  insert into public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents, balance_after_cents,
    status, purpose, reference_id, memo)
  values (p_buyer, 'order-pay:' || p_order::text, 'purchase', p_amount, v_avail,
    'posted', 'order', p_order::text, 'Commande ' || coalesce(p_number, ''));
  return v_avail;
end $$;

-- Le montant bloqué du vendeur est déjà dans son solde bloqué (écriture ci-dessus) : on garde seulement la trace.
create or replace function private.wallet_hold_add(p_order uuid, p_seller uuid, p_amount bigint)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(p_amount, 0) <= 0 then raise exception 'Montant à bloquer invalide.'; end if;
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

  perform public.wallet_move(
    h.user_id, h.amount_cents, 'blocked', 'available',
    'sale-release:' || p_order::text, p_order,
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
  v_b uuid;
  v_s uuid;
  v_avail bigint;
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

  v_b := public.wallet_account_for(o.buyer_id);
  v_s := public.wallet_account_for(h.user_id);
  perform public.ledger_post(
    'order-refund:' || p_order::text, 'refund', h.amount_cents,
    jsonb_build_array(
      jsonb_build_object('account_id', v_s, 'bucket', 'blocked', 'amount_cents', -h.amount_cents),
      jsonb_build_object('account_id', v_b, 'bucket', 'available', 'amount_cents', h.amount_cents)),
    p_order, null, 'Remboursement commande ' || o.number, o.buyer_id);
  select available_cents into v_avail from public.wallet_accounts where id = v_b;
  insert into public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents, balance_after_cents,
    status, purpose, reference_id, memo)
  values (o.buyer_id, 'order-refund:' || p_order::text, 'refund', h.amount_cents, v_avail,
    'posted', 'order_refund', p_order::text, 'Remboursement commande ' || o.number)
  on conflict (idempotency_key) do nothing;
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
  v_acct uuid;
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
  v_acct := public.wallet_account_for(me);
  select available_cents into v_bal from public.wallet_accounts where id = v_acct for update;
  if v_bal < v_total then
    raise exception 'Solde insuffisant : il vous manque % GDS. Rechargez votre portefeuille.',
      ceil((v_total - v_bal) / 100.0);
  end if;

  foreach v_id in array v_ids loop
    select * into o from public.orders where id = v_id for update;
    select s.owner_id, s.name into v_seller, v_shop_name from public.shops s where s.id = o.shop_id;

    perform private.wallet_order_pay(me, v_seller, o.id, o.total_cents, o.number);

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

  select available_cents into v_bal from public.wallet_accounts where id = v_acct;
  v_result := jsonb_build_object(
    'ok', true, 'orders', v_out, 'total_cents', v_total,
    'balance_cents', v_bal, 'reused', false);
  insert into public.wallet_checkouts(buyer_id, idempotency_key, cart_hash, result)
  values (me, v_key, v_hash, v_result);
  return v_result;
end $$;

revoke all on function public.wallet_checkout(jsonb, uuid, text) from public, anon;
grant execute on function public.wallet_checkout(jsonb, uuid, text) to authenticated, service_role;
