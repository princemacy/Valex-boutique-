-- VAlex : Elixir, phase 0 (fondations). Aucun effet sur la boutique.
-- 1) Role de service sans connexion, sans contournement de la RLS.
--    Le proprietaire l'activera plus tard, hors depot : ALTER ROLE valex_elixir LOGIN PASSWORD '...'.
-- 2) Schema elixir pour les objets propres au service.
-- 3) Interrupteurs par phase, tous a false.
-- Teste avant application dans une transaction annulee (2 passages, droits verifies).
-- Retour arriere : DROP SCHEMA elixir CASCADE; DROP ROLE valex_elixir;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'valex_elixir') THEN
    CREATE ROLE valex_elixir NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
END
$$;

ALTER ROLE valex_elixir CONNECTION LIMIT 20;
ALTER ROLE valex_elixir SET statement_timeout = '30s';
ALTER ROLE valex_elixir SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE valex_elixir SET search_path = elixir;

CREATE SCHEMA IF NOT EXISTS elixir;
REVOKE ALL ON SCHEMA elixir FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA elixir TO valex_elixir;

CREATE TABLE IF NOT EXISTS elixir.switches (
  name text PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]{2,40}$'),
  enabled boolean NOT NULL DEFAULT false,
  note text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION elixir.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $f$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$f$;
REVOKE ALL ON FUNCTION elixir.touch_updated_at() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS switches_touch ON elixir.switches;
CREATE TRIGGER switches_touch BEFORE UPDATE ON elixir.switches
  FOR EACH ROW EXECUTE FUNCTION elixir.touch_updated_at();

ALTER TABLE elixir.switches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE elixir.switches FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE elixir.switches TO valex_elixir;
DROP POLICY IF EXISTS switches_read_elixir ON elixir.switches;
CREATE POLICY switches_read_elixir ON elixir.switches FOR SELECT TO valex_elixir USING (true);

INSERT INTO elixir.switches (name, enabled, note) VALUES
  ('notifications',  false, 'Phase 1 : envoi des notifications push par Elixir'),
  ('presence',       false, 'Phase 2 : presence et temps reel du chat'),
  ('feed_events',    false, 'Phase 3 : ingestion des evenements du fil'),
  ('scheduled_jobs', false, 'Phase 4 : taches planifiees non financieres')
ON CONFLICT (name) DO NOTHING;

COMMENT ON ROLE valex_elixir IS 'Service Elixir VAlex : sans connexion tant que le proprietaire ne l''active pas, sans BYPASSRLS.';
COMMENT ON SCHEMA elixir IS 'Objets propres au service Elixir (interrupteurs, files). Plan Elixir, phase 0.';
