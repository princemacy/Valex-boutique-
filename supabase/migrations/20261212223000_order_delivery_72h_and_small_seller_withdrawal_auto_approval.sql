-- VAlex: delai de traitement des commandes et pre-approbation limitee des retraits vendeurs.
-- Le paiement reel des retraits reste manuel: "approved" n'est jamais "paid".

CREATE OR REPLACE FUNCTION private.set_order_delivery_deadline_72h()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.fulfillment_state = 'accepted_by_seller'
     AND OLD.fulfillment_state IS DISTINCT FROM 'accepted_by_seller' THEN
    NEW.due_by := now() + interval '72 hours';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.set_order_delivery_deadline_72h()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_order_delivery_deadline_72h ON public.orders;
CREATE TRIGGER zz_order_delivery_deadline_72h
BEFORE UPDATE ON public.orders
FOR EACH ROW EXECUTE FUNCTION private.set_order_delivery_deadline_72h();

-- Le cron existant appelle cette fonction toutes les dix minutes.
-- Les commandes non acceptees expirent apres 24 h; celles acceptees doivent
-- atteindre l'etape de remise dans les 72 h qui suivent l'acceptation.
CREATE OR REPLACE FUNCTION public.expire_pending_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, pg_temp
AS $function$
DECLARE
  r record;
  n integer := 0;
  v_paid boolean;
  v_online boolean;
  v_reason text;
BEGIN
  -- 1) Delai de decision vendeur: 24 h a partir de accept_by.
  FOR r IN
    SELECT id, payment_method, payment_status
    FROM public.orders
    WHERE status = 'pending'
      AND coalesce(seller_decision, 'pending') = 'pending'
      AND accept_by IS NOT NULL
      AND accept_by <= now()
      AND (payment_method <> 'online' OR payment_status IN ('received','paid'))
    ORDER BY accept_by
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public._restock(r.id);
    v_online := r.payment_method = 'online';
    v_paid := r.payment_status IN ('received','paid');
    v_reason := 'Le vendeur n’a pas accepté la commande dans les 24 heures.';

    UPDATE public.orders
    SET status = 'cancelled',
        fulfillment_state = CASE
          WHEN v_paid THEN 'refund_pending'
          ELSE 'expired'
        END,
        seller_decision = 'expired',
        seller_decided_at = now(),
        refund_due = v_paid,
        cancel_reason = v_reason,
        updated_at = now()
    WHERE id = r.id;

    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES (r.id,'expired',NULL,'Délai d’acceptation vendeur dépassé : 24 heures.');

    IF v_paid AND v_online THEN
      PERFORM private.queue_kobara_order_refund(
        r.id,'Remboursement automatique : le vendeur n’a pas accepté la commande dans les 24 heures.'
      );
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES (r.id,'refund_pending',NULL,'Le remboursement Kobara est en attente de confirmation.');
    ELSIF v_paid THEN
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES (r.id,'refund_pending',NULL,'Paiement reçu hors ligne : remboursement manuel requis.');
    END IF;
    n := n + 1;
  END LOOP;

  -- 2) Delai de remise: 72 h depuis l'acceptation du vendeur.
  -- 'ready_for_pickup' et 'delivered_pending_confirmation' sont deja des
  -- etapes de remise et ne sont donc pas penalisees ici.
  FOR r IN
    SELECT id, payment_method, payment_status
    FROM public.orders
    WHERE fulfillment_state IN ('accepted_by_seller','preparing','in_transit')
      AND due_by IS NOT NULL
      AND due_by <= now()
      AND NOT refund_due
    ORDER BY due_by
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public._restock(r.id);
    v_paid := r.payment_status IN ('received','paid');
    v_online := r.payment_method = 'online';
    v_reason := 'Le délai maximal de remise de 72 heures après acceptation est dépassé.';

    UPDATE public.orders
    SET status = 'cancelled',
        fulfillment_state = CASE
          WHEN v_paid THEN 'refund_pending'
          ELSE 'expired'
        END,
        seller_decision = 'expired',
        seller_decided_at = now(),
        refund_due = v_paid,
        cancel_reason = v_reason,
        updated_at = now()
    WHERE id = r.id;

    INSERT INTO public.order_events(order_id,status,actor_id,note)
    VALUES (r.id,'expired',NULL,v_reason);

    IF v_paid AND v_online THEN
      PERFORM private.queue_kobara_order_refund(
        r.id,'Remboursement automatique : délai de remise de 72 heures dépassé.'
      );
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES (r.id,'refund_pending',NULL,'Le remboursement Kobara est en attente de confirmation.');
    ELSIF v_paid THEN
      INSERT INTO public.order_events(order_id,status,actor_id,note)
      VALUES (r.id,'refund_pending',NULL,'Paiement reçu hors ligne : remboursement manuel requis.');
    END IF;
    n := n + 1;
  END LOOP;

  RETURN n;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_pending_orders() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_pending_orders() TO service_role;

-- Les vendeurs actifs avec une boutique approuvée obtiennent une approbation
-- automatique pour les demandes <= 50 000 HTG. Le paiement reste manuel.
CREATE OR REPLACE FUNCTION private.auto_approve_small_seller_withdrawal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF NEW.status = 'requested'
     AND NEW.amount_cents <= 5000000
     AND EXISTS (
       SELECT 1
       FROM public.shops s
       WHERE s.owner_id = NEW.user_id
         AND s.status = 'approved'
         AND s.is_active = true
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id = NEW.user_id
         AND coalesce(p.is_blocked, false) = true
     ) THEN
    NEW.status := 'approved';
    NEW.decided_at := coalesce(NEW.decided_at, now());
    NEW.note := concat_ws(
      ' · ',
      nullif(trim(coalesce(NEW.note,'')), ''),
      'Approbation automatique VAlex : vendeur actif, montant ≤ 50 000 HTG. Versement non exécuté automatiquement.'
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.auto_approve_small_seller_withdrawal()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS withdrawal_auto_approve_small_seller ON public.withdrawal_requests;
CREATE TRIGGER withdrawal_auto_approve_small_seller
BEFORE INSERT ON public.withdrawal_requests
FOR EACH ROW EXECUTE FUNCTION private.auto_approve_small_seller_withdrawal();

CREATE OR REPLACE FUNCTION private.notify_auto_approved_seller_withdrawal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, pg_temp
AS $function$
BEGIN
  IF NEW.status = 'approved'
     AND NEW.amount_cents <= 5000000
     AND NEW.decided_at IS NOT NULL
     AND NEW.decided_by IS NULL
     AND NEW.note ILIKE '%Approbation automatique VAlex%' THEN
    PERFORM public.notify_user(
      NEW.user_id,
      'withdrawal_approved',
      'Retrait approuvé',
      'Votre demande de retrait de ' || (NEW.amount_cents / 100)::text ||
        ' GDS est approuvée. Le versement sera effectué séparément.',
      'withdrawal:' || NEW.id::text || ':status:approved',
      jsonb_build_object('withdrawal_id', NEW.id, 'status', 'approved')
    );
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION private.notify_auto_approved_seller_withdrawal()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS withdrawal_auto_approved_notify ON public.withdrawal_requests;
CREATE TRIGGER withdrawal_auto_approved_notify
AFTER INSERT ON public.withdrawal_requests
FOR EACH ROW EXECUTE FUNCTION private.notify_auto_approved_seller_withdrawal();

NOTIFY pgrst, 'reload schema';
