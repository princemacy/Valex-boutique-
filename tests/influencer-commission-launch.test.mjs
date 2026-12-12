import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migration = read("sql/2026-12-12-influencer-partner-commission-launch-5pct.sql");
const guard = read("sql/2026-12-12-influencer-attribution-single-window-guard.sql");

test("le taux officiel du programme est de 5 %, exprimé en points de base", () => {
  assert.match(migration, /seller_commission_rate_bps\s*=\s*500/);
  assert.match(migration, /CHECK\s*\(seller_commission_rate_bps\s*=\s*500\)/);
  assert.match(migration, /commission_rate_bps\s+SET DEFAULT 500/);
  assert.match(migration, /rate_bps\s+SET DEFAULT 500/);
  assert.match(migration, /v_rate<>500/);
});

test("la fenêtre de commission commence au lancement public et dure 12 mois", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS launched_at timestamptz/);
  assert.match(migration, /NEW\.status::text = 'approved'/);
  assert.match(migration, /NEW\.launched_at/);
  assert.match(migration, /interval '12 months'/);
  assert.match(migration, /commission_launch_at/);
  assert.match(migration, /NEW\.created_at >= GREATEST\(a\.starts_at,v_launch\)/);
});

test("la commission reste conditionnée à une commande payée et livrée", () => {
  assert.match(migration, /NEW\.status::text <> 'delivered' OR NEW\.payment_status NOT IN \('received','paid'\)/);
  assert.match(migration, /ON CONFLICT\(order_id\) DO NOTHING/);
  assert.match(migration, /v_partner=v_seller/);
});

test("aucune migration ne modifie les flux de paiement ni les anciennes commissions", () => {
  assert.doesNotMatch(migration, /UPDATE\s+public\.influencer_commissions/i);
  assert.doesNotMatch(migration, /UPDATE\s+public\.seller_partner_agreements\s+SET\s+commission_rate_bps/i);
  assert.doesNotMatch(migration, /kobara|moncash|natcash|payment_status\s*=/i);
});

test("une boutique ne peut recevoir deux attributions simultanées pendant sa fenêtre de commission", () => {
  assert.match(guard, /v_shop\.launched_at IS NULL OR v_shop\.launched_at \+ interval '12 months' > v_start/);
  assert.match(guard, /commission_rate_bps/);
  assert.match(guard, /v_rate<>500/);
});
