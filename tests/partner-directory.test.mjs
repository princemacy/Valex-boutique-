import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const dashboard = read("site/partner-dashboard.js");
const migration = read("supabase/migrations/20261213122419_seller_partner_directory_and_requests.sql");
const negotiation = read("supabase/migrations/20261215003533_partner_commission_negotiation.sql");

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
test("la migration encadre les propositions entre 0 et 10 pour cent", () => {
  assert.match(negotiation, /commission_rate_bps between 0 and 1000/);
  assert.match(negotiation, /p_commission_rate_bps integer/);
  assert.match(negotiation, /p_counter_rate_bps integer/);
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
