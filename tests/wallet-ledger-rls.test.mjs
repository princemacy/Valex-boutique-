import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/migrations/20261222070000_ledger_check_balanced_rls_definer.sql", import.meta.url),
  "utf8"
);
const fixture = readFileSync(new URL("./sql/ledger-rls-check-setup.sql", import.meta.url), "utf8");
const before = readFileSync(new URL("./sql/ledger-rls-check-before-fix.sql", import.meta.url), "utf8");
const after = readFileSync(new URL("./sql/ledger-rls-check-after-fix.sql", import.meta.url), "utf8");

test("le contrôle différé du grand livre voit les deux contreparties sans élargir la lecture client", () => {
  assert.match(migration, /SECURITY DEFINER/i);
  assert.match(migration, /SET search_path TO 'pg_catalog', 'public', 'pg_temp'/i);
  assert.match(migration, /SET row_security TO 'off'/i);
  assert.match(migration, /FROM public\.ledger_lines/);
  assert.match(migration, /v_count < 2/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.ledger_check_balanced\(\) FROM PUBLIC, anon, authenticated/);
  assert.match(fixture, /ENABLE ROW LEVEL SECURITY/);
  assert.match(fixture, /CREATE CONSTRAINT TRIGGER ledger_transactions_balanced/);
  assert.match(fixture, /ALTER TABLE public\.ledger_lines ENABLE ROW LEVEL SECURITY/);
  assert.match(fixture, /FOR SELECT TO authenticated/);
  assert.match(before, /COMMIT/);
  assert.match(after, /v_visible<>1/);
  assert.match(after, /v_count<>2 OR v_sum<>0/);
  const workflow = readFileSync(new URL("../.github/workflows/ledger-rls-check-sql.yml", import.meta.url), "utf8");
  assert.ok(workflow.indexOf("Prepare disposable RLS ledger schema") < workflow.indexOf("Reproduce the false imbalance before the fix"));
});
