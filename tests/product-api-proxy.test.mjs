import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const worker = read("site/_worker.js");
const docs = read("docs/PRODUCT_INTELLIGENCE_API.md");
const dashboard = read("site/partner-dashboard.js");

test("les connexions produits passent par une adresse VAlex du même domaine", () => {
  assert.match(worker, /u\.pathname === "\/api\/product" \|\| u\.pathname\.startsWith\("\/api\/product\/"\)/);
  assert.match(worker, /new URL\("\/functions\/v1\/valex-product-api" \+ suffix, SB\)/);
  assert.match(dashboard, /const API = "\/api\/product"/);
});

test("la documentation publique n’affiche plus l’adresse du service interne", () => {
  assert.match(docs, /https:\/\/valexboutique\.store\/api\/product/);
  assert.doesNotMatch(docs, /amigpgmtbyfobbcjlave|supabase\.co/i);
});
