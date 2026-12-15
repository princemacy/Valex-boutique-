-- Minimal PostgreSQL fixture for the additive Chat v2 notification trigger.
DO $$
BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  first_name text,
  username text
);

CREATE TABLE public.chat_members (
  thread_id uuid NOT NULL,
  user_id uuid NOT NULL,
  left_at timestamptz,
  muted_until timestamptz,
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE public.chat_messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id uuid NOT NULL,
  sender_id uuid,
  kind text NOT NULL,
  body text,
  is_auto boolean NOT NULL DEFAULT false,
  deleted_at timestamptz
);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  kind text NOT NULL,
  title text NOT NULL,
  body text,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text NOT NULL UNIQUE,
  level text NOT NULL DEFAULT 'normal',
  created_at timestamptz NOT NULL DEFAULT now()
);
