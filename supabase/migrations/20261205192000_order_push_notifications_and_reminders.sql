-- VAlex: commande et rappels push sans fournisseur tiers ni frais par message.
-- First alert + 23 hourly reminders (24 max); buyer delivery reminders every 5 min.
-- Operational push_ kinds use in-app + Web Push delivery, without transactional email.

-- Private, idempotent schedule. No client can read or modify these counters.
CREATE SCHEMA IF NOT EXISTS private;

-- Server-side audit of the single bundled terms + notification-consent action.
-- The client cannot read, update, or delete this record.
CREATE TABLE IF NOT EXISTS private.user_terms_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version text NOT NULL,
  notification_consent boolean NOT NULL DEFAULT true CHECK (notification_consent),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, terms_version)
);

REVOKE ALL ON TABLE private.user_terms_acceptances FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.capture_terms_acceptance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'private', 'pg_temp'
AS $function$
BEGIN
  IF COALESCE(NEW.raw_user_meta_data->>'terms_accepted','false')='true'
     AND NEW.raw_user_meta_data->>'terms_version'='2026-12-05'
     AND NEW.raw_user_meta_data->>'valex_notification_consent'='operational' THEN
    INSERT INTO private.user_terms_acceptances(
      user_id, terms_version, notification_consent, accepted_at
    )
    VALUES (NEW.id, '2026-12-05', true, now())
    ON CONFLICT (user_id, terms_version) DO NOTHING;
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION private.capture_terms_acceptance() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS valex_capture_terms_acceptance ON auth.users;
CREATE TRIGGER valex_capture_terms_acceptance
AFTER INSERT OR UPDATE OF raw_user_meta_data ON auth.users
FOR EACH ROW EXECUTE FUNCTION private.capture_terms_acceptance();

CREATE TABLE IF NOT EXISTS private.order_notification_schedule (
  order_id uuid PRIMARY KEY REFERENCES public.orders(id) ON DELETE CASCADE,
  seller_user_id uuid NOT NULL,
  buyer_user_id uuid NOT NULL,
  accept_deadline timestamptz NOT NULL,
  seller_accept_reminders_sent integer NOT NULL DEFAULT 0
    CHECK (seller_accept_reminders_sent BETWEEN 0 AND 23),
  seller_accept_next_at timestamptz,
  seller_progress_reminders_sent integer NOT NULL DEFAULT 0
    CHECK (seller_progress_reminders_sent BETWEEN 0 AND 3),
  seller_progress_next_at timestamptz,
  buyer_delivery_reminders_sent integer NOT NULL DEFAULT 0
    CHECK (buyer_delivery_reminders_sent BETWEEN 0 AND 12),
  buyer_delivery_next_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE private.order_notification_schedule FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION public.order_action(p_order uuid, p_action text, p_code text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
  deadline := coalesce(o.accept_by, CASE WHEN o.paid_at IS NOT NULL THEN o.paid_at + interval '24 hours' ELSE o.created_at + interval '24 hours' END);

  -- A seller cancellation/refusal must carry an understandable reason.
  -- The automatic 24-hour expiry path remains independent of this guard.
  IF seller
     AND p_action = 'cancel'
     AND o.status IN ('pending','confirmed')
     AND NOT (o.status='pending' AND deadline IS NOT NULL AND deadline<=now())
     AND length(btrim(coalesce(p_note,''))) < 4 THEN
    RAISE EXCEPTION 'Motif de refus requis (4 caractères minimum).';
  END IF;

  IF p_action = 'confirm'
     AND seller
     AND o.status = 'pending'
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN

    IF coalesce(o.seller_decision,'pending') <> 'pending' THEN
      RAISE EXCEPTION 'Cette commande a déjà reçu une décision.';
    END IF;

    IF deadline IS NOT NULL AND deadline <= now() THEN
      PERFORM public._restock(o.id);
      UPDATE public.orders
      SET status='cancelled',
          fulfillment_state=CASE WHEN online_paid THEN 'refund_pending' ELSE 'expired' END,
          seller_decision='expired',
          seller_decided_at=now(),
          refund_due=online_paid,
          cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
          updated_at=now()
      WHERE id=o.id;
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(o.id,'expired',NULL,'Délai d’acceptation du vendeur dépassé : 24 heures après la création ou le paiement de la commande.');
      IF online_paid THEN
        PERFORM private.queue_kobara_order_refund(
          o.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
        );
        INSERT INTO public.order_events(order_id,status,actor_id,note)
        VALUES(o.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert.');
      END IF;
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
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN
    PERFORM private.take_limit('order_receipt:' || p_order::text, 5, interval '10 minutes');
    IF p_code IS NULL OR length(btrim(p_code)) <> 6 OR btrim(p_code) !~ '^[0-9]{6}$' THEN
      RAISE EXCEPTION 'Code de réception invalide.';
    END IF;
    SELECT receipt_code_hash INTO code FROM public.order_secrets WHERE order_id=o.id;
    IF private.valex_code_hash(coalesce(trim(p_code),'')) IS DISTINCT FROM code THEN
      RAISE EXCEPTION 'Code de réception incorrect. Demandez-le au client.';
    END IF;
    UPDATE public.orders
    SET status='delivered',
        fulfillment_state='confirmed_received',
        delivered_at=now(),
        delivered_by=CASE WHEN delivery_mode='pickup' THEN 'pickup' ELSE 'seller' END,
        payment_status=CASE WHEN payment_method='cash' THEN 'received' ELSE payment_status END,
        updated_at=now()
    WHERE id=o.id;
    event_status := 'confirmed_received';
    event_note := nullif(trim(p_note),'');

  ELSIF p_action = 'received'
     AND buyer
     AND o.status IN ('confirmed','shipped')
     AND (o.payment_method <> 'online' OR o.payment_status IN ('received','paid')) THEN
    UPDATE public.orders
    SET status='delivered',
        fulfillment_state='confirmed_received',
        delivered_at=now(),
        updated_at=now()
    WHERE id=o.id;
    event_status := 'confirmed_received';
    event_note := nullif(trim(p_note),'');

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
     AND deadline IS NOT NULL
     AND deadline<=now() THEN
    PERFORM public._restock(o.id);
    UPDATE public.orders
    SET status='cancelled',
        fulfillment_state=CASE WHEN online_paid THEN 'refund_pending' ELSE 'expired' END,
        seller_decision='expired',
        seller_decided_at=now(),
        refund_due=online_paid,
        cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
        updated_at=now()
    WHERE id=o.id;
    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES(o.id,'expired',NULL,'Délai d’acceptation du vendeur dépassé : 24 heures après la création ou le paiement de la commande.');
    IF online_paid THEN
      PERFORM private.queue_kobara_order_refund(
        o.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
      );
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(o.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert.');
    ELSE
      UPDATE public.orders SET fulfillment_state='expired',refund_due=false WHERE id=o.id;
    END IF;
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
$function$
;

CREATE OR REPLACE FUNCTION public.order_transition(p_order uuid, p_to text, p_note text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  me uuid:=auth.uid();
  o public.orders%rowtype;
  v_seller boolean;
  v_buyer boolean;
  v_staff boolean;
  v_allowed boolean:=false;
  v_state text;
  v_legacy text;
  v_decision text;
  v_event text;
  v_refund boolean:=false;
  v_restock boolean:=false;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'Connectez-vous.'; END IF;
  SELECT * INTO o FROM public.orders WHERE id=p_order FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'Commande introuvable.'; END IF;

  v_seller:=public.owns_shop(o.shop_id);
  v_buyer:=o.buyer_id=me;
  v_staff:=public.is_owner() OR public.is_moderator();
  v_state:=p_to;
  v_event:=p_to;

  -- Enforce the seller's refusal/cancellation reason on the server too.
  IF v_seller
     AND p_to='cancelled'
     AND (
       o.fulfillment_state IN ('paid','accepted_by_seller','preparing')
       OR (o.fulfillment_state='pending_payment' AND o.payment_method<>'online')
     )
     AND length(btrim(coalesce(p_note,''))) < 4 THEN
    RAISE EXCEPTION 'Motif de refus requis (4 caractères minimum).';
  END IF;

  IF p_to IN ('confirmed_received','refunded','dispute_open','refund_pending','expired') THEN
    RAISE EXCEPTION 'Cette transition est réservée à une procédure dédiée.';
  END IF;

  -- Buyer may cancel an unpaid draft, or a fully paid order before seller acceptance.
  IF v_buyer AND p_to='cancelled' AND o.fulfillment_state='pending_payment' THEN
    v_allowed:=true; v_state:='cancelled'; v_event:='cancelled'; v_restock:=true;
  ELSIF v_buyer AND p_to='cancelled' AND o.fulfillment_state='paid'
        AND o.seller_decision='pending' THEN
    v_allowed:=true; v_state:='refund_pending'; v_decision:='cancelled_by_buyer';
    v_event:='buyer_cancelled'; v_refund:=true; v_restock:=true;
  END IF;

  IF v_seller THEN
    IF p_to='accepted_by_seller'
       AND (
         (o.fulfillment_state='paid' AND o.payment_status IN ('received','paid'))
         OR (o.fulfillment_state='pending_payment' AND o.payment_method<>'online')
       )
       AND COALESCE(o.seller_decision,'pending')='pending'
       AND COALESCE(o.accept_by,o.created_at+interval '24 hours')>now() THEN
      v_allowed:=true; v_state:='accepted_by_seller';
      v_decision:='accepted'; v_event:='accepted_by_seller';
    ELSIF p_to='preparing' AND o.fulfillment_state='accepted_by_seller' THEN
      v_allowed:=true;
    ELSIF p_to='ready_for_pickup' AND o.fulfillment_state='preparing'
          AND o.delivery_mode='pickup' THEN
      v_allowed:=true;
    ELSIF p_to='in_transit' AND o.fulfillment_state IN ('preparing','accepted_by_seller')
          AND o.delivery_mode<>'pickup' THEN
      v_allowed:=true;
    ELSIF p_to='delivered_pending_confirmation'
          AND o.fulfillment_state IN ('in_transit','ready_for_pickup') THEN
      v_allowed:=true;
    ELSIF p_to='cancelled'
          AND o.fulfillment_state='pending_payment'
          AND o.payment_method<>'online'
          AND COALESCE(o.seller_decision,'pending')='pending' THEN
      v_allowed:=true; v_state:='cancelled'; v_decision:='rejected';
      v_event:='seller_rejected'; v_refund:=false; v_restock:=true;
    ELSIF p_to='cancelled' AND o.fulfillment_state='paid'
          AND COALESCE(o.seller_decision,'pending')='pending' THEN
      v_allowed:=true; v_decision:='rejected'; v_event:='seller_rejected'; v_restock:=true;
      IF o.payment_method='online' AND o.payment_status IN ('received','paid') THEN
        v_state:='refund_pending'; v_refund:=true;
      ELSE
        v_state:='cancelled'; v_refund:=false;
      END IF;
    ELSIF p_to='cancelled' AND o.fulfillment_state IN ('accepted_by_seller','preparing') THEN
      v_allowed:=true; v_decision:='cancelled_by_seller'; v_event:='seller_cancelled'; v_restock:=true;
      IF o.payment_method='online' AND o.payment_status IN ('received','paid') THEN
        v_state:='refund_pending'; v_refund:=true;
      ELSE
        v_state:='cancelled'; v_refund:=false;
      END IF;
    END IF;
  END IF;

  IF v_staff AND p_to IN ('cancelled','expired') AND NOT v_allowed THEN
    v_allowed:=true;
    IF o.payment_method='online' AND o.payment_status IN ('received','paid')
       AND o.fulfillment_state IN ('paid','accepted_by_seller','preparing') THEN
      v_state:='refund_pending'; v_refund:=true; v_restock:=true;
      v_decision:=CASE WHEN p_to='expired' THEN 'expired' ELSE 'cancelled_by_seller' END;
      v_event:=p_to;
    ELSE
      v_state:='cancelled'; v_event:=p_to; v_restock:=true;
    END IF;
  END IF;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Transition impossible à cette étape.';
  END IF;

  IF v_restock THEN PERFORM public._restock(o.id); END IF;

  v_legacy:=CASE v_state
    WHEN 'pending_payment' THEN 'pending'
    WHEN 'paid' THEN 'confirmed'
    WHEN 'accepted_by_seller' THEN 'confirmed'
    WHEN 'preparing' THEN 'confirmed'
    WHEN 'ready_for_pickup' THEN 'confirmed'
    WHEN 'in_transit' THEN 'shipped'
    WHEN 'delivered_pending_confirmation' THEN 'shipped'
    WHEN 'confirmed_received' THEN 'delivered'
    WHEN 'refund_pending' THEN 'cancelled'
    WHEN 'refunded' THEN 'cancelled'
    WHEN 'cancelled' THEN 'cancelled'
    WHEN 'expired' THEN 'cancelled'
    ELSE o.status::text
  END;

  UPDATE public.orders
  SET fulfillment_state=v_state,
      status=v_legacy::public.order_status,
      seller_decision=COALESCE(v_decision,seller_decision),
      seller_decided_at=CASE WHEN v_decision IS NOT NULL THEN now() ELSE seller_decided_at END,
      confirmed_at=CASE WHEN v_state='accepted_by_seller' THEN now() ELSE confirmed_at END,
      shipped_at=CASE WHEN v_state='in_transit' THEN now() ELSE shipped_at END,
      refund_due=CASE WHEN v_refund THEN true ELSE refund_due END,
      cancel_reason=CASE WHEN v_state IN ('refund_pending','cancelled')
        THEN COALESCE(NULLIF(trim(p_note),''),CASE
          WHEN v_decision='rejected' THEN 'Commande refusée par le vendeur.'
          WHEN v_decision='expired' THEN 'Le vendeur n’a pas accepté la commande dans les 24 heures.'
          WHEN v_decision='cancelled_by_buyer' THEN 'Commande annulée par l’acheteur avant acceptation.'
          WHEN v_decision='cancelled_by_seller' THEN 'Commande annulée par le vendeur.'
          ELSE 'Commande annulée.' END)
        ELSE cancel_reason END,
      updated_at=now()
  WHERE id=o.id;

  INSERT INTO public.order_events(order_id,status,actor_id,note)
  VALUES(o.id,v_event,me,NULLIF(trim(p_note),'' ));

  IF v_refund THEN
    PERFORM private.queue_kobara_order_refund(
      o.id,COALESCE(NULLIF(trim(p_note),''),'Remboursement intégral après annulation avant remise.')
    );
    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES(o.id,'refund_pending',me,'Le remboursement est en attente de confirmation du transfert Kobara.');
    RETURN 'refund_pending';
  END IF;

  RETURN v_state;
END
$function$
;

CREATE OR REPLACE FUNCTION public.expire_pending_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  r record;
  n integer:=0;
BEGIN
  FOR r IN
    SELECT id,payment_method
    FROM public.orders
    WHERE COALESCE(accept_by, created_at + interval '24 hours')<=now()
      AND COALESCE(seller_decision,'pending')='pending'
      AND (
        (payment_method='online'
          AND payment_status IN ('received','paid')
          AND fulfillment_state='paid'
          AND paid_at IS NOT NULL)
        OR
        (payment_method<>'online'
          AND fulfillment_state='pending_payment'
          AND status='pending')
      )
    ORDER BY accept_by,id
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public._restock(r.id);
    IF r.payment_method='online' THEN
      UPDATE public.orders
      SET status='cancelled',
          fulfillment_state='refund_pending',
          seller_decision='expired',
          seller_decided_at=now(),
          refund_due=true,
          cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
          updated_at=now()
      WHERE id=r.id;

      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(r.id,'expired',NULL,'Délai d’acceptation du vendeur dépassé : 24 heures après le paiement confirmé.');

      PERFORM private.queue_kobara_order_refund(
        r.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
      );

      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(r.id,'refund_pending',NULL,'Le remboursement est en attente de confirmation du transfert.');
    ELSE
      UPDATE public.orders
      SET status='cancelled',
          fulfillment_state='expired',
          seller_decision='expired',
          seller_decided_at=now(),
          refund_due=false,
          cancel_reason='Le vendeur n’a pas accepté la commande dans les 24 heures.',
          updated_at=now()
      WHERE id=r.id;

      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES(r.id,'expired',NULL,'Commande non acceptée sous 24 heures ; stock remis en vente.');
    END IF;
    n:=n+1;
  END LOOP;

  UPDATE public.orders
  SET refund_due=true,updated_at=now()
  WHERE status='shipped' AND payment_method='online'
    AND due_by IS NOT NULL AND due_by<now()-interval '24 hours'
    AND NOT refund_due;

  RETURN n;
END
$function$;

CREATE OR REPLACE FUNCTION public.alert_orders()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_seller uuid;
  v_paid boolean;
  v_non_online_actionable boolean;
  v_deadline timestamptz;
  v_reason text;
  v_delivery_due timestamptz;
BEGIN
  SELECT s.owner_id INTO v_seller
  FROM public.shops s
  WHERE s.id = NEW.shop_id;

  v_paid := NEW.fulfillment_state = 'paid'
    AND NEW.payment_status IN ('received','paid');
  v_non_online_actionable := NEW.payment_method <> 'online'
    AND NEW.fulfillment_state = 'pending_payment'
    AND NEW.status = 'pending'
    AND COALESCE(NEW.seller_decision,'pending') = 'pending';

  IF TG_OP = 'INSERT' THEN
    IF v_paid OR v_non_online_actionable THEN
      PERFORM public.notify_user(
        v_seller,
        'push_order_seller_new_order',
        'Nouvelle commande ' || NEW.number,
        'Une nouvelle commande est prête. Acceptez-la ou refusez-la avec un motif avant le ' ||
          to_char(COALESCE(NEW.accept_by, now() + interval '24 hours') AT TIME ZONE 'America/Port-au-Prince','DD/MM/YYYY HH24:MI') || '.',
        'order:' || NEW.id::text || ':seller:new',
        jsonb_build_object('order_id', NEW.id, 'url', '#/commandes?t=pending', 'audience', 'seller')
      );
      IF v_paid THEN
        PERFORM public.notify_user(
          NEW.buyer_id,
          'push_order_buyer_payment_confirmed',
          'Paiement confirmé · ' || NEW.number,
          'Votre paiement est confirmé. La boutique doit maintenant accepter votre commande sous 24 heures.',
          'order:' || NEW.id::text || ':buyer:paid',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
      ELSE
        PERFORM public.notify_user(
          NEW.buyer_id,
          'push_order_buyer_placed',
          'Commande envoyée · ' || NEW.number,
          'Votre commande est enregistrée. Le vendeur doit maintenant l’accepter ou la refuser sous 24 heures.',
          'order:' || NEW.id::text || ':buyer:placed',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
      END IF;
      IF v_seller IS NOT NULL AND NEW.buyer_id IS NOT NULL THEN
        INSERT INTO private.order_notification_schedule(
          order_id, seller_user_id, buyer_user_id, accept_deadline,
          seller_accept_reminders_sent, seller_accept_next_at
        )
        VALUES (
          NEW.id, v_seller, NEW.buyer_id,
          COALESCE(NEW.accept_by, now() + interval '24 hours'),
          0, now() + interval '1 hour'
        )
        ON CONFLICT (order_id) DO NOTHING;
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- First paid/ready event: one immediate alert for each party, then hourly
  -- seller reminders are scheduled. The dedupe key protects retried triggers.
  IF (v_paid AND NOT (
        OLD.fulfillment_state = 'paid' AND OLD.payment_status IN ('received','paid')
      ))
     OR (
        v_non_online_actionable
        AND NOT (
          OLD.payment_method <> 'online'
          AND OLD.fulfillment_state = 'pending_payment'
          AND OLD.status = 'pending'
          AND COALESCE(OLD.seller_decision,'pending') = 'pending'
        )
     ) THEN
    PERFORM public.notify_user(
      v_seller,
      'push_order_seller_new_order',
      'Nouvelle commande ' || NEW.number,
      'Une nouvelle commande est prête. Acceptez-la ou refusez-la avec un motif avant le ' ||
        to_char(COALESCE(NEW.accept_by, now() + interval '24 hours') AT TIME ZONE 'America/Port-au-Prince','DD/MM/YYYY HH24:MI') || '.',
      'order:' || NEW.id::text || ':seller:new',
      jsonb_build_object('order_id', NEW.id, 'url', '#/commandes?t=pending', 'audience', 'seller')
    );
    IF v_paid THEN
      PERFORM public.notify_user(
        NEW.buyer_id,
        'push_order_buyer_payment_confirmed',
        'Paiement confirmé · ' || NEW.number,
        'Votre paiement est confirmé. La boutique doit maintenant accepter votre commande sous 24 heures.',
        'order:' || NEW.id::text || ':buyer:paid',
        jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
      );
    ELSE
      PERFORM public.notify_user(
        NEW.buyer_id,
        'push_order_buyer_placed',
        'Commande envoyée · ' || NEW.number,
        'Votre commande est enregistrée. Le vendeur doit maintenant l’accepter ou la refuser sous 24 heures.',
        'order:' || NEW.id::text || ':buyer:placed',
        jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
      );
    END IF;
    IF v_seller IS NOT NULL AND NEW.buyer_id IS NOT NULL THEN
      INSERT INTO private.order_notification_schedule(
        order_id, seller_user_id, buyer_user_id, accept_deadline,
        seller_accept_reminders_sent, seller_accept_next_at
      )
      VALUES (
        NEW.id, v_seller, NEW.buyer_id,
        COALESCE(NEW.accept_by, now() + interval '24 hours'),
        0, now() + interval '1 hour'
      )
      ON CONFLICT (order_id) DO NOTHING;
    END IF;
  END IF;

  IF OLD.fulfillment_state IS DISTINCT FROM NEW.fulfillment_state THEN
    CASE NEW.fulfillment_state
      WHEN 'accepted_by_seller' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_accepted',
          'Commande acceptée · ' || NEW.number,
          'Le vendeur a accepté votre commande et commence à la préparer.',
          'order:' || NEW.id::text || ':buyer:accepted',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_reminders_sent = 0,
            seller_progress_next_at = now() + interval '12 hours',
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'preparing' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_preparing',
          'Préparation en cours · ' || NEW.number,
          'La boutique prépare votre commande.',
          'order:' || NEW.id::text || ':buyer:preparing',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = now() + interval '12 hours',
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'ready_for_pickup' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_ready',
          'Commande prête · ' || NEW.number,
          'Votre commande est prête pour le retrait. Consultez son suivi VAlex.',
          'order:' || NEW.id::text || ':buyer:ready',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        v_delivery_due := GREATEST(COALESCE(NEW.due_by, now() + interval '24 hours'), now() + interval '1 hour');
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = v_delivery_due,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'in_transit' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_in_transit',
          'Commande en route · ' || NEW.number,
          'Votre commande est en route. Suivez sa progression depuis votre compte VAlex.',
          'order:' || NEW.id::text || ':buyer:in-transit',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        v_delivery_due := GREATEST(COALESCE(NEW.due_by, now() + interval '24 hours'), now() + interval '1 hour');
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = v_delivery_due,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'delivered_pending_confirmation' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_delivery_waiting',
          'Confirmez la réception · ' || NEW.number,
          'Le vendeur a indiqué que le colis vous a été remis. Confirmez uniquement si vous avez bien reçu l’article, ou signalez un problème.',
          'order:' || NEW.id::text || ':buyer:delivery-waiting',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_reminders_sent = 0,
            buyer_delivery_next_at = now() + interval '5 minutes',
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'confirmed_received' THEN
        PERFORM public.notify_user(
          NEW.buyer_id, 'push_order_buyer_received',
          'Réception confirmée · ' || NEW.number,
          'Merci. La réception de votre commande est confirmée.',
          'order:' || NEW.id::text || ':buyer:received',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
        );
        PERFORM public.notify_user(
          v_seller, 'push_order_seller_received',
          'Réception confirmée · ' || NEW.number,
          'Le client a confirmé la réception de sa commande.',
          'order:' || NEW.id::text || ':seller:received',
          jsonb_build_object('order_id', NEW.id, 'url', '#/commandes?t=delivered', 'audience', 'seller')
        );
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_next_at = NULL,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'refund_pending' THEN
        v_reason := NULLIF(BTRIM(NEW.cancel_reason), '');
        IF NEW.seller_decision = 'rejected' THEN
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_rejected',
            'Commande refusée · ' || NEW.number,
            'Le vendeur a refusé votre commande. Motif : ' || COALESCE(v_reason, 'Motif non communiqué') || ' Le remboursement suit son traitement.',
            'order:' || NEW.id::text || ':buyer:rejected',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        ELSE
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_refund_pending',
            'Remboursement en cours · ' || NEW.number,
            'Votre commande a été annulée. ' || COALESCE(v_reason, 'Le remboursement suit son traitement.'),
            'order:' || NEW.id::text || ':buyer:refund-pending',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        END IF;
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_next_at = NULL,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'cancelled' THEN
        v_reason := NULLIF(BTRIM(NEW.cancel_reason), '');
        IF NEW.seller_decision = 'rejected' THEN
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_rejected',
            'Commande refusée · ' || NEW.number,
            'Le vendeur a refusé votre commande. Motif : ' || COALESCE(v_reason, 'Motif non communiqué'),
            'order:' || NEW.id::text || ':buyer:rejected',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        ELSE
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_cancelled',
            'Commande annulée · ' || NEW.number,
            COALESCE(v_reason, 'Votre commande a été annulée.'),
            'order:' || NEW.id::text || ':buyer:cancelled',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        END IF;
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_next_at = NULL,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'expired' THEN
        IF NEW.payment_method='online' THEN
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_refund_pending',
            'Délai dépassé · ' || NEW.number,
            'La boutique n’a pas répondu dans les 24 heures. Votre commande est expirée et le remboursement suit son traitement.',
            'order:' || NEW.id::text || ':buyer:expired',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        ELSE
          PERFORM public.notify_user(
            NEW.buyer_id, 'push_order_buyer_expired',
            'Commande expirée · ' || NEW.number,
            'La boutique n’a pas répondu dans les 24 heures. Si vous avez déjà payé directement le vendeur, contactez-le dans la messagerie VAlex pour organiser le remboursement.',
            'order:' || NEW.id::text || ':buyer:expired',
            jsonb_build_object('order_id', NEW.id, 'url', '#/commande/' || NEW.id::text, 'audience', 'buyer')
          );
        END IF;
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_next_at = NULL,
            updated_at = now()
        WHERE order_id = NEW.id;

      WHEN 'dispute_open' THEN
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL,
            seller_progress_next_at = NULL,
            buyer_delivery_next_at = NULL,
            updated_at = now()
        WHERE order_id = NEW.id;
      ELSE
        NULL;
    END CASE;
  END IF;

  RETURN NEW;
END
$function$;


DROP TRIGGER IF EXISTS alert_orders ON public.orders;
CREATE TRIGGER alert_orders
AFTER INSERT OR UPDATE OF status, fulfillment_state, payment_status
ON public.orders
FOR EACH ROW EXECUTE FUNCTION public.alert_orders();

CREATE OR REPLACE FUNCTION private.dispatch_order_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_next integer;
  v_sent integer := 0;
BEGIN
  FOR r IN
    SELECT
      s.order_id, s.seller_user_id, s.buyer_user_id, s.accept_deadline,
      s.seller_accept_reminders_sent, s.seller_accept_next_at,
      s.seller_progress_reminders_sent, s.seller_progress_next_at,
      s.buyer_delivery_reminders_sent, s.buyer_delivery_next_at,
      o.number, o.fulfillment_state, o.seller_decision,
      o.payment_method, o.payment_status, o.status
    FROM public.orders o
    JOIN private.order_notification_schedule s ON s.order_id = o.id
    WHERE (s.seller_accept_next_at IS NOT NULL AND s.seller_accept_next_at <= now())
       OR (s.seller_progress_next_at IS NOT NULL AND s.seller_progress_next_at <= now())
       OR (s.buyer_delivery_next_at IS NOT NULL AND s.buyer_delivery_next_at <= now())
    ORDER BY s.created_at
    LIMIT 200
    FOR UPDATE OF o, s SKIP LOCKED
  LOOP
    -- 1 initial alert + at most 23 hourly reminders = 24 seller alerts.
    IF r.seller_accept_next_at IS NOT NULL AND r.seller_accept_next_at <= now() THEN
      IF (
           (r.fulfillment_state = 'paid' AND r.payment_status IN ('received','paid'))
           OR (r.fulfillment_state = 'pending_payment' AND r.payment_method<>'online' AND r.status='pending')
         )
         AND COALESCE(r.seller_decision, 'pending') = 'pending'
         AND now() < r.accept_deadline
         AND r.seller_accept_reminders_sent < 23 THEN
        v_next := r.seller_accept_reminders_sent + 1;
        PERFORM public.notify_user(
          r.seller_user_id,
          'push_seller_accept_reminder',
          'Rappel : commande à accepter · ' || r.number,
          'Une commande attend encore votre décision. Acceptez-la ou refusez-la avec un motif avant l’échéance des 24 heures.',
          'push:seller-accept:' || r.order_id::text || ':' || v_next::text,
          jsonb_build_object('order_id', r.order_id, 'url', '#/commandes?t=pending', 'audience', 'seller')
        );
        UPDATE private.order_notification_schedule
        SET seller_accept_reminders_sent = v_next,
            seller_accept_next_at = CASE
              WHEN v_next < 23 AND r.accept_deadline > now() + interval '1 hour'
              THEN now() + interval '1 hour'
              ELSE NULL
            END,
            updated_at = now()
        WHERE order_id = r.order_id;
        v_sent := v_sent + 1;
      ELSE
        UPDATE private.order_notification_schedule
        SET seller_accept_next_at = NULL, updated_at = now()
        WHERE order_id = r.order_id;
      END IF;
    END IF;

    -- After acceptance, nudge a slow seller at most 3 times, 12 h apart.
    IF r.seller_progress_next_at IS NOT NULL AND r.seller_progress_next_at <= now() THEN
      IF r.fulfillment_state IN ('accepted_by_seller','preparing','ready_for_pickup','in_transit')
         AND r.seller_progress_reminders_sent < 3 THEN
        v_next := r.seller_progress_reminders_sent + 1;
        PERFORM public.notify_user(
          r.seller_user_id,
          'push_seller_progress_reminder',
          'Suivi de commande à mettre à jour · ' || r.number,
          CASE r.fulfillment_state
            WHEN 'accepted_by_seller' THEN 'Vous avez accepté cette commande, mais sa préparation n’a pas encore commencé.'
            WHEN 'preparing' THEN 'Cette commande est toujours en préparation. Mettez son suivi à jour si une étape a avancé.'
            WHEN 'ready_for_pickup' THEN 'Cette commande attend encore son retrait. Vérifiez que le client a reçu les informations nécessaires.'
            ELSE 'Cette commande est toujours indiquée en route. Vérifiez son acheminement et actualisez le suivi.'
          END,
          'push:seller-progress:' || r.order_id::text || ':' || v_next::text,
          jsonb_build_object('order_id', r.order_id, 'url', '#/commandes?t=shipped', 'audience', 'seller')
        );
        UPDATE private.order_notification_schedule
        SET seller_progress_reminders_sent = v_next,
            seller_progress_next_at = CASE WHEN v_next < 3 THEN now() + interval '12 hours' ELSE NULL END,
            updated_at = now()
        WHERE order_id = r.order_id;
        v_sent := v_sent + 1;
      ELSE
        UPDATE private.order_notification_schedule
        SET seller_progress_next_at = NULL, updated_at = now()
        WHERE order_id = r.order_id;
      END IF;
    END IF;

    -- 12 five-minute reminders (one hour maximum), stopped by receipt or dispute.
    IF r.buyer_delivery_next_at IS NOT NULL AND r.buyer_delivery_next_at <= now() THEN
      IF r.fulfillment_state = 'delivered_pending_confirmation'
         AND r.buyer_delivery_reminders_sent < 12 THEN
        v_next := r.buyer_delivery_reminders_sent + 1;
        PERFORM public.notify_user(
          r.buyer_user_id,
          'push_buyer_delivery_reminder',
          'Rappel de réception · ' || r.number,
          'Votre commande attend votre confirmation. Confirmez uniquement si vous avez bien reçu le colis, ou signalez un problème depuis son suivi.',
          'push:buyer-delivery:' || r.order_id::text || ':' || v_next::text,
          jsonb_build_object('order_id', r.order_id, 'url', '#/commande/' || r.order_id::text, 'audience', 'buyer')
        );
        UPDATE private.order_notification_schedule
        SET buyer_delivery_reminders_sent = v_next,
            buyer_delivery_next_at = CASE WHEN v_next < 12 THEN now() + interval '5 minutes' ELSE NULL END,
            updated_at = now()
        WHERE order_id = r.order_id;
        v_sent := v_sent + 1;
      ELSE
        UPDATE private.order_notification_schedule
        SET buyer_delivery_next_at = NULL, updated_at = now()
        WHERE order_id = r.order_id;
      END IF;
    END IF;
  END LOOP;

  RETURN v_sent;
END
$function$;


-- Per-user notification preferences resolve exact kind, then role family, then global.
CREATE OR REPLACE FUNCTION public.my_notifications(p_limit integer DEFAULT 30)
 RETURNS SETOF public.notifications
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT n.*
  FROM public.notifications n
  LEFT JOIN public.notification_preferences pref
    ON pref.user_id = n.user_id AND pref.kind = n.kind
  LEFT JOIN public.notification_preferences pref_family
    ON pref_family.user_id = n.user_id
   AND pref_family.kind = CASE
     WHEN n.kind LIKE 'push_order_seller_%' THEN 'push_order_seller_'
     WHEN n.kind LIKE 'push_order_buyer_%' THEN 'push_order_buyer_'
     WHEN n.kind LIKE 'push_seller_%' THEN 'push_seller_'
     WHEN n.kind LIKE 'push_buyer_%' THEN 'push_buyer_'
     ELSE NULL
   END
  LEFT JOIN public.notification_preferences pref_all
    ON pref_all.user_id = n.user_id AND pref_all.kind = '*'
  WHERE n.user_id = auth.uid()
    AND coalesce(pref.in_app_enabled, pref_family.in_app_enabled, pref_all.in_app_enabled, true)
  ORDER BY n.created_at DESC
  LIMIT least(greatest(coalesce(p_limit, 30), 1), 100);
$function$;

CREATE OR REPLACE FUNCTION public.push_due(p_limit integer DEFAULT 50)
 RETURNS TABLE(
   delivery_id bigint, notif_id uuid, sub_id uuid,
   endpoint text, p256dh text, auth text,
   title text, body text, data jsonb, attempts integer
 )
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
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
  LEFT JOIN public.notification_preferences pref_family
    ON pref_family.user_id = n.user_id
   AND pref_family.kind = CASE
     WHEN n.kind LIKE 'push_order_seller_%' THEN 'push_order_seller_'
     WHEN n.kind LIKE 'push_order_buyer_%' THEN 'push_order_buyer_'
     WHEN n.kind LIKE 'push_seller_%' THEN 'push_seller_'
     WHEN n.kind LIKE 'push_buyer_%' THEN 'push_buyer_'
     ELSE NULL
   END
  LEFT JOIN public.notification_preferences pref_all
    ON pref_all.user_id = n.user_id AND pref_all.kind = '*'
  WHERE n.created_at > now() - interval '24 hours'
    AND coalesce(pref.push_enabled, pref_family.push_enabled, pref_all.push_enabled, true)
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
      ON n2.id = d.notification_id
    LEFT JOIN public.notification_preferences pref2
      ON pref2.user_id = n2.user_id AND pref2.kind = n2.kind
    LEFT JOIN public.notification_preferences pref_family2
      ON pref_family2.user_id = n2.user_id
     AND pref_family2.kind = CASE
       WHEN n2.kind LIKE 'push_order_seller_%' THEN 'push_order_seller_'
       WHEN n2.kind LIKE 'push_order_buyer_%' THEN 'push_order_buyer_'
       WHEN n2.kind LIKE 'push_seller_%' THEN 'push_seller_'
       WHEN n2.kind LIKE 'push_buyer_%' THEN 'push_buyer_'
       ELSE NULL
     END
    LEFT JOIN public.notification_preferences pref_all2
      ON pref_all2.user_id = n2.user_id AND pref_all2.kind = '*'
    WHERE (
      d.status = 'pending'
      OR (d.status = 'sending' AND d.claimed_at < now() - interval '5 minutes')
    )
      AND d.attempts < 5
      AND coalesce(pref2.push_enabled, pref_family2.push_enabled, pref_all2.push_enabled, true)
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
         sp.endpoint, sp.p256dh, sp.auth, n.title, n.body, n.data, cl.attempts
  FROM claimed cl
  JOIN public.notifications n ON n.id = cl.notification_id
  JOIN public.push_subscriptions sp ON sp.id = cl.subscription_id
  ORDER BY cl.id;
END
$function$;

REVOKE ALL ON FUNCTION private.dispatch_order_reminders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.dispatch_order_reminders() TO postgres;

DO $cron$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id
  FROM cron.job
  WHERE jobname = 'valex-order-reminders';

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;

  PERFORM cron.schedule(
    'valex-order-reminders',
    '*/5 * * * *',
    'SELECT private.dispatch_order_reminders();'
  );
END
$cron$;
