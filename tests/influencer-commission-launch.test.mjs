import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const migration = read("sql/2026-12-12-influencer-partner-commission-launch-5pct.sql");
const guard = read("sql/2026-12-12-influencer-attribution-single-window-guard.sql");
const defaults = read("sql/2026-12-12-influencer-commission-default-5pct.sql");
const separateWindow = read("sql/2026-12-12-separate-partner-commission-window-from-access.sql");
const immutableLaunch = read("sql/2026-12-12-immutable-shop-launch-timestamp.sql");
const repairWindow = read("sql/2026-12-12-repair-partner-commission-window-backfill.sql");
const enforceAttribution = read("sql/2026-12-12-enforce-influencer-attribution-5pct.sql");
const cancelReversal = read("sql/2026-12-12-influencer-commission-cancel-reversal.sql");
const rate8pct = read("supabase/migrations/20261212211000_influencer_attribution_commission_8pct.sql");

test("le taux des nouvelles attributions influenceur est de 8 %, exprimé en points de base", () => {
  assert.ok(rate8pct.includes("seller_commission_rate_bps = 800"));
  assert.ok(rate8pct.includes("CHECK (seller_commission_rate_bps = 800)"));
  assert.ok(rate8pct.includes("commission_rate_bps SET DEFAULT 800"));
  assert.ok(rate8pct.includes("rate_bps SET DEFAULT 800"));
  assert.ok(rate8pct.includes("v_rate <> 800"));
  assert.ok(rate8pct.includes("NEW.commission_rate_bps := 800"));
  assert.ok(rate8pct.includes("commission_rate_bps IN (200, 500, 800)"));
  assert.ok(rate8pct.includes("rate_bps IN (200, 500, 800)"));
  assert.ok(rate8pct.includes("Les partenariats vendeurs distincts restent à 5 %"));
  assert.ok(rate8pct.includes("Les défis influenceurs gardent leurs frais de plateforme de 10 %"));
  assert.ok(!rate8pct.includes("UPDATE public.influencer_commissions"));
});

test("la fenêtre de commission commence au lancement public et dure 12 mois", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS launched_at timestamptz/);
  assert.match(migration, /NEW\.status::text = 'approved'/);
  assert.match(migration, /NEW\.launched_at/);
  assert.match(separateWindow, /commission_starts_at = GREATEST\(a\.accepted_at, NEW\.launched_at\)/);
  assert.match(separateWindow, /commission_ends_at = NEW\.launched_at \+ interval '12 months'/);
  assert.match(separateWindow, /NEW\.created_at >= a\.commission_starts_at/);
  assert.match(separateWindow, /NEW\.created_at < a\.commission_ends_at/);
});

test("la commission reste conditionnée à une commande payée et livrée", () => {
  assert.match(migration, /NEW\.status::text <> 'delivered' OR NEW\.payment_status NOT IN \('received','paid'\)/);
  assert.match(separateWindow, /ON CONFLICT\(order_id\) DO NOTHING/);
  assert.match(separateWindow, /v_partner\s*=\s*v_seller/);
});

test("aucune migration ne modifie les flux de paiement ni les anciennes commissions", () => {
  assert.doesNotMatch(migration, /UPDATE\s+public\.influencer_commissions/i);
  assert.doesNotMatch(migration, /UPDATE\s+public\.seller_partner_agreements\s+SET\s+commission_rate_bps/i);
  assert.doesNotMatch(migration, /kobara|moncash|natcash|payment_status\s*=/i);
});

test("une boutique ne peut recevoir deux attributions simultanées pendant sa fenêtre de commission", () => {
  assert.match(guard, /v_shop\.launched_at IS NULL OR v_shop\.launched_at \+ interval '12 months' > v_start/);
  assert.match(guard, /commission_rate_bps/);
  assert.match(rate8pct, /v_rate <> 800/);
});

test("les dates de commission sont séparées des dates d'accès au partenariat", () => {
  assert.match(separateWindow, /ADD COLUMN IF NOT EXISTS commission_starts_at timestamptz/);
  assert.match(separateWindow, /ADD COLUMN IF NOT EXISTS commission_ends_at timestamptz/);
  assert.match(separateWindow, /SET commission_launch_at = NEW\.launched_at,[\s\S]*commission_starts_at = GREATEST\(a\.accepted_at, NEW\.launched_at\),[\s\S]*commission_ends_at = NEW\.launched_at \+ interval '12 months'/);
  assert.doesNotMatch(separateWindow, /^\s+starts_at\s*=/m);
  assert.doesNotMatch(separateWindow, /^\s+ends_at\s*=/m);
});

test("la configuration courante est portée à 800 points de base sans modifier les taux historiques", () => {
  assert.match(rate8pct, /ALTER COLUMN seller_commission_rate_bps SET DEFAULT 800/);
  assert.match(rate8pct, /SET seller_commission_rate_bps = 800/);
  assert.match(rate8pct, /IN \\(200, 500, 800\\)/);
  assert.doesNotMatch(rate8pct, /UPDATE public\\.influencer_shop_attributions\\s+SET/);
  assert.doesNotMatch(rate8pct, /UPDATE public\\.influencer_commissions\\s+SET/);
});

test("la date de lancement est fixée par le serveur et reste immuable", () => {
  assert.match(immutableLaunch, /IF OLD\.launched_at IS NOT NULL THEN\s+NEW\.launched_at := OLD\.launched_at/);
  assert.match(immutableLaunch, /ELSIF NEW\.status::text = 'approved'/);
  assert.match(immutableLaunch, /NEW\.launched_at := NULL/);
});

test("les fenêtres commission incomplètes sont réparées sans modifier les droits d'accès", () => {
  assert.match(repairWindow, /commission_starts_at IS NULL OR a\.commission_ends_at IS NULL/);
  assert.match(repairWindow, /commission_launch_at = NEW\.launched_at/);
  assert.match(repairWindow, /commission_ends_at = NEW\.launched_at \+ interval '12 months'/);
  assert.doesNotMatch(repairWindow, /^\s+starts_at\s*=/m);
  assert.doesNotMatch(repairWindow, /^\s+ends_at\s*=/m);
});

test("toute nouvelle attribution influenceur reçoit obligatoirement 800 points de base", () => {
  assert.ok(rate8pct.includes("NEW.commission_rate_bps := 800"));
  assert.ok(rate8pct.includes("BEFORE INSERT ON public.influencer_shop_attributions"));
  assert.ok(rate8pct.includes("REVOKE ALL ON FUNCTION private.enforce_influencer_attribution_8pct()"));
});

test("une annulation après livraison annule ou reprend la commission sans modifier le paiement", () => {
  assert.match(cancelReversal, /AFTER UPDATE OF status ON public\.orders/);
  assert.match(cancelReversal, /NEW\.status::text = 'cancelled'/);
  assert.match(cancelReversal, /IF v_c\.status = 'pending'/);
  assert.match(cancelReversal, /influencer-cancel-reversal:/);
  assert.match(cancelReversal, /cancel_reversal/);
  assert.doesNotMatch(cancelReversal, /UPDATE\s+public\.orders/i);
  assert.doesNotMatch(cancelReversal, /payment_status\s*=/i);
});
