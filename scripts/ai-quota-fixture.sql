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
DO $$
BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE public.ai_usage (
  user_id uuid NOT NULL,
  day date NOT NULL DEFAULT CURRENT_DATE,
  task text NOT NULL,
  n integer NOT NULL DEFAULT 0,
  CONSTRAINT ai_usage_pkey PRIMARY KEY (user_id, day, task)
);

CREATE TABLE public.pro_plans (
  code text PRIMARY KEY,
  side text NOT NULL,
  days integer NOT NULL,
  quota_visual integer NOT NULL DEFAULT 0,
  quota_voice_min integer NOT NULL DEFAULT 0
);

CREATE TABLE public.pro_subscriptions (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  plan_code text NOT NULL,
  side text NOT NULL,
  status text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE TABLE public.pro_members (
  subscription_id uuid NOT NULL,
  user_id uuid NOT NULL,
  status text NOT NULL,
  PRIMARY KEY (subscription_id, user_id)
);

CREATE TABLE public.pro_quotas (
  subscription_id uuid NOT NULL,
  metric text NOT NULL,
  allowance integer NOT NULL,
  used integer NOT NULL DEFAULT 0,
  PRIMARY KEY (subscription_id, metric)
);
