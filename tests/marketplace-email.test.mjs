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

  assert.match(migration, /payment_status is distinct from 'received'/);
  assert.match(migration, /e\\.status = 'confirmed_received'/);
  assert.match(migration, /w\\.status = 'active'/);
  assert.match(migration, /on conflict \\(dedupe_key\\) do nothing/i);
  assert.match(migration, /cron\\.schedule\\([\\s\\S]*'0 14 \\* \\* 1'/);
  assert.match(brevo, /challenge_\\|influencer_\\|product_\\)/);
  assert.match(brevo, /return "produit";/);
});
