-- VAlex: rapprochement manuel sécurisé des remboursements Kobara asynchrones.
-- Un retrait en statut processing n'est jamais renvoyé automatiquement.
-- Seul un administrateur avec MFA peut enregistrer une confirmation vérifiée
-- dans le dashboard Kobara, puis déclencher l'écriture comptable idempotente.

CREATE OR REPLACE FUNCTION public.admin_kobara_refunds_list()
RETURNS TABLE (
  payout_id uuid,
  order_id uuid,
  order_number text,
  status text,
  amount_cents bigint,
  gross_cents bigint,
  method text,
  destination_masked text,
  provider_reference text,
  provider_status text,
  provider_gross_cents bigint,
  provider_fee_cents bigint,
  provider_net_cents bigint,
  error_code text,
  error_message text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_role(ARRAY['owner','admin'], true);

  RETURN QUERY
  SELECT
    p.id,
    p.order_id,
    o.number::text,
    p.status,
    p.amount_cents,
    p.gross_cents,
    p.method,
    CASE WHEN p.destination_phone IS NULL THEN NULL
      ELSE '••••' || right(p.destination_phone, 4) END,
    p.provider_reference,
    p.provider_status,
    p.provider_gross_cents,
    p.provider_fee_cents,
    p.provider_net_cents,
    p.error_code,
    p.error_message,
    p.created_at,
    p.updated_at
  FROM private.kobara_order_refunds p
  JOIN public.orders o ON o.id = p.order_id
  WHERE p.status IN ('processing','manual_review')
  ORDER BY p.updated_at ASC
  LIMIT 100;
END
$function$;

REVOKE ALL ON FUNCTION public.admin_kobara_refunds_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_kobara_refunds_list() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_kobara_refund_reconcile(
  p_payout_id uuid,
  p_provider_ref text,
  p_gross_cents bigint,
  p_fee_cents bigint,
  p_net_cents bigint,
  p_note text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_actor uuid;
  p private.kobara_order_refunds%rowtype;
  o public.orders%rowtype;
  h public.wallet_holds%rowtype;
  v_valex bigint;
  v_expense bigint;
  v_lines jsonb;
  v_tx uuid;
  v_ref text := NULLIF(trim(p_provider_ref), '');
  v_note text := NULLIF(trim(p_note), '');
  v_wallet_account uuid;
  v_valex_account uuid;
  v_valex_clearing uuid;
  v_refund_clearing uuid;
BEGIN
  v_actor := public.require_role(ARRAY['owner','admin'], true);

  IF p_payout_id IS NULL OR v_ref IS NULL OR length(v_ref) > 200 THEN
    RAISE EXCEPTION 'Référence Kobara ou identifiant de remboursement invalide.';
  END IF;
  IF v_note IS NULL OR length(v_note) < 10 OR length(v_note) > 500 THEN
    RAISE EXCEPTION 'Une justification de rapprochement de 10 à 500 caractères est obligatoire.';
  END IF;
  IF p_gross_cents IS NULL OR p_fee_cents IS NULL OR p_net_cents IS NULL
     OR p_gross_cents <= 0 OR p_fee_cents < 0 OR p_net_cents <= 0
     OR p_gross_cents <> p_fee_cents + p_net_cents THEN
    RAISE EXCEPTION 'Les montants bruts, frais et nets Kobara sont incohérents.';
  END IF;

  SELECT * INTO p
  FROM private.kobara_order_refunds
  WHERE id = p_payout_id
  FOR UPDATE;

  IF p.id IS NULL THEN
    RAISE EXCEPTION 'Remboursement Kobara introuvable.';
  END IF;
  IF p.status = 'completed' THEN
    RETURN 'completed';
  END IF;
  IF p.status NOT IN ('processing','manual_review') THEN
    RAISE EXCEPTION 'Seuls les remboursements en traitement ou en vérification manuelle peuvent être rapprochés.';
  END IF;
  IF p_gross_cents <> p.gross_cents OR p_net_cents < p.amount_cents THEN
    RAISE EXCEPTION 'Le montant brut ou le montant net ne correspond pas au remboursement intégral attendu.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM private.kobara_order_refunds x
    WHERE x.id <> p.id AND x.provider_reference = v_ref
  ) THEN
    RAISE EXCEPTION 'Cette référence Kobara est déjà associée à un autre remboursement.';
  END IF;

  SELECT * INTO o FROM public.orders WHERE id = p.order_id FOR UPDATE;
  SELECT * INTO h FROM public.wallet_holds WHERE order_id = p.order_id FOR UPDATE;

  IF o.id IS NULL OR h.id IS NULL OR h.status <> 'held' THEN
    RAISE EXCEPTION 'La commande ou la retenue vendeur n’est pas dans un état permettant le remboursement.';
  END IF;
  IF p.payment_intent_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.payment_intents i
    WHERE i.id = p.payment_intent_id AND i.status IN ('paid','refunded')
  ) THEN
    RAISE EXCEPTION 'Le paiement initial doit être rapproché avant le remboursement.';
  END IF;

  SELECT COALESCE(sum(l.amount_cents), 0) INTO v_valex
  FROM public.ledger_lines l
  JOIN public.ledger_transactions t ON t.id = l.transaction_id
  WHERE t.order_id = p.order_id
    AND t.kind = 'sale'
    AND l.account_id = public.platform_account('valex_revenue');

  v_expense := p_gross_cents - h.amount_cents - v_valex;
  v_wallet_account := public.wallet_account_for(h.user_id);
  v_valex_account := public.platform_account('valex_revenue');
  v_valex_clearing := public.platform_account('valex_clearing');
  v_refund_clearing := public.platform_account('refund_clearing');

  IF v_expense < 0 OR v_wallet_account IS NULL OR v_valex_account IS NULL
     OR v_valex_clearing IS NULL OR v_refund_clearing IS NULL THEN
    RAISE EXCEPTION 'La ventilation comptable du remboursement nécessite une vérification.';
  END IF;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id', v_wallet_account, 'bucket', 'blocked', 'amount_cents', -h.amount_cents),
    jsonb_build_object('account_id', v_valex_account, 'bucket', 'available', 'amount_cents', -v_valex),
    jsonb_build_object('account_id', v_valex_clearing, 'bucket', 'available', 'amount_cents', p_gross_cents),
    jsonb_build_object('account_id', v_refund_clearing, 'bucket', 'available', 'amount_cents', -v_expense)
  );

  v_tx := public.ledger_post(
    'kobara-order-refund:' || p.id::text,
    'refund',
    p_gross_cents,
    v_lines,
    p.order_id,
    NULL,
    'Remboursement Kobara rapproché manuellement · commande ' || o.number,
    v_actor
  );

  UPDATE public.wallet_holds
  SET status = 'refunded', released_at = now()
  WHERE id = h.id;

  UPDATE public.payment_intents
  SET status = 'refunded', updated_at = now()
  WHERE id = p.payment_intent_id;

  UPDATE public.orders
  SET fulfillment_state = 'refunded',
      status = 'cancelled',
      payment_status = 'refunded',
      refund_due = false,
      cancel_reason = 'Remboursement intégral confirmé après vérification Kobara.',
      updated_at = now()
  WHERE id = o.id;

  UPDATE public.refunds
  SET status = 'completed',
      provider_ref = v_ref,
      completed_at = now()
  WHERE id = p.refund_id AND status <> 'completed';

  UPDATE private.kobara_order_refunds
  SET status = 'completed',
      provider_status = 'completed',
      provider_reference = v_ref,
      provider_gross_cents = p_gross_cents,
      provider_fee_cents = p_fee_cents,
      provider_net_cents = p_net_cents,
      response_http_status = 200,
      completed_at = now(),
      updated_at = now(),
      error_code = NULL,
      error_message = NULL
  WHERE id = p.id;

  INSERT INTO public.order_events(order_id, status, actor_id, note)
  VALUES (
    o.id,
    'refunded',
    v_actor,
    'Remboursement Kobara confirmé manuellement · référence ' || v_ref
  );

  PERFORM public.log_security_event(
    'kobara_refund_manually_reconciled',
    'critical',
    'kobara_refund',
    p.id::text,
    jsonb_build_object(
      'order_id', p.order_id,
      'provider_reference', v_ref,
      'gross_cents', p_gross_cents,
      'fee_cents', p_fee_cents,
      'net_cents', p_net_cents,
      'previous_provider_reference', p.provider_reference,
      'note', v_note
    )
  );

  RETURN 'completed';
END
$function$;

REVOKE ALL ON FUNCTION public.admin_kobara_refund_reconcile(uuid,text,bigint,bigint,bigint,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_kobara_refund_reconcile(uuid,text,bigint,bigint,bigint,text) TO authenticated;
