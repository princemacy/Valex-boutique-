-- Compatibility fix for modern Supabase sb_secret_ API keys.
-- Secret keys map to the service_role Postgres role but do not carry a JWT role claim.
-- The two RPCs are executable only by service_role; the decision RPC sets a local marker
-- used by guard_shop to authorize only its own status update without touching is_verified.
-- AI-assisted activation review for shops.
-- Identity verification (ID/selfie and shops.is_verified) remains a separate process.
CREATE TABLE IF NOT EXISTS private.shop_ai_review_jobs (
  shop_id uuid PRIMARY KEY REFERENCES public.shops(id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','processing','retry','approved','rejected','manual_review')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  deadline_at timestamptz NOT NULL,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  decision text,
  confidence numeric(5,4) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  provider text,
  model text,
  reason text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS shop_ai_review_jobs_due_idx
  ON private.shop_ai_review_jobs (state, next_attempt_at, created_at);
ALTER TABLE private.shop_ai_review_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.shop_ai_review_jobs FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE private.shop_ai_review_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.shop_ai_review_claim(p_limit integer DEFAULT 5, p_shop_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'auth', 'pg_temp'
AS $function$
DECLARE
  v_jobs jsonb;
  v_escalated record;
BEGIN
-- EXECUTE is granted only to the service_role Postgres role.
  FOR v_escalated IN
    UPDATE private.shop_ai_review_jobs q
       SET state='manual_review',
           decision='manual_review',
           reason=COALESCE(q.reason,'Contrôle automatique non terminé dans le délai prévu.'),
           last_error=COALESCE(q.last_error,'review_deadline_escalation'),
           updated_at=now(), decided_at=now()
      FROM public.shops s
     WHERE s.id=q.shop_id AND s.status='pending' AND s.is_demo=false
       AND q.state IN ('pending','retry','processing')
       AND q.deadline_at <= now()+interval '4 hours'
     RETURNING q.shop_id,s.name
  LOOP
    BEGIN
      PERFORM public.push_admins(
        'Boutique à examiner',
        'La boutique « '||COALESCE(v_escalated.name,'Boutique VAlex')||
        ' » nécessite un examen du QG : le contrôle automatique approche de son échéance.'
      );
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END LOOP;

  WITH candidates AS (
    SELECT q.shop_id
      FROM private.shop_ai_review_jobs q
      JOIN public.shops s ON s.id=q.shop_id
     WHERE s.status='pending' AND s.is_demo=false
       AND q.deadline_at > now()+interval '4 hours'
       AND (p_shop_id IS NULL OR q.shop_id=p_shop_id)
       AND (
         (q.state IN ('pending','retry') AND q.next_attempt_at<=now())
         OR (q.state='processing' AND q.claimed_at<now()-interval '10 minutes')
       )
     ORDER BY q.created_at ASC
     FOR UPDATE OF q SKIP LOCKED
     LIMIT LEAST(GREATEST(COALESCE(p_limit,5),1),10)
  ),
  claimed AS (
    UPDATE private.shop_ai_review_jobs q
       SET state='processing', attempts=q.attempts+1, claimed_at=now(), updated_at=now()
      FROM candidates c
     WHERE q.shop_id=c.shop_id
     RETURNING q.shop_id,q.attempts,q.deadline_at
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'shop_id',s.id,'owner_id',s.owner_id,'name',s.name,
    'activity',s.activity,'description',s.description,
    'department',s.department,'city',s.city,'phone',s.phone,
    'logo_url',s.logo_url,'banner_url',s.banner_url,
    'shop_created_at',s.created_at,'owner_age',p.age,
    'owner_blocked',COALESCE(p.is_blocked,true),
    'email_confirmed',(u.email_confirmed_at IS NOT NULL),
    'attempts',c.attempts,'deadline_at',c.deadline_at
  ) ORDER BY s.created_at ASC),'[]'::jsonb)
    INTO v_jobs
    FROM claimed c
    JOIN public.shops s ON s.id=c.shop_id
    LEFT JOIN public.profiles p ON p.id=s.owner_id
    LEFT JOIN auth.users u ON u.id=s.owner_id
   WHERE s.status='pending' AND s.is_demo=false;

  RETURN v_jobs;
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_ai_review_claim(integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_ai_review_claim(integer,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.shop_ai_review_decide(
  p_shop_id uuid, p_state text, p_confidence numeric, p_provider text,
  p_model text, p_reason text, p_retry_seconds integer DEFAULT 300
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
DECLARE
  v_job private.shop_ai_review_jobs%rowtype;
  v_shop public.shops%rowtype;
  v_state text := lower(trim(COALESCE(p_state,'')));
  v_reason text := left(regexp_replace(COALESCE(p_reason,''),'[[:cntrl:]]',' ','g'),500);
  v_confidence numeric := COALESCE(p_confidence,0);
BEGIN
-- EXECUTE is granted only to the service_role Postgres role.
  IF v_state NOT IN ('approved','rejected','manual_review','retry') THEN
    RAISE EXCEPTION 'Décision IA invalide.';
  END IF;
  IF v_confidence<0 OR v_confidence>1 THEN RAISE EXCEPTION 'Score de confiance invalide.'; END IF;

  SELECT * INTO v_job FROM private.shop_ai_review_jobs WHERE shop_id=p_shop_id FOR UPDATE;
  IF NOT FOUND OR v_job.state<>'processing' THEN
    RETURN jsonb_build_object('ok',false,'state','not_claimed');
  END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id=p_shop_id FOR UPDATE;
  IF NOT FOUND OR v_shop.status<>'pending' OR v_shop.is_demo THEN
    UPDATE private.shop_ai_review_jobs
       SET state='manual_review',reason='Le statut de la boutique a changé pendant le contrôle.',
           updated_at=now(),decided_at=now()
     WHERE shop_id=p_shop_id;
    RETURN jsonb_build_object('ok',false,'state','stale');
  END IF;

  IF v_state='retry' AND v_job.deadline_at<=now()+interval '4 hours' THEN
    v_state:='manual_review';
    v_reason:=COALESCE(NULLIF(v_reason,''),'Incident technique : transmission au QG avant l’échéance de 12 heures.');
  END IF;

  -- Set a transaction-local capability marker only inside this service_role-only RPC.
  -- guard_shop uses it because modern sb_secret_ API keys are not JWTs and do not
  -- populate request.jwt.claim.role, even though they map to the service_role DB role.
  IF v_state IN ('approved','rejected') THEN
    PERFORM set_config('valex.shop_ai_review', 'on', true);
  END IF;

  IF v_state='approved' THEN
    IF v_confidence<0.90 THEN RAISE EXCEPTION 'Confiance insuffisante pour une approbation automatique.'; END IF;
    UPDATE public.shops
       SET status='approved',is_active=true,approved_at=COALESCE(approved_at,now()),rejected_reason=NULL
     WHERE id=p_shop_id;
  ELSIF v_state='rejected' THEN
    IF v_confidence<0.97 THEN RAISE EXCEPTION 'Confiance insuffisante pour un refus automatique.'; END IF;
    UPDATE public.shops
       SET status='rejected',is_active=false,approved_at=NULL,
           rejected_reason=COALESCE(NULLIF(v_reason,''),'Le dossier ne respecte pas les règles de publication VAlex.')
     WHERE id=p_shop_id;
  ELSIF v_state='retry' THEN
    UPDATE private.shop_ai_review_jobs
       SET state='retry',decision='retry',confidence=v_confidence,
           provider=left(COALESCE(p_provider,'gemini'),60),model=left(COALESCE(p_model,''),100),
           reason=NULLIF(v_reason,''),last_error=NULLIF(v_reason,''),
           next_attempt_at=now()+make_interval(secs=>LEAST(GREATEST(COALESCE(p_retry_seconds,300),60),3600)),
           claimed_at=NULL,updated_at=now()
     WHERE shop_id=p_shop_id;
    RETURN jsonb_build_object('ok',true,'state','retry');
  END IF;

  UPDATE private.shop_ai_review_jobs
     SET state=v_state,decision=v_state,confidence=v_confidence,
         provider=left(COALESCE(p_provider,'gemini'),60),model=left(COALESCE(p_model,''),100),
         reason=NULLIF(v_reason,''),last_error=NULL,updated_at=now(),decided_at=now(),claimed_at=NULL
   WHERE shop_id=p_shop_id;

  IF v_state='approved' THEN
    BEGIN
      PERFORM public.push_to(v_shop.owner_id,'Votre boutique est approuvée',
        'VAlex a terminé le contrôle automatique. Votre boutique est maintenant visible.','white_check_mark');
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  ELSIF v_state='rejected' THEN
    BEGIN
      PERFORM public.push_to(v_shop.owner_id,'Décision concernant votre boutique',
        COALESCE(NULLIF(v_reason,''),'Votre boutique doit être corrigée avant publication.'),'warning');
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  ELSIF v_state='manual_review' THEN
    BEGIN
      PERFORM public.push_admins('Boutique à examiner',
        'La boutique « '||COALESCE(v_shop.name,'Boutique VAlex')||
        ' » nécessite un contrôle du QG : '||COALESCE(NULLIF(v_reason,''),'analyse IA incertaine'));
      PERFORM public.push_to(v_shop.owner_id,'Vérification complémentaire en cours',
        'Votre dossier nécessite un contrôle complémentaire. Votre boutique reste privée pendant cet examen.','hourglass');
    EXCEPTION WHEN OTHERS THEN NULL;
    END;
  END IF;

  RETURN jsonb_build_object('ok',true,'state',v_state,'shop_id',p_shop_id);
END;
$function$;
REVOKE ALL ON FUNCTION public.shop_ai_review_decide(uuid,text,numeric,text,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_ai_review_decide(uuid,text,numeric,text,text,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION private.enqueue_shop_ai_review()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
BEGIN
  IF NEW.status::text<>'pending' OR NEW.is_demo THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE'
     AND OLD.status::text='pending'
     AND NEW.name IS NOT DISTINCT FROM OLD.name
     AND NEW.activity IS NOT DISTINCT FROM OLD.activity
     AND NEW.description IS NOT DISTINCT FROM OLD.description
     AND NEW.department IS NOT DISTINCT FROM OLD.department
     AND NEW.city IS NOT DISTINCT FROM OLD.city
     AND NEW.phone IS NOT DISTINCT FROM OLD.phone
     AND NEW.logo_url IS NOT DISTINCT FROM OLD.logo_url
     AND NEW.banner_url IS NOT DISTINCT FROM OLD.banner_url THEN
    RETURN NEW;
  END IF;
  INSERT INTO private.shop_ai_review_jobs(shop_id,state,attempts,deadline_at,next_attempt_at)
  VALUES(NEW.id,'pending',0,NEW.created_at+interval '12 hours',now())
  ON CONFLICT(shop_id) DO UPDATE SET
    state='pending',attempts=0,deadline_at=EXCLUDED.deadline_at,next_attempt_at=now(),
    claimed_at=NULL,decision=NULL,confidence=NULL,provider=NULL,model=NULL,
    reason=NULL,last_error=NULL,updated_at=now(),decided_at=NULL;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS shops_enqueue_ai_review ON public.shops;
CREATE TRIGGER shops_enqueue_ai_review
AFTER INSERT OR UPDATE OF status,name,activity,description,department,city,phone,logo_url,banner_url
ON public.shops
FOR EACH ROW EXECUTE FUNCTION private.enqueue_shop_ai_review();

INSERT INTO private.shop_ai_review_jobs(shop_id,state,attempts,deadline_at,next_attempt_at)
SELECT s.id,'pending',0,s.created_at+interval '12 hours',now()
  FROM public.shops s
 WHERE s.status='pending' AND s.is_demo=false
ON CONFLICT(shop_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.guard_shop()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog','public','pg_temp'
AS $function$
DECLARE
  v_service_role boolean := COALESCE(current_setting('request.jwt.claim.role',true)='service_role',false)
    OR COALESCE(current_setting('valex.shop_ai_review',true)='on',false);
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT public.is_admin() THEN
      NEW.status:='pending'; NEW.is_founder:=false; NEW.is_demo:=false;
      NEW.is_active:=true; NEW.approved_at:=NULL; NEW.is_verified:=false;
    END IF;
  ELSE
    IF NOT public.is_admin() AND NOT v_service_role THEN
      NEW.status:=OLD.status; NEW.is_founder:=OLD.is_founder; NEW.is_demo:=OLD.is_demo;
      NEW.is_active:=OLD.is_active; NEW.approved_at:=OLD.approved_at;
      NEW.rejected_reason:=OLD.rejected_reason; NEW.owner_id:=OLD.owner_id;
      NEW.is_verified:=OLD.is_verified;
    ELSIF v_service_role THEN
      NEW.owner_id:=OLD.owner_id; NEW.is_founder:=OLD.is_founder;
      NEW.is_demo:=OLD.is_demo; NEW.is_verified:=OLD.is_verified;
    ELSIF NEW.status='approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
      NEW.approved_at:=now();
      IF (SELECT count(*) FROM public.shops WHERE is_founder)<20 AND NOT NEW.is_demo THEN
        NEW.is_founder:=true;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
