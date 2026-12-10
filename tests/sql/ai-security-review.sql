\set ON_ERROR_STOP on
INSERT INTO auth.users(id) VALUES
('00000000-0000-4000-8000-000000000001'),
('00000000-0000-4000-8000-000000000002'),
('00000000-0000-4000-8000-000000000003'),
('00000000-0000-4000-8000-000000000004'),
('00000000-0000-4000-8000-000000000005');

INSERT INTO public.profiles(id,role,is_blocked,first_name) VALUES
('00000000-0000-4000-8000-000000000001','buyer',false,'User'),
('00000000-0000-4000-8000-000000000002','buyer',true,'Previously blocked'),
('00000000-0000-4000-8000-000000000003','owner',false,'Admin'),
('00000000-0000-4000-8000-000000000004','buyer',false,'To ban'),
('00000000-0000-4000-8000-000000000005','buyer',false,'Threshold boundary');

INSERT INTO public.ai_conversations(id,user_id) VALUES
('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');

-- Ordinary self-profile edits remain possible; protected account fields are not.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SELECT set_config('request.jwt.claim.aal','aal1',false);
SELECT set_config('request.jwt.claim.role','authenticated',false);
SET ROLE authenticated;
UPDATE public.profiles SET first_name='Updated' WHERE id='00000000-0000-4000-8000-000000000001';
DO $test$
BEGIN
  BEGIN
    UPDATE public.profiles SET is_blocked=true WHERE id='00000000-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'is_blocked update unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Protected is_blocked column correctly denied';
  END;
END;
$test$;
DO $service_only$
BEGIN
  BEGIN
    PERFORM public.svc_ai_security_assess(
      '00000000-0000-4000-8000-000000000001',NULL,'unauthorized-test-call',
      9,'low','[]'::jsonb,''
    );
    RAISE EXCEPTION 'authenticated user unexpectedly called service-only RPC';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Security assessment RPC correctly restricted to service_role';
  END;
END;
$service_only$;
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);

-- A caller-set custom GUC must never bypass the protected profile trigger.
RESET ROLE;
GRANT UPDATE ON public.profiles TO authenticated;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',false);
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('valex.allow_role','on',true);
UPDATE public.profiles SET is_blocked=true WHERE id='00000000-0000-4000-8000-000000000004';
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
REVOKE UPDATE ON public.profiles FROM authenticated;
DO $assert_forged_guc$
BEGIN
  IF (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'Caller-set custom GUC bypassed the protected profile trigger';
  END IF;
END;
$assert_forged_guc$;

-- A service-role security score of 2/10 must pass the existing trigger safely.
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT public.svc_ai_security_assess(
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'security-test-user-0001',
  2,
  'high',
  '["Confirmed unauthorized access attempt"]'::jsonb,
  'The conversation contains a verified unauthorized access attempt.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_critical_block$
BEGIN
  IF NOT (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'A score of 2/10 did not suspend the account';
  END IF;
END;
$assert_critical_block$;

-- A 2.01/10 score must not suspend.
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT public.svc_ai_security_assess(
  '00000000-0000-4000-8000-000000000004',
  NULL,
  'security-test-user-0004',
  2.01,
  'medium',
  '["Ambiguous signal"]'::jsonb,
  'This signal requires additional context.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_above_threshold$
BEGIN
  IF (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'A score of 2.01/10 incorrectly suspended the account';
  END IF;
END;
$assert_above_threshold$;

-- 2.0001/10 must remain above the exact suspension threshold (no numeric rounding).
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT public.svc_ai_security_assess(
  '00000000-0000-4000-8000-000000000005',
  NULL,
  'security-test-user-0005',
  2.0001,
  'high',
  '["Borderline but not critical"]'::jsonb,
  'The evidence does not establish a critical-risk threshold.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_just_above_two$
BEGIN
  IF (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000005') THEN
    RAISE EXCEPTION 'A score just above 2/10 incorrectly suspended the account';
  END IF;
END;
$assert_just_above_two$;

-- The admin decision requires AAL2 and a documented reason.
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
SELECT set_config('request.jwt.claim.aal','aal1',false);
SET ROLE authenticated;
DO $mfa$
BEGIN
  BEGIN
    PERFORM public.admin_review_ai_security_assessment(
      (SELECT id FROM public.ai_security_assessments WHERE request_id='security-test-user-0001'),
      'reinstate',
      'This attempt must fail without MFA.'
    );
    RAISE EXCEPTION 'admin review unexpectedly succeeded without AAL2';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Admin review correctly requires AAL2';
  END;
END;
$mfa$;
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.aal','aal2',false);
SET ROLE authenticated;
SELECT public.admin_review_ai_security_assessment(
  (SELECT id FROM public.ai_security_assessments WHERE request_id='security-test-user-0001'),
  'reinstate',
  'Manual review found no policy violation.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_reinstatement$
BEGIN
  IF (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'Admin reinstatement did not restore the account';
  END IF;
END;
$assert_reinstatement$;

-- Reinstatement must preserve a block that existed before the AI case.
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT public.svc_ai_security_assess(
  '00000000-0000-4000-8000-000000000002',
  NULL,
  'security-test-user-0002',
  1,
  'high',
  '["Confirmed repeated fraud"]'::jsonb,
  'Evidence supports repeated fraudulent account activity.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
SELECT set_config('request.jwt.claim.aal','aal2',false);
SET ROLE authenticated;
SELECT public.admin_review_ai_security_assessment(
  (SELECT id FROM public.ai_security_assessments WHERE request_id='security-test-user-0002'),
  'reinstate',
  'Review complete; retain earlier suspension.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_prior_block$
BEGIN
  IF NOT (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000002') THEN
    RAISE EXCEPTION 'Reinstatement removed a suspension that predated the AI case';
  END IF;
END;
$assert_prior_block$;

-- Ban is a separate explicit administrator decision.
SET ROLE service_role;
SELECT set_config('request.jwt.claim.role','service_role',false);
SELECT public.svc_ai_security_assess(
  '00000000-0000-4000-8000-000000000004',
  NULL,
  'security-test-user-0004-critical',
  1,
  'high',
  '["Confirmed credential theft attempt"]'::jsonb,
  'Repeated credential theft attempts are confirmed in the conversation.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',false);
SELECT set_config('request.jwt.claim.aal','aal2',false);
SET ROLE authenticated;
SELECT public.admin_review_ai_security_assessment(
  (SELECT id FROM public.ai_security_assessments WHERE request_id='security-test-user-0004-critical'),
  'ban',
  'Confirmed account compromise and abuse; ban approved.'
);
RESET ROLE;
SELECT set_config('request.jwt.claim.role','authenticated',false);
DO $assert_explicit_ban$
BEGIN
  IF NOT (SELECT is_blocked FROM public.profiles WHERE id='00000000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'An explicit administrator ban did not block the account';
  END IF;
END;
$assert_explicit_ban$;

SELECT code,cost_min,cost_max FROM public.credit_costs ORDER BY code;

DO $pricing$
DECLARE
  v_min integer;
  v_max integer;
BEGIN
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='buyer_question';
  IF v_min <> 3 OR v_max <> 6 THEN RAISE EXCEPTION 'buyer_question multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='buyer_visual_search';
  IF v_min <> 5 OR v_max <> 7 THEN RAISE EXCEPTION 'buyer_visual_search multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='buyer_translate';
  IF v_min <> 3 OR v_max <> 6 THEN RAISE EXCEPTION 'buyer_translate multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='seller_moderate';
  IF v_min <> 3 OR v_max <> 6 THEN RAISE EXCEPTION 'seller_moderate multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='seller_fraud_scan';
  IF v_min <> 3 OR v_max <> 6 THEN RAISE EXCEPTION 'seller_fraud_scan multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='buyer_macy';
  IF v_min <> 4 OR v_max <> 6 THEN RAISE EXCEPTION 'buyer_macy multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='seller_macy';
  IF v_min <> 4 OR v_max <> 6 THEN RAISE EXCEPTION 'seller_macy multi-agent band mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='photo_remove_bg';
  IF v_min <> 2 OR v_max <> 2 THEN RAISE EXCEPTION 'photo_remove_bg security overhead mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='photo_three_variants';
  IF v_min <> 13 OR v_max <> 13 THEN RAISE EXCEPTION 'photo_three_variants security overhead mismatch: %–%',v_min,v_max; END IF;
  SELECT cost_min,cost_max INTO v_min,v_max FROM public.credit_costs WHERE code='buyer_deep_search';
  IF v_min <> 4 OR v_max <> 8 THEN RAISE EXCEPTION 'deep-search tariff was unexpectedly changed: %–%',v_min,v_max; END IF;
END;
$pricing$;
