-- VAlex: commission vendeur et bénéficiaire à 1,90 %.
-- Les frais de portefeuille restent à 5 % et la commission de livraison VAlex reste à 25 %.
BEGIN;

INSERT INTO public.fee_config
  (code,label,rate_bps,payer,base,applies_to,provider,active,priority,notes)
VALUES
  ('seller_sale_commission','Commission VAlex sur vente vendeur',190,'seller','product_subtotal',ARRAY['sale']::text[],NULL,true,12,
   '1,90 % du sous-total produits net de remise lorsque le vendeur assure la livraison ou le retrait. Hors frais de livraison.'),
  ('recipient_transfer_commission','Commission VAlex sur transfert bénéficiaire',190,'recipient','transaction_amount',ARRAY['internal_transfer']::text[],NULL,true,12,
   '1,90 % retenus sur le montant crédité au bénéficiaire. Le débit expéditeur reste le montant brut envoyé.')
ON CONFLICT (code) DO UPDATE SET
  label=EXCLUDED.label,
  rate_bps=EXCLUDED.rate_bps,
  payer=EXCLUDED.payer,
  base=EXCLUDED.base,
  applies_to=EXCLUDED.applies_to,
  provider=EXCLUDED.provider,
  active=EXCLUDED.active,
  priority=EXCLUDED.priority,
  notes=EXCLUDED.notes,
  updated_at=now();

CREATE OR REPLACE FUNCTION public.fee_quote(p_operation text, p_base_cents bigint, p_online boolean DEFAULT false, p_commercial boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_base bigint := greatest(coalesce(p_base_cents, 0), 0);
  v_global boolean;
  v_commercial boolean;
  v_valex_bps int := 0;
  v_kobara_bps int := 0;
  v_global_bps int := 0;
  v_commercial_bps int := 0;
  v_sale_bps int := 0;
  v_transfer_bps int := 0;
  v_sale bigint := 0;
  v_transfer bigint := 0;
  v_valex bigint := 0;
  v_kobara bigint := 0;
  v_global_amt bigint := 0;
  v_commercial_amt bigint := 0;
  v_margin bigint := 0;
  v_total bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  r record;
begin
  if p_operation not in ('sale','internal_transfer','deposit','withdrawal','payout','reward','refund') then
    raise exception 'Operation financiere inconnue.';
  end if;

  for r in
    select * from public.fee_config
    where active
      and p_operation = any (applies_to)
      and (provider is null or p_online)
    order by priority
  loop
    if r.code in ('valex_commission','valex_wallet_fee') then
      v_valex_bps := v_valex_bps + r.rate_bps;
    elsif r.code = 'seller_sale_commission' and p_operation = 'sale' then
      v_sale_bps := v_sale_bps + r.rate_bps;
    elsif r.code = 'recipient_transfer_commission' and p_operation = 'internal_transfer' then
      v_transfer_bps := v_transfer_bps + r.rate_bps;
    elsif r.code = 'kobara' then
      v_kobara_bps := v_kobara_bps + r.rate_bps;
    elsif r.code = 'global_total' then
      v_global := true;
      v_global_bps := r.rate_bps;
    elsif r.code = 'commercial_commission' and p_commercial then
      v_commercial := true;
      v_commercial_bps := r.rate_bps;
    end if;
  end loop;

  if v_global then
    v_global_amt := round(v_base::numeric * v_global_bps / 10000)::bigint;
    v_valex := round(v_base::numeric * v_valex_bps / 10000)::bigint;
    v_sale := round(v_base::numeric * v_sale_bps / 10000)::bigint;
    v_transfer := round(v_base::numeric * v_transfer_bps / 10000)::bigint;
    v_kobara := case when p_online
      then round(v_base::numeric * v_kobara_bps / 10000)::bigint
      else 0 end;
    v_margin := greatest(v_global_amt - v_valex - v_sale - v_transfer - v_kobara, 0);
    v_total := v_global_amt;
  else
    v_valex := round(v_base::numeric * v_valex_bps / 10000)::bigint;
    v_sale := round(v_base::numeric * v_sale_bps / 10000)::bigint;
    v_transfer := round(v_base::numeric * v_transfer_bps / 10000)::bigint;
    v_kobara := case when p_online
      then round(v_base::numeric * v_kobara_bps / 10000)::bigint
      else 0 end;
    v_commercial_amt := case when v_commercial
      then round(v_base::numeric * v_commercial_bps / 10000)::bigint
      else 0 end;
    v_total := v_valex + v_sale + v_transfer + v_kobara + v_commercial_amt;
  end if;

  if v_valex > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'valex_commission', 'label', 'Commission VAlex',
      'rate_bps', v_valex_bps, 'amount_cents', v_valex,
      'payer', 'seller', 'account', 'valex_revenue'));
  end if;
  if v_sale > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'seller_sale_commission', 'label', 'Commission VAlex sur vente',
      'rate_bps', v_sale_bps, 'amount_cents', v_sale,
      'payer', 'seller', 'account', 'valex_revenue'));
  end if;
  if v_transfer > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'recipient_transfer_commission', 'label', 'Commission VAlex sur transfert',
      'rate_bps', v_transfer_bps, 'amount_cents', v_transfer,
      'payer', 'recipient', 'account', 'valex_revenue'));
  end if;
  if v_kobara > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'kobara', 'label', 'Frais Kobara',
      'rate_bps', v_kobara_bps, 'amount_cents', v_kobara,
      'payer', 'seller', 'account', 'kobara_payable'));
  end if;
  if v_margin > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'global_margin', 'label', 'Marge VAlex',
      'rate_bps', v_global_bps - v_valex_bps - v_sale_bps - v_transfer_bps - case when p_online then v_kobara_bps else 0 end,
      'amount_cents', v_margin, 'payer', 'seller', 'account', 'valex_revenue'));
  end if;
  if v_commercial_amt > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'commercial_commission', 'label', 'Commission commerciale',
      'rate_bps', v_commercial_bps, 'amount_cents', v_commercial_amt,
      'payer', 'seller', 'account', 'valex_revenue'));
  end if;

  return jsonb_build_object(
    'operation', p_operation,
    'base_cents', v_base,
    'online', p_online,
    'global_active', coalesce(v_global, false),
    'commercial_active', coalesce(v_commercial, false),
    'total_fee_cents', v_total,
    'seller_commission_cents', v_sale,
    'recipient_commission_cents', v_transfer,
    'net_cents', greatest(v_base - v_total, 0),
    'lines', v_lines
  );
end
$function$;


CREATE OR REPLACE FUNCTION public.buyer_wallet_internal_transfer(p_sender uuid, p_recipient_username text, p_gross_cents bigint, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE
  sender uuid := auth.uid();
  recipient uuid;
  uname text;
  fee bigint;
  net bigint;
  sb bigint;
  rb bigint;
  tid uuid;
  existing public.buyer_wallet_transfers%rowtype;
  q jsonb;
BEGIN
  IF sender IS NULL OR p_sender IS DISTINCT FROM sender THEN
    RAISE EXCEPTION 'Authentification invalide.';
  END IF;

  IF p_gross_cents IS NULL OR p_gross_cents < 100 OR p_gross_cents > 100000000 THEN
    RAISE EXCEPTION 'Transfert autorisé de 1 à 1 000 000 HTG.';
  END IF;

  IF p_idempotency_key IS NULL OR length(trim(p_idempotency_key)) < 12 THEN
    RAISE EXCEPTION 'Référence de transfert invalide.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = sender AND coalesce(is_blocked, false) = true
  ) THEN
    RAISE EXCEPTION 'Ce compte ne peut pas effectuer de transfert.';
  END IF;

  SELECT id, username INTO recipient, uname
  FROM public.profiles
  WHERE lower(username) = lower(trim(p_recipient_username))
    AND coalesce(is_blocked, false) = false
  LIMIT 1;

  IF recipient IS NULL THEN
    RAISE EXCEPTION 'Compte destinataire introuvable ou indisponible.';
  END IF;

  IF recipient = sender THEN
    RAISE EXCEPTION 'Vous ne pouvez pas vous envoyer de l’argent à vous-même.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(sender::text || ':' || p_idempotency_key, 0));

  SELECT * INTO existing
  FROM public.buyer_wallet_transfers
  WHERE sender_id = sender AND idempotency_key = p_idempotency_key;

  IF FOUND THEN
    IF existing.recipient_id IS DISTINCT FROM recipient
       OR existing.gross_cents IS DISTINCT FROM p_gross_cents THEN
      RAISE EXCEPTION 'Cette référence est déjà associée à un autre transfert.';
    END IF;
    RETURN jsonb_build_object(
      'ok', true,
      'duplicate', true,
      'transfer_id', existing.id,
      'gross_cents', existing.gross_cents,
      'fee_cents', existing.fee_cents,
      'net_cents', existing.net_cents
    );
  END IF;

  -- La commission du bénéficiaire est calculée par la configuration financière VAlex.
  -- Kobara n'intervient pas dans un transfert interne.
  q := public.fee_quote('internal_transfer', p_gross_cents, false, false);
  fee := coalesce((q->>'recipient_commission_cents')::bigint, 0);
  net := p_gross_cents - fee;

  IF net <= 0 THEN
    RAISE EXCEPTION 'Montant net invalide.';
  END IF;

  INSERT INTO public.buyer_wallets(user_id)
  VALUES (sender), (recipient)
  ON CONFLICT (user_id) DO NOTHING;

  PERFORM 1
  FROM public.buyer_wallets
  WHERE user_id IN (sender, recipient)
  ORDER BY user_id
  FOR UPDATE;

  SELECT balance_cents INTO sb
  FROM public.buyer_wallets
  WHERE user_id = sender;

  SELECT balance_cents INTO rb
  FROM public.buyer_wallets
  WHERE user_id = recipient;

  IF sb < p_gross_cents THEN
    RAISE EXCEPTION 'Solde insuffisant pour le transfert et la commission VAlex.';
  END IF;

  UPDATE public.buyer_wallets
  SET balance_cents = balance_cents - p_gross_cents, updated_at = now()
  WHERE user_id = sender;

  UPDATE public.buyer_wallets
  SET balance_cents = balance_cents + net, updated_at = now()
  WHERE user_id = recipient;

  INSERT INTO public.buyer_wallet_transfers(
    idempotency_key, sender_id, recipient_id, gross_cents, fee_cents, net_cents
  )
  VALUES (p_idempotency_key, sender, recipient, p_gross_cents, fee, net)
  RETURNING id INTO tid;

  INSERT INTO public.valex_internal_transfer_fees(transfer_id, fee_cents)
  VALUES (tid, fee);

  INSERT INTO public.buyer_wallet_transactions(
    user_id, idempotency_key, transaction_type, amount_cents,
    balance_after_cents, purpose, reference_id, memo
  )
  VALUES
    (
      sender, 'wallet-transfer-out:' || tid::text, 'transfer_sent',
      p_gross_cents, sb - p_gross_cents, 'internal_transfer', tid::text,
      'Transfert interne VAlex · commission bénéficiaire 1,90 % retenue'
    ),
    (
      recipient, 'wallet-transfer-in:' || tid::text, 'transfer_received',
      net, rb + net, 'internal_transfer', tid::text,
      'Transfert reçu via VAlex · montant net'
    );

  RETURN jsonb_build_object(
    'ok', true,
    'duplicate', false,
    'transfer_id', tid,
    'gross_cents', p_gross_cents,
    'fee_cents', fee,
    'net_cents', net
  );
END;
$function$;


CREATE OR REPLACE FUNCTION public.checkout_group_settle(p_checkout_group_id uuid, p_environment text, p_event_id text, p_event_type text, p_payment_id text, p_provider_reference text, p_method text, p_currency text, p_amount_cents bigint, p_fee_cents bigint, p_net_cents bigint)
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
  v_seller_account uuid; v_clearing uuid; v_valex_revenue uuid; v_kobara_cost uuid;
  v_lines jsonb; v_tx uuid; v_event bigint; v_event_status text; v_count integer:=0; v_order_status public.order_status; v_pay_status text; r_cancel record;
begin
  if p_checkout_group_id is null or p_event_id is null or length(trim(p_event_id))<4 then raise exception 'Événement de paiement invalide.'; end if;
  if p_environment not in ('test','live') or p_method not in ('moncash','natcash') or p_currency<>'HTG' then raise exception 'Environnement, moyen ou devise de paiement invalide.'; end if;
  if p_amount_cents is null or p_amount_cents<=0 or p_fee_cents is null or p_fee_cents<0 or p_net_cents is null or p_net_cents<0 or p_fee_cents+p_net_cents<>p_amount_cents then
    raise exception 'Montants du règlement Kobara incohérents.';
  end if;
  if p_event_type not in ('payment.succeeded','payment.failed','payment.expired') then return 'ignored'; end if;
  insert into public.payment_events(provider,event_id,event_type,signature_valid,payload,status)
  values('kobara',p_environment||':'||p_event_type||':'||trim(p_event_id),p_event_type,true,
    jsonb_build_object('checkout_group_id',p_checkout_group_id,'environment',p_environment,'payment_id',p_payment_id,'reference',p_provider_reference,'method',p_method,'currency',p_currency,'amount_cents',p_amount_cents,'fee_cents',p_fee_cents,'net_cents',p_net_cents),'received')
  on conflict(provider,event_id) do nothing returning id into v_event;
  if v_event is null then
    select id,status into v_event,v_event_status from public.payment_events where provider='kobara' and event_id=p_environment||':'||p_event_type||':'||trim(p_event_id);
    if v_event_status='processed' then return 'duplicate'; end if;
    return coalesce(v_event_status,'duplicate');
  end if;
  select * into g from public.checkout_groups where id=p_checkout_group_id for update;
  if g.id is null then raise exception 'Groupe de paiement introuvable.'; end if;
  if g.environment<>p_environment or g.provider<>'kobara' or g.method<>p_method or g.currency<>p_currency then raise exception 'Les informations du webhook ne correspondent pas au paiement initial.'; end if;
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
  v_clearing:=public.platform_account('valex_clearing'); v_valex_revenue:=public.platform_account('valex_revenue'); v_kobara_cost:=public.platform_account('kobara_processing_fee');
  if v_clearing is null or v_valex_revenue is null or v_kobara_cost is null then raise exception 'Comptes de règlement incomplets.'; end if;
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
    -- La commission de 25 % reste appliquée lorsque VAlex livre.
    -- Si le vendeur livre lui-même (ou retrait), la commission de 1,90 % porte sur le sous-total produits net de remise, hors livraison.
    if r.delivered_by='valex' then
      v_valex_fee:=greatest(coalesce(r.commission_cents,0),0);
    else
      v_valex_fee:=coalesce((public.fee_quote('sale',v_base,false,false)->>'seller_commission_cents')::bigint,0);
    end if;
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
      jsonb_build_object('account_id',v_kobara_cost,'bucket','available','amount_cents',v_fee_share)
    );
    select coalesce(jsonb_agg(e),'[]'::jsonb) into v_lines
      from jsonb_array_elements(v_lines) e where (e->>'amount_cents')::bigint<>0;
    v_tx:=public.ledger_post('sale:kobara:'||r.order_id::text,'sale',r.total_cents,v_lines,r.order_id,null,'Vente payée par Kobara ; commission VAlex et frais processeur séparés',null);
    insert into public.wallet_holds(order_id,user_id,amount_cents,status) values(r.order_id,v_seller,v_seller_net,'held');
    update public.orders set payment_status='received',status='confirmed',fulfillment_state='paid',payment_ref='Kobara '||coalesce(p_provider_reference,p_payment_id),updated_at=now() where id=r.order_id;
    insert into public.order_events(order_id,status,actor_id,note) values(r.order_id,'paid',null,'Paiement confirmé par le webhook Kobara. Fonds vendeur bloqués jusqu’à confirmation de réception.');
  end loop;
  update public.checkout_groups set status='paid',provider_payment_id=coalesce(provider_payment_id,p_payment_id),provider_reference=coalesce(provider_reference,p_provider_reference),
    provider_fee_cents=p_fee_cents,provider_net_cents=p_net_cents,paid_at=now(),updated_at=now() where id=g.id;
  update public.payment_events set status='processed',processed_at=now() where id=v_event;
  return 'paid';
end;
$function$;


COMMIT;
