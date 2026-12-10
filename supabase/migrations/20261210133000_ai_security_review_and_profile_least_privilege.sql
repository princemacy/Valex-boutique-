-- VAlex AI security reviews and least-privilege profile updates.
-- Staged in PR #119; do not apply to production until integration and tests pass.

-- Users may edit only their ordinary profile fields. Security, role, verification,
-- subscription, and audit fields remain writable only by trusted server/admin paths.
REVOKE UPDATE ON TABLE public.profiles FROM authenticated;
GRANT UPDATE (
  first_name, last_name, age, phone, department, city, avatar_url,
  geo_lat, geo_lng
) ON TABLE public.profiles TO authenticated;

-- Never trust a caller-set custom GUC as an authorization bypass. Only the
-- signed service-role JWT or an admin session with MFA may change protected fields.
CREATE OR REPLACE FUNCTION public.guard_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role
      OR NEW.is_blocked IS DISTINCT FROM OLD.is_blocked
      OR NEW.is_verified IS DISTINCT FROM OLD.is_verified)
     AND public.is_admin() IS NOT TRUE
     AND coalesce(current_setting('request.jwt.claim.role', true),'') <> 'service_role' THEN
    NEW.role := OLD.role;
    NEW.is_blocked := OLD.is_blocked;
    NEW.is_verified := OLD.is_verified;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TABLE IF NOT EXISTS public.ai_security_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id uuid REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  score numeric NOT NULL CHECK (score >= 0 AND score <= 10),
  confidence text NOT NULL CHECK (confidence IN ('low','medium','high')),
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence) = 'array'),
  rationale text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN (
    'allowed','monitor','restricted_review',
    'suspended_pending_review','admin_exempt_pending_review',
    'reinstated','banned'
  )),
  account_blocked boolean NOT NULL DEFAULT false,
  previously_blocked boolean NOT NULL DEFAULT false,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ai_security_assessments_user_created_idx
  ON public.ai_security_assessments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_security_assessments_pending_idx
  ON public.ai_security_assessments(created_at DESC)
  WHERE status IN ('suspended_pending_review','admin_exempt_pending_review');

ALTER TABLE public.ai_security_assessments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_security_assessments FROM anon, authenticated;
GRANT SELECT ON public.ai_security_assessments TO authenticated;
GRANT ALL ON public.ai_security_assessments TO service_role;
DROP POLICY IF EXISTS ai_security_assessments_admin_read ON public.ai_security_assessments;
CREATE POLICY ai_security_assessments_admin_read
  ON public.ai_security_assessments
  FOR SELECT TO authenticated
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.svc_ai_security_assess(
  p_user uuid,
  p_conversation uuid,
  p_request_id text,
  p_score numeric,
  p_confidence text,
  p_evidence jsonb,
  p_rationale text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
DECLARE
  v_role text;
  v_id uuid;
  v_status text;
  v_block boolean := false;
  v_was_blocked boolean := false;
  v_evidence jsonb := coalesce(p_evidence, '[]'::jsonb);
  v_rationale text := left(trim(coalesce(p_rationale,'')),1200);
BEGIN
  IF p_user IS NULL OR p_request_id IS NULL OR length(trim(p_request_id)) < 8
     OR length(p_request_id) > 120 THEN
    RAISE EXCEPTION 'Invalid security assessment identity' USING errcode='22023';
  END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > 10
     OR p_confidence IS NULL OR p_confidence NOT IN ('low','medium','high')
     OR jsonb_typeof(v_evidence) <> 'array'
     OR jsonb_array_length(v_evidence) > 8 THEN
    RAISE EXCEPTION 'Invalid security assessment payload' USING errcode='22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_evidence) AS item(value)
    WHERE jsonb_typeof(item.value) <> 'string'
       OR length(coalesce(item.value #>> '{}','')) = 0
       OR length(item.value #>> '{}') > 300
  ) THEN
    RAISE EXCEPTION 'Invalid security evidence' USING errcode='22023';
  END IF;
  IF p_score <= 2 AND (jsonb_array_length(v_evidence) = 0 OR length(v_rationale) < 10) THEN
    RAISE EXCEPTION 'Critical score requires concrete evidence and rationale' USING errcode='22023';
  END IF;
  IF p_conversation IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.ai_conversations
    WHERE id=p_conversation AND user_id=p_user
  ) THEN
    RAISE EXCEPTION 'Conversation ownership mismatch' USING errcode='42501';
  END IF;

  SELECT role::text,is_blocked INTO v_role,v_was_blocked FROM public.profiles WHERE id=p_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown user' USING errcode='P0002'; END IF;

  v_block := p_score <= 2 AND v_role NOT IN ('admin','owner');
  v_status := CASE
    WHEN p_score <= 2 AND v_block THEN 'suspended_pending_review'
    WHEN p_score <= 2 THEN 'admin_exempt_pending_review'
    WHEN p_score <= 3 THEN 'restricted_review'
    WHEN p_score <= 6 THEN 'monitor'
    ELSE 'allowed'
  END;

  INSERT INTO public.ai_security_assessments(
    request_id,user_id,conversation_id,score,confidence,evidence,rationale,status,account_blocked,previously_blocked
  ) VALUES (
    trim(p_request_id),p_user,p_conversation,p_score,p_confidence,v_evidence,v_rationale,v_status,v_block,v_was_blocked
  )
  ON CONFLICT (request_id) DO NOTHING
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    SELECT id,status,account_blocked INTO v_id,v_status,v_block
    FROM public.ai_security_assessments WHERE request_id=trim(p_request_id);
    RETURN jsonb_build_object('ok',true,'replayed',true,'assessment_id',v_id,'status',v_status,'account_blocked',v_block);
  END IF;

  IF v_block THEN
    -- The existing profile trigger protects is_blocked from non-admin writes.
    -- This service-only RPC is the authorized security workflow.
    UPDATE public.profiles SET is_blocked=true WHERE id=p_user;
  END IF;

  INSERT INTO public.ai_guard_events(
    user_id,conversation_id,assistant_mode,task,event_code,severity,request_id,detail,metadata
  ) VALUES (
    p_user,p_conversation,'system','security_review',
    CASE WHEN v_block THEN 'security_threshold_suspension' ELSE 'security_assessment_recorded' END,
    CASE WHEN p_score <= 2 THEN 'critical' WHEN p_score <= 3 THEN 'high' WHEN p_score <= 6 THEN 'medium' ELSE 'info' END,
    trim(p_request_id),
    CASE WHEN v_block THEN 'Compte temporairement suspendu en attente de vérification humaine.' ELSE 'Évaluation de sécurité enregistrée.' END,
    jsonb_build_object('assessment_id',v_id,'score',p_score,'confidence',p_confidence,'status',v_status)
  );

  RETURN jsonb_build_object('ok',true,'replayed',false,'assessment_id',v_id,'status',v_status,'account_blocked',v_block);
END;
$function$;

REVOKE ALL ON FUNCTION public.svc_ai_security_assess(uuid,uuid,text,numeric,text,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.svc_ai_security_assess(uuid,uuid,text,numeric,text,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_review_ai_security_assessment(
  p_assessment uuid,
  p_decision text,
  p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
DECLARE
  v_case public.ai_security_assessments%rowtype;
  v_role text;
  v_note text := left(trim(coalesce(p_note,'')),500);
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'QG administrator with MFA required' USING errcode='42501';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('reinstate','ban') THEN
    RAISE EXCEPTION 'Decision must be reinstate or ban' USING errcode='22023';
  END IF;
  IF length(v_note) < 5 THEN
    RAISE EXCEPTION 'A written review note of at least 5 characters is required' USING errcode='22023';
  END IF;

  SELECT * INTO v_case
  FROM public.ai_security_assessments
  WHERE id=p_assessment
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Security assessment not found' USING errcode='P0002'; END IF;
  IF v_case.status NOT IN ('suspended_pending_review','admin_exempt_pending_review') THEN
    RAISE EXCEPTION 'Security assessment already reviewed' USING errcode='55000';
  END IF;

  SELECT role::text INTO v_role FROM public.profiles WHERE id=v_case.user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Target profile not found' USING errcode='P0002'; END IF;
  IF p_decision='ban' AND v_role IN ('admin','owner') THEN
    RAISE EXCEPTION 'Admin/owner accounts require a separate owner-level process' USING errcode='42501';
  END IF;

  IF p_decision='reinstate' THEN
    -- Do not remove a suspension that existed before this AI security case.
    UPDATE public.profiles SET is_blocked=v_case.previously_blocked WHERE id=v_case.user_id;
  ELSE
    UPDATE public.profiles SET is_blocked=true WHERE id=v_case.user_id;
  END IF;

  UPDATE public.ai_security_assessments
  SET status=CASE WHEN p_decision='reinstate' THEN 'reinstated' ELSE 'banned' END,
      account_blocked=CASE WHEN p_decision='ban' THEN true ELSE v_case.previously_blocked END,
      reviewed_by=auth.uid(),
      reviewed_at=now(),
      admin_note=nullif(v_note,'')
  WHERE id=p_assessment;

  INSERT INTO public.admin_logs(admin_id,action,target_type,target_id,details)
  VALUES(
    auth.uid(),
    CASE WHEN p_decision='reinstate' THEN 'ai_security_user_reinstated' ELSE 'ai_security_user_banned' END,
    'user',v_case.user_id,
    jsonb_build_object('assessment_id',p_assessment,'score',v_case.score,'note',nullif(v_note,''))
  );

  RETURN jsonb_build_object(
    'ok',true,'assessment_id',p_assessment,'user_id',v_case.user_id,
    'decision',p_decision,
    'account_blocked',CASE WHEN p_decision='ban' THEN true ELSE v_case.previously_blocked END
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_review_ai_security_assessment(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_review_ai_security_assessment(uuid,text,text) TO authenticated;


CREATE OR REPLACE FUNCTION public.admin_ai_security_review_queue(p_limit integer DEFAULT 50)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $function$
DECLARE
  v_cases jsonb;
  v_limit integer := least(greatest(coalesce(p_limit,50),1),100);
BEGIN
  IF public.is_admin() IS NOT TRUE THEN
    RAISE EXCEPTION 'QG administrator with MFA required' USING errcode='42501';
  END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb)
  INTO v_cases
  FROM (
    SELECT a.id,a.user_id,a.conversation_id,a.score,a.confidence,a.evidence,
           a.rationale,a.status,a.account_blocked,a.previously_blocked,a.created_at,
           p.username,p.first_name,p.last_name,p.role::text AS role
    FROM public.ai_security_assessments a
    JOIN public.profiles p ON p.id=a.user_id
    WHERE a.status IN ('suspended_pending_review','admin_exempt_pending_review')
    ORDER BY a.created_at DESC
    LIMIT v_limit
  ) x;
  RETURN jsonb_build_object('cases',v_cases,'generated_at',now());
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_ai_security_review_queue(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_ai_security_review_queue(integer) TO authenticated;

COMMENT ON TABLE public.ai_security_assessments IS
  'VAlex AI conversation risk scores and human review decisions. Admin-only read; no raw prompts or secrets.';

-- Dynamic pricing bands: the existing minimum stays unchanged. Medium/high
-- tiers are charged only when the planner selects more specialists; the
-- reservation RPC validates every amount against these server-owned bounds.
UPDATE public.credit_costs
SET cost_max = GREATEST(cost_min, CASE code
  WHEN 'buyer_question' THEN 3
  WHEN 'buyer_support' THEN 3
  WHEN 'buyer_visual_search' THEN 5
  WHEN 'buyer_macy' THEN 6
  WHEN 'buyer_ulyss' THEN 14
  WHEN 'seller_question' THEN 3
  WHEN 'seller_moderate' THEN 3
  WHEN 'seller_fraud_scan' THEN 4
  WHEN 'seller_shop_layout' THEN 7
  WHEN 'seller_macy' THEN 6
  WHEN 'seller_ulyss' THEN 14
  ELSE cost_max
END)
WHERE code IN (
  'buyer_question','buyer_support','buyer_visual_search','buyer_macy','buyer_ulyss',
  'seller_question','seller_moderate','seller_fraud_scan','seller_shop_layout','seller_macy','seller_ulyss'
)
AND active = true;
