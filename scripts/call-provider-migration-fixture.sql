-- Minimal isolated PostgreSQL schema for the VAlex calls migrations.
-- This file is used only by GitHub Actions, never by production databases.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;
GRANT USAGE ON SCHEMA private TO service_role;

CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql
STABLE
AS $function$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$function$;

CREATE OR REPLACE FUNCTION auth.jwt()
RETURNS jsonb
LANGUAGE sql
STABLE
AS $function$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$function$;

-- The production function performs role, AAL2 and revocation checks. The
-- isolated fixture substitutes a deterministic administrator predicate.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $function$
  SELECT true
$function$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY
);

CREATE TABLE public.chat_threads (
  id uuid PRIMARY KEY,
  last_message_id bigint,
  last_text text,
  last_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.chat_messages (
  id bigserial PRIMARY KEY,
  thread_id uuid NOT NULL REFERENCES public.chat_threads(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('text','image','voice','video','file','product','location','system')),
  body text NOT NULL CHECK (char_length(body) <= 4000),
  is_auto boolean NOT NULL DEFAULT false,
  client_msg_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX chat_messages_client_msg_id_uidx
  ON public.chat_messages(thread_id, sender_id, client_msg_id)
  WHERE client_msg_id IS NOT NULL;

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.notify_user(
  p_user uuid,
  p_kind text,
  p_title text,
  p_body text DEFAULT NULL,
  p_dedupe_key text DEFAULT NULL,
  p_data jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.notifications(user_id,kind,title,body,dedupe_key,data)
  VALUES (p_user,p_kind,p_title,p_body,p_dedupe_key,coalesce(p_data,'{}'::jsonb))
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END
$function$;

GRANT SELECT, INSERT, UPDATE ON public.chat_threads, public.chat_messages, public.notifications TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.chat_messages_id_seq TO service_role;
