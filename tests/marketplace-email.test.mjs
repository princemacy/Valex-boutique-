import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("les emails de cycle de vie marketplace utilisent la file transactionnelle existante", () => {
  const migration = read("supabase/migrations/20261219130000_marketplace_lifecycle_email_notifications.sql");
  const brevo = read("supabase/functions/valex-brevo/index.ts");

  for (const marker of [
    "order_first_purchase",
    "order_first_received",
    "order_first_sale",
    "product_first_published",
    "product_new",
    "product_popular",
    "product_price_drop",
    "product_low_stock",
    "product_out_of_stock",
    "product_back_in_stock",
    "order_weekly_digest",
  ]) {
    assert.ok(migration.includes(marker), "événement manquant : " + marker);
  }

  for (const marker of [
    "payment_status is distinct from 'received'",
    "e.status = 'confirmed_received'",
    "w.status = 'active'",
    "on conflict (dedupe_key) do nothing",
    "'0 14 * * 1'",
  ]) {
    assert.ok(migration.includes(marker), "règle manquante : " + marker);
  }

  assert.ok(brevo.includes("|challenge_|influencer_)/.test(kind)"));
  assert.ok(brevo.includes("|| productEmailKinds.has(kind);"));
  assert.ok(brevo.includes('if (/^(product_)/.test(kind)) return "produit";'));
});
