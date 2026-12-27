import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const analytics = readFileSync(new URL("../site/firebase-analytics.js", import.meta.url), "utf8");
const writeMigration = readFileSync(new URL("../supabase/migrations/20261227061500_activity_attribution_consent.sql", import.meta.url), "utf8");
const aggregateMigration = readFileSync(new URL("../supabase/migrations/20261227062200_qg_activity_traffic_aggregate.sql", import.meta.url), "utf8");
const hardeningMigration = readFileSync(new URL("../supabase/migrations/20261227070800_harden_visit_attribution_inputs.sql", import.meta.url), "utf8");

test("first-party visit attribution is gated by explicit analytics consent", () => {
  assert.match(analytics, /if \(readChoice\(\) !== 'accepted'\) return;/);
  assert.match(analytics, /record_activity_attributed/);
  assert.match(analytics, /window\.addEventListener\('hashchange', pageEvent\)/);
});

test("visitor identity is session-only and removed when consent is revoked", () => {
  assert.match(analytics, /const key = 'valex\.analytics\.session\.v1'/);
  assert.match(analytics, /sessionStorage\.getItem\(key\)/);
  assert.match(analytics, /sessionStorage\.setItem\(key, value\)/);
  assert.match(analytics, /sessionStorage\.removeItem\('valex\.analytics\.session\.v1'\)/);
  assert.doesNotMatch(analytics, /localStorage\.(?:getItem|setItem)\(['"]valex\.vid/);
});

test("only allow-listed source and UTM attribution fields are persisted", () => {
  for (const key of ["source", "referrer_host", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    assert.ok(writeMigration.includes("'" + key + "'"), "Missing allow-listed field: " + key);
  }
  assert.match(writeMigration, /jsonb_strip_nulls\(jsonb_build_object/);
  assert.match(writeMigration, /private\.take_limit\('activity',60\)/);
  assert.match(writeMigration, /grant execute .* to anon, authenticated/i);
  assert.match(writeMigration, /insert into public\.activity_log\(kind,user_id,visitor_id,ref,meta\)/i);
});

test("server-side attribution rejects arbitrary routes and persistent visitor identifiers", () => {
  assert.ok(hardeningMigration.includes("p_ref is null or p_ref !~ '^[a-z0-9_-]{1,60}$'"));
  assert.ok(hardeningMigration.includes("p_visitor is null or p_visitor !~ '^s_[A-Za-z0-9-]{1,62}$'"));
  assert.ok(hardeningMigration.includes("v_raw !~ '[@:/?#]'"));
  assert.ok(hardeningMigration.includes("v_raw !~ '^[+0-9 ().-]{8,}$'"));
  assert.ok(hardeningMigration.includes("v_raw !~ '[0-9]{8,}'"));
  assert.ok(hardeningMigration.includes("revoke all on function public.record_activity_attributed"));
  assert.ok(hardeningMigration.includes("grant execute on function public.record_activity_attributed(text,text,text,jsonb) to anon, authenticated"));
});

test("traffic aggregation is admin-only and returns grouped attribution, not raw visitor rows", () => {
  assert.match(aggregateMigration, /public\.is_admin\(\) is not true/);
  assert.match(aggregateMigration, /grant execute .* to authenticated/i);
  assert.match(aggregateMigration, /count\(distinct visitor_id\)/);
  for (const field of ["sources", "referrers", "campaigns", "mediums", "pages"]) {
    assert.ok(aggregateMigration.includes("'" + field + "'"), "Missing aggregate: " + field);
  }
  assert.match(aggregateMigration, /substr\(ref,3\)/);
  assert.match(aggregateMigration, /case\s+when ref like '#error%'/);
});
