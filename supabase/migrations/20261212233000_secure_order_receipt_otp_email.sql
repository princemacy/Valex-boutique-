-- VAlex: confirmation de réception par code envoyé par e-mail.
-- Le vendeur signale la remise; l'acheteur confirme ensuite. Seule cette
-- confirmation libère la retenue d'une vente en ligne.

DROP FUNCTION IF EXISTS public.order_issue_otp(uuid);
CREATE FUNCTION public.order_issue_otp(p_order uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  me uuid := auth.uid();
  o record;
  v_code text;
  v_salt text;
  v_email text;
  v_email_confirmed_at timestamptz;
  v_notification_id uuid;
  v_expires timestamptz;
  v_masked_email text;
  v_local text;
  v_domain text;
  v_idempotency text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;

  SELECT email, email_confirmed_at
  INTO v_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = me;

  IF v_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmez votre adresse e-mail avant de valider une réception.';
  END IF;

  SELECT * INTO o
  FROM public.orders
  WHERE id = p_order
  FOR UPDATE;

  IF o.id IS NULL THEN RAISE EXCEPTION 'Commande introuvable.'; END IF;
  IF o.buyer_id <> me THEN RAISE EXCEPTION 'Accès refusé.'; END IF;
  IF o.fulfillment_state <> 'delivered_pending_confirmation' THEN
    RAISE EXCEPTION 'Le vendeur doit d’abord signaler la remise de la commande.';
  END IF;

  PERFORM private.take_limit('order_otp_issue', 3, interval '10 minutes');

  v_code := private.valex_random_code6();
  v_salt := encode(extensions.gen_random_bytes(16), 'hex');
  v_expires := now() + interval '30 minutes';

  INSERT INTO public.order_otp(
    order_id, code_hash, salt, expires_at, attempts, consumed_at, created_at
  ) VALUES (
    p_order,
    private.valex_code_hash(v_code || v_salt),
    v_salt, v_expires, 0, NULL, now()
  )
  ON CONFLICT (order_id) DO UPDATE SET
    code_hash = excluded.code_hash,
    salt = excluded.salt,
    expires_at = excluded.expires_at,
    attempts = 0,
    last_attempt_at = NULL,
    consumed_at = NULL,
    created_at = now();

  v_idempotency := 'order-receipt-otp:' || p_order::text || ':' ||
    to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS');

  v_notification_id := public.notify_user(
    me,
    'order_receipt_otp',
    'Code de confirmation de réception',
    'Votre code pour confirmer la réception de la commande ' ||
      coalesce(o.number, p_order::text) || ' est : ' || v_code ||
      '. Il expire dans 30 minutes. Ne partagez ce code avec personne.',
    v_idempotency,
    jsonb_build_object('order_id', p_order, 'expires_at', v_expires)
  );

  IF v_notification_id IS NULL THEN
    RAISE EXCEPTION 'Le message de confirmation n’a pas pu être créé.';
  END IF;

  -- L'OTP est transactionnel et doit être envoyé par e-mail même si les
  -- notifications marketing ou les e-mails facultatifs sont désactivés.
  INSERT INTO public.notification_outbox(notification_id, channel, status, next_attempt_at)
  VALUES (v_notification_id, 'email', 'pending', now())
  ON CONFLICT (notification_id, channel) DO NOTHING;

  INSERT INTO public.order_events(order_id, status, actor_id, note)
  VALUES (p_order, 'otp_issued', me, 'Code de confirmation envoyé par e-mail.');

  v_local := split_part(v_email, '@', 1);
  v_domain := split_part(v_email, '@', 2);
  v_masked_email := left(v_local, 1) ||
    repeat('*', greatest(length(v_local) - 1, 3)) || '@' || v_domain;

  RETURN jsonb_build_object(
    'ok', true,
    'sent', true,
    'email', v_masked_email,
    'expires_at', v_expires
  );
END
$function$;

REVOKE ALL ON FUNCTION public.order_issue_otp(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.order_issue_otp(uuid) TO authenticated, service_role;

-- Le code de réception n'est plus accepté avant que le vendeur ait signalé
-- la remise. L'OTP e-mail reste à usage unique, limité et expirant.
CREATE OR REPLACE FUNCTION public.order_confirm_receipt(p_order uuid, p_code text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  me uuid := auth.uid();
  o record;
  k record;
  v_hash text;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  IF p_code IS NULL OR p_code !~ '^[0-9]{6}$' THEN
    RAISE EXCEPTION 'Code de confirmation invalide.';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Commande introuvable.'; END IF;
  IF o.buyer_id <> me THEN RAISE EXCEPTION 'Accès refusé.'; END IF;
  IF o.fulfillment_state <> 'delivered_pending_confirmation' THEN
    RAISE EXCEPTION 'Le vendeur doit d’abord signaler la remise de la commande.';
  END IF;

  SELECT * INTO k FROM public.order_otp WHERE order_id = p_order FOR UPDATE;
  IF k.order_id IS NULL THEN RAISE EXCEPTION 'Demandez d’abord un code par e-mail.'; END IF;
  IF k.consumed_at IS NOT NULL THEN RAISE EXCEPTION 'Ce code a déjà été utilisé.'; END IF;
  IF now() > k.expires_at THEN RAISE EXCEPTION 'Ce code a expiré. Demandez-en un nouveau.'; END IF;
  PERFORM private.take_limit('order_otp_confirm', 5, interval '10 minutes');
  IF k.attempts >= k.max_attempts THEN
    RAISE EXCEPTION 'Trop de tentatives. Demandez un nouveau code.';
  END IF;

  v_hash := private.valex_code_hash(p_code || k.salt);
  IF v_hash <> k.code_hash THEN
    UPDATE public.order_otp
    SET attempts = attempts + 1, last_attempt_at = now()
    WHERE order_id = p_order;
    PERFORM public.log_security_event(
      'order_otp_failed', 'warning', 'order', p_order::text,
      jsonb_build_object('attempts', k.attempts + 1)
    );
    RETURN 'incorrect';
  END IF;

  UPDATE public.order_otp
  SET consumed_at = now(), last_attempt_at = now()
  WHERE order_id = p_order;

  UPDATE public.orders
  SET fulfillment_state = 'confirmed_received',
      status = 'delivered',
      delivered_at = coalesce(delivered_at, now()),
      confirmed_at = coalesce(confirmed_at, now()),
      payment_status = CASE WHEN payment_method = 'cash' THEN 'received' ELSE payment_status END,
      updated_at = now()
  WHERE id = p_order;

  INSERT INTO public.order_events(order_id, status, actor_id, note)
  VALUES (p_order, 'confirmed_received', me, 'Réception confirmée avec le code e-mail.');

  IF o.payment_method = 'online'
     AND EXISTS (
       SELECT 1 FROM public.wallet_holds
       WHERE order_id = p_order AND status = 'held'
     ) THEN
    PERFORM public.wallet_release_order(p_order, 'Réception confirmée par OTP e-mail');
  END IF;

  RETURN 'confirmed_received';
END
$function$;

-- Aucun code OTP ne doit partir en notification push; il reste dans l'e-mail
-- et dans le centre de notifications privé de l'acheteur.
CREATE OR REPLACE FUNCTION public.push_due(p_limit integer DEFAULT 50)
RETURNS TABLE(
  delivery_id bigint,
  notif_id uuid,
  sub_id uuid,
  endpoint text,
  p256dh text,
  auth text,
  title text,
  body text,
  data jsonb,
  attempts integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_limit int;
BEGIN
  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);

  INSERT INTO public.notification_deliveries(notification_id, subscription_id)
  SELECT n.id, s.id
  FROM public.notifications n
  JOIN public.push_subscriptions s
    ON s.user_id = n.user_id AND s.status = 'active'
  LEFT JOIN public.notification_preferences pref
    ON pref.user_id = n.user_id AND pref.kind = n.kind
  LEFT JOIN public.notification_preferences pref_all
    ON pref_all.user_id = n.user_id AND pref_all.kind = '*'
  WHERE n.created_at > now() - interval '24 hours'
    AND n.kind <> 'order_receipt_otp'
    AND coalesce(pref.push_enabled, pref_all.push_enabled, true)
  ORDER BY n.created_at DESC
  LIMIT 500
  ON CONFLICT (notification_id, subscription_id) DO NOTHING;

  RETURN QUERY
  WITH candidate AS (
    SELECT d.id
    FROM public.notification_deliveries d
    JOIN public.push_subscriptions s2
      ON s2.id = d.subscription_id AND s2.status = 'active'
    JOIN public.notifications n2
      ON n2.id = d.notification_id AND n2.kind <> 'order_receipt_otp'
    WHERE (
      d.status = 'pending'
      OR (d.status = 'sending' AND d.claimed_at < now() - interval '5 minutes')
    )
      AND d.attempts < 5
    ORDER BY d.id
    FOR UPDATE OF d SKIP LOCKED
    LIMIT v_limit
  ), claimed AS (
    UPDATE public.notification_deliveries d
    SET status = 'sending', attempts = d.attempts + 1, claimed_at = now()
    FROM candidate c
    WHERE d.id = c.id
    RETURNING d.id, d.notification_id, d.subscription_id, d.attempts
  )
  SELECT cl.id, cl.notification_id, cl.subscription_id,
         s.endpoint, s.p256dh, s.auth, n.title, n.body, n.data, cl.attempts
  FROM claimed cl
  JOIN public.notifications n ON n.id = cl.notification_id
  JOIN public.push_subscriptions s ON s.id = cl.subscription_id
  ORDER BY cl.id;
END
$function$;

-- Le parcours legacy ne peut plus déclarer une réception sans le code e-mail.
CREATE OR REPLACE FUNCTION public.order_action(
  p_order uuid,
  p_action text,
  p_code text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  o public.orders%rowtype;
  me uuid := auth.uid();
  seller boolean;
  buyer boolean;
  code text;
  online_paid boolean;
  deadline timestamptz;
  event_status text;
  event_note text;
BEGIN
  IF length(coalesce(p_action, '')) > 24 OR length(coalesce(p_note, '')) > 500 THEN
    RAISE EXCEPTION 'Paramètre trop long.';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p_order FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Commande introuvable.'; END IF;

  seller := public.owns_shop(o.shop_id) OR public.is_admin();
  buyer := o.buyer_id = me;
  IF NOT (seller OR buyer) THEN RAISE EXCEPTION 'Accès refusé.'; END IF;

  online_paid := o.payment_method = 'online' AND o.payment_status IN ('received','paid');
  deadline := coalesce(o.accept_by, CASE WHEN o.paid_at IS NOT NULL THEN o.paid_at + interval '24 hours' END);

  IF p_action = 'confirm'
     AND seller
     AND o.status = 'pending'
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN
    IF coalesce(o.seller_decision,'pending') <> 'pending' THEN
      RAISE EXCEPTION 'Cette commande a déjà reçu une décision.';
    END IF;

    IF online_paid AND deadline IS NOT NULL AND deadline <= now() THEN
      PERFORM public._restock(o.id);
      UPDATE public.orders
      SET status='cancelled',
          fulfillment_state='refund_pending',
          seller_decision='expired',
          seller_decided_at=now(),
          refund_due=true,
          cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
          updated_at=now()
      WHERE id=o.id;
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(o.id,'expired',NULL,'Délai d’acceptation dépassé : 24 heures après le paiement confirmé.');
      PERFORM private.queue_kobara_order_refund(
        o.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
      );
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(o.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert Kobara.');
      RETURN 'expired';
    END IF;

    UPDATE public.orders
    SET status='confirmed',
        fulfillment_state='accepted_by_seller',
        seller_decision='accepted',
        seller_decided_at=now(),
        updated_at=now()
    WHERE id=o.id;
    event_status := 'accepted_by_seller';
    event_note := nullif(trim(p_note),'');

  ELSIF p_action = 'ship'
     AND seller
     AND o.status = 'confirmed'
     AND coalesce(o.seller_decision,'accepted') = 'accepted'
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN
    UPDATE public.orders
    SET status='shipped',fulfillment_state='in_transit',updated_at=now()
    WHERE id=o.id;
    event_status := 'in_transit';
    event_note := nullif(trim(p_note),'');

  ELSIF p_action = 'deliver'
     AND seller
     AND o.status IN ('confirmed','shipped')
     AND o.fulfillment_state IN ('accepted_by_seller','preparing','in_transit','ready_for_pickup')
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN
    PERFORM private.take_limit('order_receipt:' || p_order::text, 5, interval '10 minutes');
    IF p_code IS NULL OR length(btrim(p_code)) <> 6 OR btrim(p_code) !~ '^[0-9]{6}$' THEN
      RAISE EXCEPTION 'Code de réception invalide.';
    END IF;
    SELECT receipt_code_hash INTO code
    FROM public.order_secrets
    WHERE order_id=o.id;
    IF private.valex_code_hash(coalesce(trim(p_code),'')) IS DISTINCT FROM code THEN
      RAISE EXCEPTION 'Code de réception incorrect. Demandez-le au client.';
    END IF;

    UPDATE public.orders
    SET status='shipped',
        fulfillment_state='delivered_pending_confirmation',
        delivered_at=coalesce(delivered_at,now()),
        delivered_by=CASE WHEN delivery_mode='pickup' THEN 'pickup' ELSE 'seller' END,
        updated_at=now()
    WHERE id=o.id;
    event_status := 'delivered_pending_confirmation';
    event_note := nullif(trim(p_note),'');

  ELSIF p_action = 'received' AND buyer THEN
    RAISE EXCEPTION 'La confirmation sécurisée se fait avec le code envoyé par e-mail.';

  ELSIF p_action = 'paid'
     AND seller
     AND o.status <> 'cancelled'
     AND o.payment_method <> 'online' THEN
    UPDATE public.orders SET payment_status='received',updated_at=now() WHERE id=o.id;
    event_status := 'payment_received';
    event_note := nullif(trim(p_note),'');

  ELSIF p_action = 'cancel'
     AND seller
     AND o.status='pending'
     AND online_paid
     AND deadline IS NOT NULL
     AND deadline<=now() THEN
    PERFORM public._restock(o.id);
    UPDATE public.orders
    SET status='cancelled',
        fulfillment_state='refund_pending',
        seller_decision='expired',
        seller_decided_at=now(),
        refund_due=true,
        cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
        updated_at=now()
    WHERE id=o.id;
    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES(o.id,'expired',NULL,'Délai d’acceptation dépassé : 24 heures après le paiement confirmé.');
    PERFORM private.queue_kobara_order_refund(
      o.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
    );
    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES(o.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert Kobara.');
    RETURN 'expired';

  ELSIF p_action = 'cancel'
     AND ((buyer AND o.status='pending') OR (seller AND o.status IN ('pending','confirmed'))) THEN
    PERFORM public._restock(o.id);
    event_status := CASE
      WHEN buyer THEN 'buyer_cancelled'
      WHEN o.status='pending' THEN 'seller_rejected'
      ELSE 'seller_cancelled'
    END;
    event_note := coalesce(nullif(trim(p_note),''),CASE
      WHEN buyer THEN 'Annulée par l’acheteur avant acceptation.'
      WHEN o.status='pending' THEN 'Refusée par le vendeur.'
      ELSE 'Annulée par le vendeur.'
    END);

    UPDATE public.orders
    SET status='cancelled',
        fulfillment_state=CASE WHEN online_paid THEN 'refund_pending' ELSE 'cancelled' END,
        seller_decision=CASE
          WHEN buyer THEN 'cancelled_by_buyer'
          WHEN o.status='pending' THEN 'rejected'
          ELSE 'cancelled_by_seller'
        END,
        seller_decided_at=CASE WHEN seller THEN now() ELSE seller_decided_at END,
        refund_due=online_paid,
        cancel_reason=event_note,
        updated_at=now()
    WHERE id=o.id;

    IF online_paid THEN
      PERFORM private.queue_kobara_order_refund(
        o.id,COALESCE(NULLIF(trim(p_note),''),'Remboursement automatique : commande annulée avant livraison.')
      );
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(o.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert Kobara.');
    END IF;

  ELSE
    RAISE EXCEPTION 'Action impossible à cette étape de la commande.';
  END IF;

  INSERT INTO public.order_events(order_id,status,actor_id,note)
  VALUES(o.id,event_status,me,event_note);
  RETURN p_action;
END
$function$;

NOTIFY pgrst, 'reload schema';
