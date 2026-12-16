-- Provider-aware Tranzak checkout and buyer-wallet settlement.
-- The existing Kobara RPCs are intentionally preserved.
alter table public.buyer_wallet_topups
  add column if not exists provider_session_id text,
  add column if not exists provider_fee_cents bigint;
alter table public.buyer_wallet_topups
  drop constraint if exists buyer_wallet_topups_provider_fee_cents_check;
alter table public.buyer_wallet_topups
  add constraint buyer_wallet_topups_provider_fee_cents_check
  check (provider_fee_cents is null or provider_fee_cents >= 0);

CREATE OR REPLACE FUNCTION public.checkout_group_create_v2(p_order_ids uuid[], p_method text, p_idempotency_key text, p_provider text)
 RETURNS TABLE(checkout_group_id uuid, amount_cents bigint, status text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid:=auth.uid(); ord record; n integer:=0; total bigint:=0;
  existing public.checkout_groups%rowtype; new_group uuid;
  matched integer:=0; existing_count integer:=0; v_environment text;
begin
  if me is null then raise exception 'Connectez-vous.'; end if;
  if p_provider not in ('kobara','tranzak') then raise exception 'Prestataire de paiement invalide.'; end if;
  if p_method not in ('moncash','natcash') or (p_provider='kobara' and p_method<>'moncash') then raise exception 'Moyen de paiement indisponible pour ce prestataire.'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key))<16 or length(trim(p_idempotency_key))>120 then raise exception 'Clé de paiement invalide.'; end if;
  if p_order_ids is null or cardinality(p_order_ids)<1 or cardinality(p_order_ids)>10 then raise exception 'Le panier doit contenir entre 1 et 10 commandes boutique.'; end if;
  if cardinality(p_order_ids)<>(select count(distinct x) from unnest(p_order_ids) x) then raise exception 'La liste contient des commandes répétées.'; end if;
  if coalesce((select value from public.app_settings where key='online_pay'),'off')<>'on' then raise exception 'Le paiement VAlex est temporairement indisponible.'; end if;
  select mode into v_environment from public.payment_providers where code=p_provider and active;
  if v_environment is null then raise exception 'Kobara n’est pas encore activé.'; end if;
  if v_environment not in ('test','live') then raise exception 'Environnement Kobara invalide.'; end if;
  select * into existing from public.checkout_groups g where g.buyer_id=me and g.idempotency_key=trim(p_idempotency_key) for update;
  if existing.id is not null then
    select count(*) into matched from public.checkout_group_orders x where x.checkout_group_id=existing.id and x.order_id=any(p_order_ids);
    select count(*) into existing_count from public.checkout_group_orders x where x.checkout_group_id=existing.id;
    if matched<>cardinality(p_order_ids) or existing_count<>cardinality(p_order_ids) or existing.provider<>p_provider or existing.method<>p_method or existing.environment<>v_environment then
      raise exception 'Cette clé de paiement est déjà liée à un autre panier ou environnement.';
    end if;
    return query select existing.id,existing.amount_cents,existing.status,existing.expires_at; return;
  end if;
  for ord in select o.id,o.buyer_id,o.payment_method,o.payment_status,o.status,o.total_cents
    from public.orders o where o.id=any(p_order_ids) order by o.id for update
  loop
    n:=n+1;
    if ord.buyer_id<>me then raise exception 'Une commande ne vous appartient pas.'; end if;
    if ord.payment_method<>'online' then raise exception 'Toutes les commandes doivent utiliser le paiement VAlex.'; end if;
    if ord.payment_status not in ('unpaid','pending') then raise exception 'Une commande n’est plus payable.'; end if;
    if ord.status in ('cancelled','delivered') then raise exception 'Une commande est annulée ou déjà livrée.'; end if;
    if ord.total_cents<=0 then raise exception 'Montant de commande invalide.'; end if;
    if exists(select 1 from public.checkout_group_orders x where x.order_id=ord.id) then raise exception 'Une commande appartient déjà à un paiement groupé.'; end if;
    total:=total+ord.total_cents;
  end loop;
  if n<>cardinality(p_order_ids) then raise exception 'Une commande est introuvable.'; end if;
  if total<=0 then raise exception 'Montant total invalide.'; end if;
  insert into public.checkout_groups(buyer_id,provider,method,currency,amount_cents,idempotency_key,status,environment)
    values(me,p_provider,p_method,'HTG',total,trim(p_idempotency_key),'created',v_environment) returning id into new_group;
  insert into public.checkout_group_orders(checkout_group_id,order_id,amount_cents)
    select new_group,o.id,o.total_cents from public.orders o where o.id=any(p_order_ids);
  return query select g.id,g.amount_cents,g.status,g.expires_at from public.checkout_groups g where g.id=new_group;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.checkout_place_order_group_v2(p_orders jsonb, p_address uuid, p_method text, p_idempotency_key text, p_provider text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  me uuid := auth.uid();
  v_environment text;
  v_existing public.checkout_groups%rowtype;
  v_group record;
  v_entry jsonb;
  v_shop uuid;
  v_items jsonb;
  v_pickup boolean;
  v_relay uuid;
  v_note text;
  v_order record;
  v_order_ids uuid[] := '{}'::uuid[];
  v_orders jsonb := '[]'::jsonb;
  v_shop_ids uuid[] := '{}'::uuid[];
  v_count integer := 0;
  v_item_count integer := 0;
  v_hash text;
  v_total bigint := 0;
begin
  if me is null then
    raise exception 'Connectez-vous pour commander.';
  end if;

  perform private.take_limit('checkout_place_order_group',10,interval '10 minutes');

  if p_provider not in ('kobara','tranzak') then raise exception 'Prestataire de paiement invalide.'; end if;
  if p_method not in ('moncash','natcash') or (p_provider='kobara' and p_method<>'moncash') then
    raise exception 'Moyen de paiement indisponible pour ce prestataire.';
  end if;

  if p_idempotency_key is null
     or length(trim(p_idempotency_key)) < 16
     or length(trim(p_idempotency_key)) > 120 then
    raise exception 'Clé de commande invalide.';
  end if;

  if p_orders is null
     or jsonb_typeof(p_orders) <> 'array'
     or jsonb_array_length(p_orders) < 1
     or jsonb_array_length(p_orders) > 10 then
    raise exception 'Le panier doit contenir entre 1 et 10 boutiques.';
  end if;

  if coalesce((select value from public.app_settings where key='online_pay'),'off') <> 'on' then
    raise exception 'Le paiement central VAlex est temporairement indisponible.';
  end if;

  select mode into v_environment
  from public.payment_providers
  where code=p_provider and active=true;

  if v_environment is null or v_environment not in ('test','live') then
    raise exception 'Le paiement Kobara n’est pas encore activé.';
  end if;

  if exists(select 1 from public.profiles where id=me and is_blocked) then
    raise exception 'Ce compte ne peut pas passer de commande.';
  end if;

  v_hash := md5(p_orders::text);

  select * into v_existing
  from public.checkout_groups
  where buyer_id=me and idempotency_key=trim(p_idempotency_key)
  for update;

  if v_existing.id is not null then
    if v_existing.provider <> p_provider
       or v_existing.method <> p_method
       or v_existing.environment <> v_environment
       or coalesce(v_existing.metadata->>'cart_hash','') <> v_hash then
      raise exception 'Cette clé a déjà été utilisée pour un autre panier.';
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
      'order_id',o.id,
      'order_number',o.number,
      'shop_id',o.shop_id,
      'shop_name',s.name,
      'total_cents',o.total_cents,
      'status',o.status
    ) order by o.created_at,o.id),'[]'::jsonb),
    coalesce(sum(o.total_cents),0)
    into v_orders,v_total
    from public.checkout_group_orders c
    join public.orders o on o.id=c.order_id
    join public.shops s on s.id=o.shop_id
    where c.checkout_group_id=v_existing.id;

    return jsonb_build_object(
      'checkout_group_id',v_existing.id,
      'amount_cents',v_existing.amount_cents,
      'status',v_existing.status,
      'expires_at',v_existing.expires_at,
      'environment',v_existing.environment,
      'method',v_existing.method,
      'orders',v_orders,
      'reused',true
    );
  end if;

  -- Prevent duplicate shops and duplicate variants within each shop payload.
  if (
    select count(*) from (
      select value->>'shop_id' as shop_id
      from jsonb_array_elements(p_orders)
      group by value->>'shop_id'
    ) q
  ) <> jsonb_array_length(p_orders) then
    raise exception 'Une boutique apparaît plusieurs fois dans le panier.';
  end if;

  for v_entry in
    select value from jsonb_array_elements(p_orders)
  loop
    v_count := v_count + 1;

    if jsonb_typeof(v_entry) <> 'object' then
      raise exception 'Une ligne de commande est invalide.';
    end if;

    v_shop := nullif(trim(v_entry->>'shop_id'),'')::uuid;
    v_items := v_entry->'items';
    v_pickup := coalesce((v_entry->>'pickup')::boolean,false);
    v_relay := nullif(trim(v_entry->>'relay_id'),'')::uuid;
    v_note := nullif(trim(v_entry->>'note'),'');

    if v_shop is null then
      raise exception 'Une boutique du panier est manquante.';
    end if;

    if jsonb_typeof(v_items) <> 'array'
       or jsonb_array_length(v_items) < 1
       or jsonb_array_length(v_items) > 100 then
      raise exception 'La liste des articles d’une boutique est invalide.';
    end if;

    if (
      select count(*) from (
        select value->>'variant_id' as variant_id
        from jsonb_array_elements(v_items)
        group by value->>'variant_id'
      ) q
    ) <> jsonb_array_length(v_items) then
      raise exception 'Un article apparaît plusieurs fois dans une même boutique.';
    end if;

    -- The legacy order function is only called from this transaction.
    select * into v_order
    from public.place_order(
      v_shop,
      v_items,
      case when v_pickup then null else p_address end,
      'online',
      null,
      v_note,
      v_pickup
    );

    if v_order.order_id is null then
      raise exception 'La commande d’une boutique n’a pas pu être créée.';
    end if;

    if v_relay is not null then
      if v_pickup then
        raise exception 'Choisissez soit le retrait, soit un relais VAlex.';
      end if;
      perform public.order_use_relay(v_order.order_id,v_relay);
    end if;

    v_order_ids := array_append(v_order_ids,v_order.order_id);
    v_shop_ids := array_append(v_shop_ids,v_shop);
  end loop;

  if cardinality(v_order_ids) <> jsonb_array_length(p_orders) then
    raise exception 'Toutes les commandes du panier n’ont pas été créées.';
  end if;

  -- This creates one single checkout for all shop orders. If this call fails,
  -- Postgres rolls back every order, stock change and relay update above.
  select * into v_group
  from public.checkout_group_create_v2(
    v_order_ids,
    p_method,
    trim(p_idempotency_key),
    p_provider
  );

  update public.checkout_groups
  set metadata=coalesce(metadata,'{}'::jsonb) ||
    jsonb_build_object(
      'cart_hash',v_hash,
      'shop_count',cardinality(v_shop_ids),
      'order_count',cardinality(v_order_ids)
    ),
    updated_at=now()
  where id=v_group.checkout_group_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'order_id',o.id,
    'order_number',o.number,
    'shop_id',o.shop_id,
    'shop_name',s.name,
    'total_cents',o.total_cents,
    'status',o.status
  ) order by o.created_at,o.id),'[]'::jsonb),
  coalesce(sum(o.total_cents),0)
  into v_orders,v_total
  from public.checkout_group_orders c
  join public.orders o on o.id=c.order_id
  join public.shops s on s.id=o.shop_id
  where c.checkout_group_id=v_group.checkout_group_id;

  if v_total <> v_group.amount_cents then
    raise exception 'Le total groupé ne correspond pas aux commandes.';
  end if;

  return jsonb_build_object(
    'checkout_group_id',v_group.checkout_group_id,
    'amount_cents',v_group.amount_cents,
    'status',v_group.status,
    'expires_at',v_group.expires_at,
    'environment',v_environment,
    'method',p_method,
    'orders',v_orders,
    'reused',false
  );
end;
$function$
;
CREATE OR REPLACE FUNCTION public.checkout_group_settle_v2(p_checkout_group_id uuid, p_environment text, p_event_id text, p_event_type text, p_payment_id text, p_provider_reference text, p_method text, p_currency text, p_amount_cents bigint, p_fee_cents bigint, p_net_cents bigint, p_provider text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  g public.checkout_groups%rowtype; r record;
  v_total bigint:=0; v_fee_allocated bigint:=0; v_fee_share bigint:=0;
  v_base bigint:=0; v_ship bigint:=0;
  v_valex_fee bigint:=0; v_seller_net bigint:=0; v_seller uuid;
  v_seller_account uuid; v_clearing uuid; v_valex_revenue uuid; v_provider_cost uuid;
  v_lines jsonb; v_tx uuid; v_event bigint; v_event_status text; v_count integer:=0; v_order_status public.order_status; v_pay_status text; r_cancel record;
begin
  if p_checkout_group_id is null or p_event_id is null or length(trim(p_event_id))<4 then raise exception 'Événement de paiement invalide.'; end if;
  if p_environment not in ('test','live') or p_method not in ('moncash','natcash') or p_currency<>'HTG' or p_provider not in ('kobara','tranzak') then raise exception 'Environnement, moyen ou devise de paiement invalide.'; end if;
  if p_amount_cents is null or p_amount_cents<=0 or p_fee_cents is null or p_fee_cents<0 or p_net_cents is null or p_net_cents<0 or p_fee_cents+p_net_cents<>p_amount_cents then
    raise exception 'Montants du règlement Kobara incohérents.';
  end if;
  if p_event_type not in ('payment.succeeded','payment.failed','payment.expired') then return 'ignored'; end if;
  insert into public.payment_events(provider,event_id,event_type,signature_valid,payload,status)
  values(p_provider,p_environment||':'||p_event_type||':'||trim(p_event_id),p_event_type,true,
    jsonb_build_object('checkout_group_id',p_checkout_group_id,'environment',p_environment,'payment_id',p_payment_id,'reference',p_provider_reference,'method',p_method,'currency',p_currency,'amount_cents',p_amount_cents,'fee_cents',p_fee_cents,'net_cents',p_net_cents),'received')
  on conflict(provider,event_id) do nothing returning id into v_event;
  if v_event is null then
    select id,status into v_event,v_event_status from public.payment_events where provider=p_provider and event_id=p_environment||':'||p_event_type||':'||trim(p_event_id);
    if v_event_status='processed' then return 'duplicate'; end if;
    return coalesce(v_event_status,'duplicate');
  end if;
  select * into g from public.checkout_groups where id=p_checkout_group_id for update;
  if g.id is null then raise exception 'Groupe de paiement introuvable.'; end if;
  if g.environment<>p_environment or g.provider<>p_provider or g.method<>p_method or g.currency<>p_currency then raise exception 'Les informations du webhook ne correspondent pas au paiement initial.'; end if;
  if g.status='paid' then update public.payment_events set status='processed',processed_at=now() where id=v_event; return 'already_paid'; end if;
  if g.status not in ('created','pending','review') then raise exception 'Ce paiement n’est plus payable.'; end if;
  if p_payment_id is not null and g.provider_payment_id is not null and g.provider_payment_id<>p_payment_id then raise exception 'Identifiant de paiement Kobara incohérent.'; end if;
  if p_event_type in ('payment.failed','payment.expired') then
    for r_cancel in
      select order_id
      from public.checkout_group_orders
      where checkout_group_id=g.id
      order by order_id
    loop
      select status,payment_status into v_order_status,v_pay_status
      from public.orders where id=r_cancel.order_id for update;
      if v_order_status is not null
         and v_order_status<>'cancelled'
         and v_pay_status in ('unpaid','pending') then
        perform public._restock(r_cancel.order_id);
        update public.orders
        set status='cancelled',
            payment_status='unpaid',
            cancel_reason=case when p_event_type='payment.expired'
              then 'Session de paiement Kobara expirée.'
              else 'Paiement Kobara refusé.' end,
            updated_at=now()
        where id=r_cancel.order_id;
        insert into public.order_events(order_id,status,actor_id,note)
        values(r_cancel.order_id,'cancelled',null,
          case when p_event_type='payment.expired'
            then 'Annulation après expiration confirmée par Kobara ; stock remis en vente.'
            else 'Annulation après refus confirmé par Kobara ; stock remis en vente.' end);
      end if;
    end loop;
    update public.checkout_groups set status=case when p_event_type='payment.expired' then 'expired' else 'failed' end,
      provider_payment_id=coalesce(provider_payment_id,p_payment_id),provider_reference=coalesce(provider_reference,p_provider_reference),updated_at=now()
      where id=g.id;
    update public.payment_events set status='processed',processed_at=now() where id=v_event;
    return case when p_event_type='payment.expired' then 'expired' else 'failed' end;
  end if;
  if p_amount_cents<>g.amount_cents then raise exception 'Le montant payé ne correspond pas au total attendu.'; end if;
  if now()>g.expires_at and g.status<>'review' then raise exception 'La session de paiement a expiré.'; end if;
  select count(*),coalesce(sum(amount_cents),0) into v_count,v_total from public.checkout_group_orders where checkout_group_id=g.id;
  if v_count<1 or v_total<>g.amount_cents then raise exception 'Répartition du paiement groupé invalide.'; end if;
  v_clearing:=public.platform_account('valex_clearing'); v_valex_revenue:=public.platform_account('valex_revenue'); v_provider_cost:=public.platform_account(p_provider||'_processing_fee');
  if v_clearing is null or v_valex_revenue is null or v_provider_cost is null then raise exception 'Comptes de règlement incomplets.'; end if;
  for r in
    select c.order_id,c.amount_cents,o.buyer_id,o.shop_id,o.status,o.payment_method,o.payment_status,o.subtotal_cents,o.discount_cents,o.shipping_cents,o.total_cents,
      o.delivered_by,o.commission_cents,
      row_number() over(order by c.order_id) as rn,count(*) over() as cnt
    from public.checkout_group_orders c join public.orders o on o.id=c.order_id where c.checkout_group_id=g.id order by c.order_id
  loop
    if r.buyer_id<>g.buyer_id or r.payment_method<>'online' or r.payment_status not in ('unpaid','pending') or r.status in ('cancelled','delivered') or r.total_cents<>r.amount_cents then
      raise exception 'Une commande du groupe n’est plus éligible au paiement.';
    end if;
    if r.rn=r.cnt then v_fee_share:=p_fee_cents-v_fee_allocated;
    else v_fee_share:=round(p_fee_cents::numeric*r.amount_cents/g.amount_cents)::bigint; v_fee_allocated:=v_fee_allocated+v_fee_share; end if;
    v_base:=greatest(coalesce(r.subtotal_cents,0)-coalesce(r.discount_cents,0),0); v_ship:=greatest(coalesce(r.shipping_cents,0),0);
    if v_base+v_ship<>r.total_cents then raise exception 'Le total d’une commande ne correspond plus à son détail.'; end if;
    -- Commission VAlex calculée sur la commande (25 % du total payé si VAlex livre, 0 sinon).
    v_valex_fee:=case when r.delivered_by='valex' then greatest(coalesce(r.commission_cents,0),0) else 0 end;
    if v_valex_fee>r.total_cents then raise exception 'La commission VAlex dépasse le total de la commande.'; end if;
    v_seller_net:=r.total_cents-v_valex_fee-v_fee_share;
    if v_seller_net<0 then raise exception 'Les frais dépassent le montant attribuable au vendeur.'; end if;
    select owner_id into v_seller from public.shops where id=r.shop_id;
    if v_seller is null then raise exception 'Boutique sans propriétaire.'; end if;
    v_seller_account:=public.wallet_account_for(v_seller);
    v_lines:=jsonb_build_array(
      jsonb_build_object('account_id',v_clearing,'bucket','available','amount_cents',-r.total_cents),
      jsonb_build_object('account_id',v_seller_account,'bucket','blocked','amount_cents',v_seller_net),
      jsonb_build_object('account_id',v_valex_revenue,'bucket','available','amount_cents',v_valex_fee),
      jsonb_build_object('account_id',v_provider_cost,'bucket','available','amount_cents',v_fee_share)
    );
    select coalesce(jsonb_agg(e),'[]'::jsonb) into v_lines
      from jsonb_array_elements(v_lines) e where (e->>'amount_cents')::bigint<>0;
    v_tx:=public.ledger_post('sale:'||p_provider||':'||r.order_id::text,'sale',r.total_cents,v_lines,r.order_id,null,'Vente payée par '||p_provider||' ; commission VAlex et frais processeur séparés',null);
    insert into public.wallet_holds(order_id,user_id,amount_cents,status) values(r.order_id,v_seller,v_seller_net,'held');
    update public.orders set payment_status='received',status='confirmed',fulfillment_state='paid',payment_ref=p_provider||' '||coalesce(p_provider_reference,p_payment_id),updated_at=now() where id=r.order_id;
    insert into public.order_events(order_id,status,actor_id,note) values(r.order_id,'paid',null,'Paiement confirmé par le serveur de paiement. Fonds vendeur bloqués jusqu’à confirmation de réception.');
  end loop;
  update public.checkout_groups set status='paid',provider_payment_id=coalesce(provider_payment_id,p_payment_id),provider_reference=coalesce(provider_reference,p_provider_reference),
    provider_fee_cents=p_fee_cents,provider_net_cents=p_net_cents,paid_at=now(),updated_at=now() where id=g.id;
  update public.payment_events set status='processed',processed_at=now() where id=v_event;
  return 'paid';
end;
$function$
;
CREATE OR REPLACE FUNCTION public.buyer_wallet_post(p_user uuid, p_key text, p_type text, p_amount_cents bigint, p_purpose text, p_reference_id text DEFAULT NULL::text, p_provider text DEFAULT NULL::text, p_provider_event_id text DEFAULT NULL::text, p_memo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare w public.buyer_wallets%rowtype; old public.buyer_wallet_transactions%rowtype; newbal bigint;
begin
 if p_user is null or p_key is null or length(trim(p_key))<8 or p_amount_cents is null or p_amount_cents<=0 then raise exception 'Paramètres transaction invalides.'; end if;
 if p_type not in ('topup','purchase','refund','adjustment') then raise exception 'Type transaction invalide.'; end if;
 if p_type='topup' and (p_provider not in ('kobara','tranzak') or p_provider_event_id is null) then raise exception 'Rechargement doit être confirmé par un prestataire autorisé.'; end if;
 select * into old from public.buyer_wallet_transactions where idempotency_key=p_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'balance_cents',old.balance_after_cents); end if;
 insert into public.buyer_wallets(user_id) values(p_user) on conflict(user_id) do nothing;
 select * into w from public.buyer_wallets where user_id=p_user for update;
 if p_type='purchase' then
   if w.balance_cents<p_amount_cents then raise exception 'Solde du portefeuille acheteur insuffisant.'; end if;
   newbal:=w.balance_cents-p_amount_cents;
 else newbal:=w.balance_cents+p_amount_cents;
 end if;
 update public.buyer_wallets set balance_cents=newbal,updated_at=now() where user_id=p_user;
 insert into public.buyer_wallet_transactions(user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,purpose,reference_id,provider,provider_event_id,memo)
 values(p_user,p_key,p_type,p_amount_cents,newbal,p_purpose,p_reference_id,p_provider,p_provider_event_id,p_memo);
 return jsonb_build_object('ok',true,'duplicate',false,'balance_cents',newbal);
end $function$
;
CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle_v2(p_topup_id uuid, p_environment text, p_event_id text, p_event_type text, p_payment_id text, p_reference text, p_method text, p_amount_cents bigint, p_provider text, p_provider_fee_cents bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare t public.buyer_wallet_topups%rowtype;
begin
 if p_provider not in ('kobara','tranzak') or p_event_id is null or length(trim(p_event_id))<4 or p_provider_fee_cents is null or p_provider_fee_cents<0 then raise exception 'Événement de paiement invalide.'; end if;
 select * into t from public.buyer_wallet_topups where id=p_topup_id for update;
 if not found then raise exception 'Rechargement acheteur inconnu.'; end if;
 if t.provider<>p_provider or t.environment<>p_environment or t.method<>p_method or
    (t.provider_payment_id is not null and t.provider_payment_id<>p_payment_id) then
   raise exception 'Le webhook ne correspond pas à la session.';
 end if;
 if t.status='paid' then return 'duplicate_paid'; end if;
 if t.status not in ('created','pending','review') then return t.status; end if;
 if p_event_type='payment.failed' then update public.buyer_wallet_topups set status='failed',provider_event_id=p_event_id,provider_fee_cents=0 where id=t.id; return 'failed'; end if;
 if p_event_type='payment.expired' then update public.buyer_wallet_topups set status='expired',provider_event_id=p_event_id,provider_fee_cents=0 where id=t.id; return 'expired'; end if;
 if p_event_type<>'payment.succeeded' or p_amount_cents<>t.charge_amount_cents then raise exception 'Événement ou montant de paiement invalide.'; end if;
 perform public.buyer_wallet_post(t.user_id,'wallet-topup:'||p_provider||':'||t.id::text,'topup',t.net_amount_cents,'wallet_funding',t.id::text,p_provider,p_event_id,'Recharge acheteur confirmée après retenue des frais VAlex');
 update public.buyer_wallet_topups set status='paid',provider_event_id=p_event_id,provider_reference=coalesce(provider_reference,p_reference),provider_fee_cents=p_provider_fee_cents,paid_at=now() where id=t.id;
 return 'paid';
end $function$
;

revoke all on function public.checkout_group_create_v2(uuid[],text,text,text) from public, anon, authenticated;
grant execute on function public.checkout_group_create_v2(uuid[],text,text,text) to service_role;
revoke all on function public.checkout_place_order_group_v2(jsonb,uuid,text,text,text) from public, anon;
grant execute on function public.checkout_place_order_group_v2(jsonb,uuid,text,text,text) to authenticated, service_role;
revoke all on function public.checkout_group_settle_v2(uuid,text,text,text,text,text,text,text,bigint,bigint,bigint,text) from public, anon, authenticated;
grant execute on function public.checkout_group_settle_v2(uuid,text,text,text,text,text,text,text,bigint,bigint,bigint,text) to service_role;
revoke all on function public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text) to service_role;
revoke all on function public.buyer_wallet_topup_settle_v2(uuid,text,text,text,text,text,text,bigint,text,bigint) from public, anon, authenticated;
grant execute on function public.buyer_wallet_topup_settle_v2(uuid,text,text,text,text,text,text,bigint,text,bigint) to service_role;
