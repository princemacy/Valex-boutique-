import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const dashboard = read("site/partner-dashboard.js");
const migration = read("supabase/migrations/20261213122419_seller_partner_directory_and_requests.sql");
const negotiation = read("supabase/migrations/20261215003533_partner_commission_negotiation.sql");
const commissionRange = read("supabase/migrations/20261216225500_partner_commission_range_2_25.sql");

test("l’espace partenaire retire les rubriques redondantes APK et devenir partenaire", () => {
  for (const section of ["directory", "requests", "received", "history", "contracts", "rights"]) {
    assert.ok(dashboard.includes('["' + section + '"'));
  }
  assert.doesNotMatch(dashboard, /\["apk",\s*"APK"\]/);
  assert.doesNotMatch(dashboard, /\["become",\s*"Devenir partenaire"\]/);
});
test("les parcours utilisent les RPC de négociation sécurisées", () => {
  for (const rpc of ["seller_partner_request_create","seller_partner_request_accept",
    "seller_partner_request_counter","seller_partner_request_respond",
    "seller_partner_request_negotiation_list","seller_partner_request_cancel"]) {
    assert.ok(dashboard.includes(rpc), "RPC absente : " + rpc);
  }
});
test("l’annuaire garde la visibilité volontaire et les boutiques approuvées", () => {
  assert.match(migration, /is_visible=true/);
  assert.match(migration, /s\.is_active=true/);
  assert.match(migration, /s\.status::text='approved'/);
  assert.match(migration, /s\.is_demo=false/);
});
test("les demandes, contre-offres, contrats et journaux acceptent uniquement 2 à 25 pour cent", () => {
  assert.match(commissionRange, /requested_commission_rate_bps between 200 and 2500/);
  assert.match(commissionRange, /counter_commission_rate_bps between 200 and 2500/);
  assert.match(commissionRange, /final_commission_rate_bps between 200 and 2500/);
  assert.match(commissionRange, /commission_rate_bps between 200 and 2500/);
  assert.match(commissionRange, /v_rate < 200 or v_rate > 2500/);
  assert.match(commissionRange, /Le taux enregistré doit être compris entre 2 et 25 %%[.]/);
  assert.match(commissionRange, /p_counter_rate_bps < 200 or p_counter_rate_bps > 2500/);
  assert.match(commissionRange, /VALEX-PARTNER-NEGOTIATION-2.1/);
  assert.match(dashboard, /rate\.min = "2"; rate\.max = "25"; rate\.step = "0.1";/);
  assert.match(dashboard, /percentage < 2 \|\| percentage > 25/);
  assert.match(dashboard, /2 à 25 %/);
});
test("les journaux sont immuables et les contrats commencent sans droits boutique", () => {
  assert.match(negotiation, /enable row level security/);
  assert.match(negotiation, /seller_partner_negotiation_events_immutable/);
  assert.match(negotiation, /'{}'::text\[\]/);
});
test("les RPC de négociation sont exposées à authenticated, pas à anon", () => {
  assert.match(negotiation, /revoke all on function public\.seller_partner_request_counter/);
  assert.match(negotiation, /grant execute on function public\.seller_partner_request_counter/);
});
