import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261210141928_harden_order_tracking_paycode.sql", import.meta.url), "utf8");
const start = site.indexOf("Code de commande à 8 chiffres");
const end = site.indexOf("Titres des vendeurs", start);
const payCodeUi = site.slice(start, end);

test("order payment lookup UI consistently accepts the generated 8-digit code", () => {
  assert.ok(start >= 0 && end > start, "pay-code UI section must exist");
  assert.match(payCodeUi, /slice\(0,8\)/);
  assert.match(payCodeUi, /length!==8/);
  assert.match(payCodeUi, /maxlength="8"/);
  assert.match(payCodeUi, /1234 5678/);
  assert.match(payCodeUi, /8 chiffres/);
  assert.match(payCodeUi, /\\d\{4\}/);
  assert.doesNotMatch(payCodeUi, /6 chiffres|slice\(0,6\)|length!==6|maxlength="6"|123 456/);
});

test("order lookup rejects read-only GET calls before touching the rate limiter", () => {
  const guard = migration.indexOf("IF current_setting('transaction_read_only', true) = 'on' THEN");
  const limiter = migration.indexOf("PERFORM private.take_paycode_limit()");
  assert.ok(guard >= 0 && limiter > guard);
  assert.match(migration, /USING ERRCODE = '25006'/);
});

test("anonymous lookup rate limits only by trusted Cloudflare client IP", () => {
  assert.match(migration, /v_headers->>'cf-connecting-ip'/);
  assert.doesNotMatch(migration, /v_headers->>\s*'x-forwarded-for'/i);
  assert.match(migration, /v_hits > 3/);
  assert.match(migration, /interval '10 minutes'/);
  assert.match(migration, /Fail closed for anonymous traffic/);
});

test("private rate-limit helper cannot be called directly by API roles", () => {
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.take_paycode_limit\(\) FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.order_by_paycode\(text\) TO anon, authenticated, service_role/);
  assert.match(migration, /p_code !~ '\^\[0-9\]\{8\}\$'/);
});
