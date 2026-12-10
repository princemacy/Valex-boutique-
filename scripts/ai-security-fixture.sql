DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $ SELECT nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb LANGUAGE sql STABLE
AS $ SELECT jsonb_build_object('role', nullif(current_setting('request.jwt.claim.role', true),'')) $;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id),
  role text NOT NULL DEFAULT 'buyer',
  first_name text,
  last_name text,
  age integer,
  phone text,
  department text,
  city text,
  is_blocked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  is_verified boolean NOT NULL DEFAULT false,
  avatar_url text,
  pro_until timestamptz,
  ntfy_topic text,
  ntfy_on boolean NOT NULL DEFAULT false,
  geo_lat numeric,
  geo_lng numeric,
  username text,
  username_changed_at timestamptz
);

CREATE OR REPLACE FUNCTION public.current_aal()
RETURNS text LANGUAGE sql STABLE
AS $$ SELECT coalesce(nullif(current_setting('request.jwt.claim.aal', true),''),'aal1') $$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id=auth.uid() AND p.role IN ('admin','owner') AND NOT p.is_blocked
  ) AND public.current_aal()='aal2'
$$;

CREATE OR REPLACE FUNCTION public.current_staff_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public','auth','pg_temp'
AS $$ SELECT role FROM public.profiles WHERE id=auth.uid() $$;

CREATE OR REPLACE FUNCTION public.guard_role_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_blocked IS DISTINCT FROM OLD.is_blocked OR NEW.is_verified IS DISTINCT FROM OLD.is_verified)
     AND NOT public.is_admin()
     AND coalesce(current_setting('request.jwt.claim.role', true),'') <> 'service_role' THEN
    NEW.role := OLD.role;
    NEW.is_blocked := OLD.is_blocked;
    NEW.is_verified := OLD.is_verified;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_role BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_role_change();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_self_read ON public.profiles FOR SELECT TO authenticated
USING (id=auth.uid() OR public.is_admin());
CREATE POLICY profiles_self_update ON public.profiles FOR UPDATE TO authenticated
USING (id=auth.uid() OR public.is_admin())
WITH CHECK (id=auth.uid() OR public.is_admin());
GRANT SELECT, UPDATE ON public.profiles TO authenticated;

CREATE TABLE public.ai_conversations (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id)
);

CREATE TABLE public.ai_guard_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid,
  conversation_id uuid,
  assistant_mode text NOT NULL CHECK (assistant_mode IN ('buyer','seller','auto','support','system')),
  task text NOT NULL,
  event_code text NOT NULL,
  severity text NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  request_id text,
  detail text NOT NULL DEFAULT '',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.ai_guard_events ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admin_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id uuid,
  action text,
  target_type text,
  target_id uuid,
  details jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.credit_costs (
  code text PRIMARY KEY,
  side text NOT NULL,
  kind text NOT NULL,
  cost_min integer NOT NULL,
  cost_max integer NOT NULL,
  active boolean NOT NULL DEFAULT true
);
INSERT INTO public.credit_costs(code,side,kind,cost_min,cost_max) VALUES
('buyer_question','buyer','chat',1,1),
('buyer_deep_search','buyer','chat',4,8),
('buyer_support','buyer','chat',1,1),
('buyer_translate','buyer','chat',1,1),
('buyer_visual_search','buyer','chat',3,3),
('buyer_macy','buyer','chat',4,4),
('buyer_ulyss','buyer','chat',12,12),
('seller_question','seller','chat',1,1),
('seller_moderate','seller','chat',1,1),
('seller_fraud_scan','seller','chat',2,2),
('seller_shop_layout','seller','chat',5,5),
('seller_macy','seller','chat',4,4),
('seller_ulyss','seller','chat',12,12),
('photo_light_enhance','seller','photo',2,2),
('photo_new_scene','seller','photo',5,5),
('photo_pro_background','seller','photo',3,3),
('photo_protected_retouch','seller','photo',7,7),
('photo_three_variants','seller','photo',12,12),
('photo_remove_bg','seller','photo',1,1);
