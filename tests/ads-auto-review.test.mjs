import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../supabase/migrations/20261231220000_ads_auto_review_and_pending_cases.sql", import.meta.url), "utf8");

// Même règles que private.ad_auto_review.
const target = /^(#\/|\/([^/\\]|$)|https:\/\/([a-z0-9-]+\.)?valexboutique\.store([/#?]|$))/;
const phone = /([0-9][ .()-]*){8,}/;

test("les règles testées sont celles de la base", () => {
  assert.ok(sql.includes(`'^(#/|/([^/\\\\]|$)|https://([a-z0-9-]+\\.)?valexboutique\\.store([/#?]|$))'`));
  assert.ok(sql.includes("'([0-9][ .()-]*){8,}'"));
});

test("un lien publicitaire reste sur VAlex", () => {
  for (const ok of ["#/boutique/1", "/produit", "https://valexboutique.store/#/x", "https://qg.valexboutique.store"]) assert.match(ok, target);
  for (const bad of ["//evil.com", "/\\evil.com", "https://valexboutique.store.evil.com", "http://valexboutique.store", "javascript:alert(1)"]) assert.doesNotMatch(bad, target);
});

test("un numéro de téléphone est repéré, pas un prix avec une année", () => {
  assert.match("tel 37 12 34 56", phone);
  assert.match("appelez 3712-3456", phone);
  assert.doesNotMatch("Prix 1 500 GDS en 2027", phone);
});

test("remboursement unique, prévenu, et fermé aux visiteurs", () => {
  assert.ok(sql.includes("'ad-refund:' || c.id::text"));
  assert.ok(sql.includes("'Publicité remboursée'"));
  assert.match(sql, /revoke all on function private\.ad_refund_unlaunched\(uuid, text\) from public, anon, authenticated/);
  assert.match(sql, /revoke all on function private\.ad_auto_review\(\) from public, anon, authenticated/);
});

test("une commande payée avec le portefeuille ne déclenche plus d'alerte", () => {
  assert.ok(sql.includes("w.idempotency_key = 'order-pay:' || o.id::text"));
  assert.ok(sql.includes("w.amount_cents = o.total_cents"));
});
