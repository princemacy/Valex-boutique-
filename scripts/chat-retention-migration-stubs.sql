\set ON_ERROR_STOP on

-- Minimal stand-ins for Supabase Vault, pg_cron and pg_net in disposable CI only.
CREATE SCHEMA IF NOT EXISTS vault;
CREATE TABLE IF NOT EXISTS vault.secrets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text UNIQUE,
  secret text NOT NULL,
  description text NOT NULL DEFAULT ''
);
CREATE OR REPLACE VIEW vault.decrypted_secrets AS
SELECT name, secret AS decrypted_secret FROM vault.secrets;

CREATE OR REPLACE FUNCTION vault.create_secret(
  new_secret text,
  new_name text DEFAULT NULL,
  new_description text DEFAULT '',
  new_key_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
AS $function$
DECLARE v_id uuid;
BEGIN
  INSERT INTO vault.secrets(name, secret, description)
  VALUES (new_name, new_secret, coalesce(new_description, ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$function$;

CREATE SCHEMA IF NOT EXISTS cron;
CREATE TABLE IF NOT EXISTS cron.job (
  jobid bigserial PRIMARY KEY,
  jobname text UNIQUE,
  schedule text NOT NULL,
  command text NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE OR REPLACE FUNCTION cron.unschedule(p_job_name text)
RETURNS boolean
LANGUAGE plpgsql
AS $function$
DECLARE v_count integer;
BEGIN
  DELETE FROM cron.job j WHERE j.jobname = p_job_name;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count > 0;
END
$function$;

CREATE OR REPLACE FUNCTION cron.schedule(p_job_name text, p_schedule text, p_command text)
RETURNS bigint
LANGUAGE plpgsql
AS $function$
DECLARE v_id bigint;
BEGIN
  INSERT INTO cron.job(jobname, schedule, command)
  VALUES (p_job_name, p_schedule, p_command)
  ON CONFLICT (jobname) DO UPDATE
    SET schedule = excluded.schedule, command = excluded.command, active = true
  RETURNING jobid INTO v_id;
  RETURN v_id;
END
$function$;

CREATE SCHEMA IF NOT EXISTS net;
CREATE OR REPLACE FUNCTION net.http_post(
  url text,
  headers jsonb DEFAULT '{}'::jsonb,
  body jsonb DEFAULT '{}'::jsonb,
  timeout_milliseconds integer DEFAULT 5000
)
RETURNS bigint
LANGUAGE sql
AS $function$
  SELECT 1::bigint;
$function$;
