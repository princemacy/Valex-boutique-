BEGIN;

-- The admin queue exposes payment references and may activate paid access:
-- staff must have a fresh MFA session for both reading and deciding requests.
DROP POLICY IF EXISTS pro_plan_requests_select_own ON public.pro_plan_requests;
DROP POLICY IF EXISTS pro_plan_requests_admin_read ON public.pro_plan_requests;
DROP POLICY IF EXISTS pro_plan_requests_owner_read ON public.pro_plan_requests;
CREATE POLICY pro_plan_requests_select_own
ON public.pro_plan_requests FOR SELECT TO authenticated
USING (
  user_id = auth.uid()
  OR (
    public.has_role(ARRAY['owner','admin'])
    AND public.current_aal() = 'aal2'
  )
);

DROP POLICY IF EXISTS "réglages: admin" ON public.app_settings;
CREATE POLICY "réglages: admin"
ON public.app_settings FOR ALL TO authenticated
USING (
  public.has_role(ARRAY['owner','admin'])
  AND public.current_aal() = 'aal2'
)
WITH CHECK (
  public.has_role(ARRAY['owner','admin'])
  AND public.current_aal() = 'aal2'
);

CREATE OR REPLACE FUNCTION public.pro_plan_request_prepare()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  p record;
  me uuid := auth.uid();
  v_ref text := upper(btrim(coalesce(NEW.pay_ref,'')));
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'Connectez-vous pour demander VAlex Pro.';
  END IF;
  IF NEW.user_id IS NOT NULL AND NEW.user_id <> me THEN
    RAISE EXCEPTION 'Compte invalide.';
  END IF;
  NEW.user_id := me;

  IF NEW.status <> 'pending' THEN
    RAISE EXCEPTION 'Statut de demande invalide.';
  END IF;
  IF lower(btrim(coalesce(NEW.pay_method,''))) <> 'moncash' THEN
    RAISE EXCEPTION 'Le paiement VAlex Pro est actuellement limité à MonCash.';
  END IF;
  IF v_ref !~ '^[A-Z0-9][A-Z0-9._/-]{3,39}$' THEN
    RAISE EXCEPTION 'Référence MonCash invalide.';
  END IF;
  NEW.pay_method := 'moncash';
  NEW.pay_ref := v_ref;

  PERFORM private.take_limit('pro_plan_request', 3, interval '24 hours');
  IF EXISTS (
    SELECT 1
    FROM public.pro_plan_requests r
    WHERE r.user_id = me
      AND r.status = 'pending'
      AND r.created_at > now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'Une demande VAlex Pro est déjà en attente de vérification.';
  END IF;

  SELECT * INTO p
  FROM public.pro_plans
  WHERE code = NEW.plan_code AND active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cette formule VAlex Pro n''est plus disponible.';
  END IF;

  IF p.side = 'seller' THEN
    IF NEW.shop_id IS NULL OR NOT public.owns_shop(NEW.shop_id) THEN
      RAISE EXCEPTION 'Choisissez votre boutique pour cette formule vendeur.';
    END IF;
  ELSE
    NEW.shop_id := NULL;
  END IF;

  NEW.amount_cents := round(p.price_gds * 100)::bigint;
  NEW.note := NULL;
  NEW.decided_at := NULL;
  NEW.decided_by := NULL;
  NEW.subscription_id := NULL;
  RETURN NEW;
END
$function$;

ALTER FUNCTION public.pro_plan_request_prepare()
  SET search_path = pg_catalog, public, auth, private, pg_temp;
REVOKE ALL ON FUNCTION public.pro_plan_request_prepare() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pro_plan_request_prepare() TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_decide_pro_plan_request(
  p_request uuid,
  p_approve boolean,
  p_note text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth', 'private', 'pg_temp'
AS $function$
DECLARE
  r record;
  v_result jsonb;
  v_sub uuid;
  v_actor uuid;
BEGIN
  v_actor := public.require_role(ARRAY['owner','admin'], true);

  SELECT * INTO r
  FROM public.pro_plan_requests
  WHERE id = p_request
  FOR UPDATE;

  IF NOT FOUND OR r.status <> 'pending' THEN
    RAISE EXCEPTION 'Demande introuvable ou déjà traitée.';
  END IF;

  IF p_approve THEN
    v_result := public.svc_pro_subscribe(
      r.user_id,
      r.plan_code,
      'VALEXPRO-' || replace(r.id::text, '-', '')
    );
    IF coalesce((v_result->>'ok')::boolean, false) IS NOT TRUE THEN
      RAISE EXCEPTION 'Activation refusée : %', coalesce(v_result->>'error','erreur inconnue');
    END IF;
    v_sub := (v_result->>'subscription_id')::uuid;
    UPDATE public.pro_plan_requests
    SET status = 'approved',
        note = left(coalesce(p_note,''),500),
        decided_at = now(),
        decided_by = v_actor,
        subscription_id = v_sub
    WHERE id = p_request;
    RETURN jsonb_build_object('ok',true,'subscription_id',v_sub,'expires_at',v_result->>'expires_at');
  ELSE
    UPDATE public.pro_plan_requests
    SET status = 'rejected',
        note = left(coalesce(p_note,''),500),
        decided_at = now(),
        decided_by = v_actor
    WHERE id = p_request;
    RETURN jsonb_build_object('ok',true,'status','rejected');
  END IF;
END
$function$;

REVOKE ALL ON FUNCTION public.admin_decide_pro_plan_request(uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_decide_pro_plan_request(uuid,boolean,text) TO authenticated;

COMMIT;
