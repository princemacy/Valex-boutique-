
-- VALEX 2026-12-18: use Tranzak for all new external transactions.
-- Historical Kobara records and functions remain only for reconciliation.
-- Wallet fee policy: deposit 3%, withdrawal 5%, internal transfer 3.5%.
-- fee_config columns used by these rules: rate_bps, payer, base.

alter table public.buyer_wallet_topups alter column provider set default 'tranzak';
alter table public.checkout_groups alter column provider set default 'tranzak';
alter table public.ad_payment_attempts alter column provider set default 'tranzak', alter column checkout_method set default 'tranzak';
alter table public.ad_payment_attempts drop constraint if exists ad_payment_attempts_provider_check;
alter table public.ad_payment_attempts add constraint ad_payment_attempts_provider_check check (provider in ('kobara','tranzak'));
alter table public.ad_payment_attempts drop constraint if exists ad_payment_attempts_checkout_method_check;
alter table public.ad_payment_attempts add constraint ad_payment_attempts_checkout_method_check check (checkout_method in ('kobara','tranzak'));
update public.payment_providers set active=false where code='kobara';
update public.payment_providers set active=true,mode='live' where code='tranzak';
update public.fee_config set active=false,notes='Ancienne règle groupée remplacée par les taux séparés du 18/12/2026.' where code='valex_wallet_fee';
insert into public.fee_config(code,label,rate_bps,payer,base,applies_to,provider,active,priority,notes)
values
 ('valex_wallet_deposit_fee','Frais VALEX dépôt portefeuille',300,'requester','payment_amount',array['deposit']::text[],null,true,11,'3% retenus sur chaque dépôt; 100 GDS déposés créditent 97 GDS.'),
 ('valex_wallet_withdrawal_fee','Frais VALEX retrait portefeuille',500,'requester','withdrawal_amount',array['withdrawal']::text[],null,true,11,'5% ajoutés au montant demandé lors des retraits.'),
 ('valex_wallet_transfer_fee','Frais VALEX transfert interne',350,'requester','payment_amount',array['transfer']::text[],null,true,11,'3,5% retenus sur les transferts internes VALEX.')
on conflict (code) do update set label=excluded.label,rate_bps=excluded.rate_bps,payer=excluded.payer,base=excluded.base,applies_to=excluded.applies_to,provider=excluded.provider,active=excluded.active,priority=excluded.priority,notes=excluded.notes,updated_at=now();
update public.fee_config set active=false,notes='Prestataire désactivé pour les nouveaux paiements; conservé pour les anciens rapprochements.' where code='kobara';
insert into public.fee_config(code,label,rate_bps,payer,base,applies_to,provider,active,priority,notes)
values ('tranzak','Frais de traitement Tranzak',450,'seller','payment_amount',array['sale']::text[],'tranzak',true,20,'4,5% de frais d’encaissement MonCash/NatCash publiés par Tranzak; suivis séparément.')
on conflict (code) do update set label=excluded.label,rate_bps=excluded.rate_bps,payer=excluded.payer,base=excluded.base,applies_to=excluded.applies_to,provider=excluded.provider,active=excluded.active,priority=excluded.priority,notes=excluded.notes,updated_at=now();
alter table public.buyer_wallet_withdrawals drop constraint if exists buyer_wallet_withdrawals_amount_cents_check;
alter table public.buyer_wallet_withdrawals add constraint buyer_wallet_withdrawals_amount_cents_check check (amount_cents>=7500 and amount_cents<=7500000);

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
  recipient_key text := trim(coalesce(p_recipient_username, ''));
  account_number_key text;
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

  -- Accept either "1234567" or the exact displayed value "+(487) 1234567".
  IF recipient_key ~ '^[+][(]487[)][[:space:]]*[1-9][0-9]{6}$' THEN
    account_number_key := regexp_replace(
      recipient_key,
      '^[+][(]487[)][[:space:]]*',
      ''
    );
  ELSIF recipient_key ~ '^[1-9][0-9]{6}$' THEN
    account_number_key := recipient_key;
  ELSE
    account_number_key := NULL;
  END IF;

  SELECT id, username
  INTO recipient, uname
  FROM public.profiles
  WHERE (
    (account_number_key IS NOT NULL AND valex_number = account_number_key)
    OR lower(username) = lower(regexp_replace(recipient_key, '^@', ''))
  )
    AND coalesce(is_blocked, false) = false
  ORDER BY CASE
    WHEN account_number_key IS NOT NULL AND valex_number = account_number_key THEN 0
    ELSE 1
  END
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

  -- Preserve the current production transfer fee and settlement rules.
  fee := round(p_gross_cents * 350 / 10000.0)::bigint;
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
      'Transfert interne VAlex · commission 3,5 % retenue'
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
CREATE OR REPLACE FUNCTION public.buyer_wallet_withdraw_create(p_user uuid, p_key text, p_amount_cents bigint, p_method text, p_phone text, p_fee_cents bigint DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  w public.buyer_wallets%rowtype;
  x public.buyer_wallet_withdrawals%rowtype;
  pending_id uuid;
  total bigint;
  newbal bigint;
  v_fee bigint;
begin
  if p_user is null or p_key is null or length(trim(p_key))<12 then
    raise exception 'Identifiant de demande invalide.';
  end if;
  if p_amount_cents is null or p_amount_cents<7500 or p_amount_cents>7500000 then
    raise exception 'Montant de retrait invalide. Limite : 75 à 75 000 HTG.';
  end if;
  if p_method not in ('moncash','natcash')
     or p_phone !~ '^[+]509[0-9]{8}$' then
    raise exception 'Moyen ou numéro de retrait invalide.';
  end if;

  select * into x
  from public.buyer_wallet_withdrawals
  where idempotency_key=p_key;
  if found then
    if x.user_id is distinct from p_user then
      raise exception 'Clé de demande déjà utilisée.';
    end if;
    return jsonb_build_object(
      'ok',true,'duplicate',true,'request_id',x.id,'reference',x.id::text,
      'status',x.status,'fee_cents',x.fee_cents,
      'provider_reference',x.provider_reference,
      'provider_withdrawal_id',x.provider_withdrawal_id,
      'provider_status',x.provider_status
    );
  end if;

  insert into public.buyer_wallets(user_id)
  values(p_user)
  on conflict(user_id) do nothing;

  select * into w
  from public.buyer_wallets
  where user_id=p_user
  for update;

  -- Recheck after locking the wallet so concurrent retries cannot create two requests.
  select * into x
  from public.buyer_wallet_withdrawals
  where idempotency_key=p_key;
  if found then
    if x.user_id is distinct from p_user then
      raise exception 'Clé de demande déjà utilisée.';
    end if;
    return jsonb_build_object(
      'ok',true,'duplicate',true,'request_id',x.id,'reference',x.id::text,
      'status',x.status,'fee_cents',x.fee_cents,
      'provider_reference',x.provider_reference,
      'provider_withdrawal_id',x.provider_withdrawal_id,
      'provider_status',x.provider_status
    );
  end if;

  select id into pending_id
  from public.buyer_wallet_withdrawals
  where user_id=p_user and status in ('requested','processing')
  order by created_at desc
  limit 1;

  if pending_id is not null then
    raise exception 'Une demande de retrait est déjà en cours. Attendez sa résolution avant d’en créer une autre.';
  end if;

  -- VAlex retains its existing 5% wallet withdrawal service fee.
  v_fee := round(p_amount_cents * 500 / 10000.0)::bigint;
  total := p_amount_cents + v_fee;

  if w.balance_cents<total then
    raise exception 'Solde VAlex insuffisant pour le retrait et les frais de service de 5 %%.';
  end if;

  newbal := w.balance_cents-total;
  update public.buyer_wallets
  set balance_cents=newbal,updated_at=now()
  where user_id=p_user;

  insert into public.buyer_wallet_transactions(
    user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,
    purpose,reference_id,provider,memo
  ) values (
    p_user,'buyer-withdrawal:'||p_key,'withdrawal',total,newbal,
    'wallet_withdrawal',p_key,p_method,
    'Demande de retrait portefeuille acheteur · frais VAlex 5 % inclus'
  );

  insert into public.buyer_wallet_withdrawals(
    user_id,idempotency_key,amount_cents,fee_cents,method,phone
  ) values (
    p_user,p_key,p_amount_cents,v_fee,p_method,p_phone
  ) returning * into x;

  return jsonb_build_object(
    'ok',true,'duplicate',false,'request_id',x.id,'reference',x.id::text,
    'status',x.status,'balance_cents',newbal,
    'amount_cents',p_amount_cents,'fee_cents',v_fee,'total_debited_cents',total
  );
end;
$function$;
CREATE OR REPLACE FUNCTION public.ad_payment_settle(p_attempt_id uuid, p_environment text, p_event_id text, p_event_type text, p_payment_id text, p_reference text, p_method text, p_amount_cents bigint, p_fee_cents bigint DEFAULT 0)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  a public.ad_payment_attempts%rowtype;
  c public.ad_campaigns%rowtype;
  v_fee bigint;
  v_net bigint;
  v_clearing uuid;
  v_ads_revenue uuid;
  v_provider_cost uuid;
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

  if a.provider not in ('kobara','tranzak') or a.environment <> p_environment then
    raise exception 'Environnement ou fournisseur de paiement incoherent.';
  end if;
  if a.provider_payment_id is not null and a.provider_payment_id <> p_payment_id then
    raise exception 'Identifiant de paiement different de la session initiale.';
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
    values(c.id,'payment_failed',a.user_id,jsonb_build_object('provider',a.provider,'payment_id',p_payment_id));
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
    values(c.id,'payment_expired',a.user_id,jsonb_build_object('provider',a.provider,'payment_id',p_payment_id));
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
    raise exception 'Frais du service de paiement invalides.';
  end if;
  v_net := p_amount_cents - v_fee;

  v_clearing := public.platform_account('valex_clearing');
  v_ads_revenue := public.platform_account('ads_revenue');
  v_provider_cost := public.platform_account(case when a.provider='tranzak' then 'tranzak_processing_fee' else 'kobara_processing_fee' end);
  if v_clearing is null or v_ads_revenue is null or (v_fee > 0 and v_provider_cost is null) then
    raise exception 'Comptes comptables du paiement publicitaire incomplets.';
  end if;

  if v_fee > 0 then
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id',v_clearing,'bucket','available','amount_cents',-p_amount_cents),
      jsonb_build_object('account_id',v_ads_revenue,'bucket','available','amount_cents',v_net),
      jsonb_build_object('account_id',v_provider_cost,'bucket','available','amount_cents',v_fee)
    );
  else
    v_lines := jsonb_build_array(
      jsonb_build_object('account_id',v_clearing,'bucket','available','amount_cents',-p_amount_cents),
      jsonb_build_object('account_id',v_ads_revenue,'bucket','available','amount_cents',p_amount_cents)
    );
  end if;

  v_tx := public.ledger_post(
    'ad-' || a.provider || ':' || a.id::text,
    'ads',
    p_amount_cents,
    v_lines,
    null,
    null,
    'Publicite payee via ' || a.provider,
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
    'provider',a.provider,'payment_id',p_payment_id,'method',p_method,
    'price_cents',p_amount_cents,'provider_fee_cents',v_fee
  ));

  perform public.ad_tick();
  return 'paid';
end
$function$;
CREATE OR REPLACE FUNCTION public.ad_moderate(p_campaign uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
          jsonb_build_object('account_id',public.platform_account(case when v_attempt.provider='tranzak' then 'tranzak_processing_fee' else 'kobara_processing_fee' end),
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
  v_provider_bps int := 0;
  v_global_bps int := 0;
  v_commercial_bps int := 0;
  v_valex bigint := 0;
  v_provider bigint := 0;
  v_global_amt bigint := 0;
  v_commercial_amt bigint := 0;
  v_margin bigint := 0;
  v_total bigint := 0;
  v_lines jsonb := '[]'::jsonb;
  r record;
begin
  if p_operation not in ('sale','deposit','withdrawal','transfer','payout','reward','refund') then
    raise exception 'Operation financiere inconnue.';
  end if;

  for r in
    select * from public.fee_config
    where active
      and p_operation = any (applies_to)
      and (provider is null or p_online)
    order by priority
  loop
    if r.code in ('valex_commission','valex_wallet_fee','valex_wallet_deposit_fee','valex_wallet_withdrawal_fee','valex_wallet_transfer_fee') then
      v_valex_bps := v_valex_bps + r.rate_bps;
    elsif r.code in ('kobara','tranzak') then
      v_provider_bps := v_provider_bps + r.rate_bps;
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
    v_provider := case when p_online
      then round(v_base::numeric * v_provider_bps / 10000)::bigint
      else 0 end;
    v_margin := greatest(v_global_amt - v_valex - v_provider, 0);
    v_total := v_global_amt;
  else
    v_valex := round(v_base::numeric * v_valex_bps / 10000)::bigint;
    v_provider := case when p_online
      then round(v_base::numeric * v_provider_bps / 10000)::bigint
      else 0 end;
    v_commercial_amt := case when v_commercial
      then round(v_base::numeric * v_commercial_bps / 10000)::bigint
      else 0 end;
    v_total := v_valex + v_provider + v_commercial_amt;
  end if;

  if v_valex > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', case p_operation when 'deposit' then 'valex_wallet_deposit_fee' when 'withdrawal' then 'valex_wallet_withdrawal_fee' when 'transfer' then 'valex_wallet_transfer_fee' else 'valex_commission' end, 'label', case p_operation when 'deposit' then 'Frais VALEX de dépôt' when 'withdrawal' then 'Frais VALEX de retrait' when 'transfer' then 'Frais VALEX de transfert' else 'Commission VALEX' end,
      'rate_bps', v_valex_bps, 'amount_cents', v_valex,
      'payer', case when p_operation in ('deposit','withdrawal','transfer') then 'requester' else 'seller' end, 'account', 'valex_revenue'));
  end if;
  if v_provider > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'tranzak', 'label', 'Frais Tranzak',
      'rate_bps', v_provider_bps, 'amount_cents', v_provider,
      'payer', 'seller', 'account', 'tranzak_processing_fee'));
  end if;
  if v_margin > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'global_margin', 'label', 'Marge VAlex',
      'rate_bps', v_global_bps - v_valex_bps - case when p_online then v_provider_bps else 0 end,
      'amount_cents', v_margin, 'payer', case when p_operation in ('deposit','withdrawal','transfer') then 'requester' else 'seller' end, 'account', 'valex_revenue'));
  end if;
  if v_commercial_amt > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'code', 'commercial_commission', 'label', 'Commission commerciale',
      'rate_bps', v_commercial_bps, 'amount_cents', v_commercial_amt,
      'payer', case when p_operation in ('deposit','withdrawal','transfer') then 'requester' else 'seller' end, 'account', 'valex_revenue'));
  end if;

  return jsonb_build_object(
    'operation', p_operation,
    'base_cents', v_base,
    'online', p_online,
    'global_active', coalesce(v_global, false),
    'commercial_active', coalesce(v_commercial, false),
    'total_fee_cents', v_total,
    'net_cents', greatest(v_base - v_total, 0),
    'lines', v_lines
  );
end
$function$;

revoke all on function public.buyer_wallet_internal_transfer(uuid,text,bigint,text) from public,anon;
grant execute on function public.buyer_wallet_internal_transfer(uuid,text,bigint,text) to authenticated;
revoke all on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint) from public,anon,authenticated;
grant execute on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint) to service_role;
revoke all on function public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text) to service_role;
revoke all on function public.ad_payment_settle(uuid,text,text,text,text,text,text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.ad_payment_settle(uuid,text,text,text,text,text,text,bigint,bigint) to service_role;
