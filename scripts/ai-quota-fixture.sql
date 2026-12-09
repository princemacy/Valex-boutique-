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
