import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("les événements personnels restent des emails ponctuels et dédupliqués", () => {
  const migration = read("supabase/migrations/20261219130000_marketplace_lifecycle_email_notifications.sql");

  for (const marker of [
    "order_first_purchase",
    "marketplace:first-purchase:",
    "order_first_received",
    "marketplace:first-real-order:",
    "order_first_sale",
    "marketplace:first-confirmed-sale:",
    "product_first_published",
    "marketplace:first-published-product:",
  ]) {
    assert.ok(migration.includes(marker), "jalon ponctuel manquant : " + marker);
  }
});

test("les alertes de produits récurrentes sont déclenchées par des événements réels", () => {
  const migration = read("supabase/migrations/20261219143000_distinguish_lifecycle_and_product_interest_emails.sql");
  const brevo = read("supabase/functions/valex-brevo/index.ts");
  const filterStart = migration.indexOf("create or replace function private.is_transactional_notification_kind");
  const filterEnd = migration.indexOf("$$;", filterStart);

  assert.ok(filterStart >= 0 && filterEnd > filterStart, "filtre des emails présent");
  const emailFilter = migration.slice(filterStart, filterEnd);

  for (const marker of [
    "public.favorites",
    "public.buyer_product_watches",
    "product_price_drop",
    "product_back_in_stock",
    "product_trending",
    "count(distinct o.buyer_id)",
    "interval '7 days'",
    "interval '30 days'",
    "marketplace:product-trending:",
  ]) {
    assert.ok(migration.includes(marker), "règle récurrente manquante : " + marker);
  }

  assert.doesNotMatch(emailFilter, /product_new/);
  assert.ok(brevo.includes('"product_price_drop"'));
  assert.ok(brevo.includes('"product_trending"'));
  assert.doesNotMatch(brevo, /influencer_\|product_\)\/.test\(kind\)/);
});

test("les emails produit ont un réglage email indépendant du site et du push", () => {
  const migration = read("supabase/migrations/20261219143000_distinguish_lifecycle_and_product_interest_emails.sql");
  const prefs = read("site/notification-prefs.js");
  const core = read("site/notification-prefs-core.mjs");
  const html = read("site/index.html");

  assert.match(migration, /p_email boolean/);
  assert.match(migration, /email_enabled = excluded\.email_enabled/);
  assert.match(prefs, /p_email: Boolean\(email\)/);
  assert.match(core, /field === "email"/);
  assert.match(html, /npfCheck\(row\.kind,'email',row\.email,'Email'\)/);
  assert.match(html, /P\.set\(kind,value\.inApp,value\.push,value\.email\)/);
});
