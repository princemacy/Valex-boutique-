import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeKind, safeUrl, sourceText } from "../site/import-sources.js";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("le lien d'achat s'affiche dans les produits, la fiche vendeur et les commandes seulement", () => {
  assert.deepEqual(routeKind("#/produits"), { kind: "products" });
  assert.deepEqual(routeKind("#/produits/abc"), { kind: "product", id: "abc" });
  assert.deepEqual(routeKind("#/commandes?t=pending"), { kind: "orders" });
  for (const hash of ["", "#/", "#/produits/nouveau", "#/produit/abc", "#/boutique/valex"]) assert.equal(routeKind(hash), null);
});

test("seul un lien https est ouvert", () => {
  assert.equal(safeUrl("https://www.amazon.com/dp/B0D495WHBR"), "https://www.amazon.com/dp/B0D495WHBR");
  for (const url of ["javascript:alert(1)", "http://x.test", "data:text/html,x", "", null]) assert.equal(safeUrl(url), null);
});

test("le texte dit quoi acheter et combien", () => {
  assert.equal(sourceText({ source_variant: "3 paquets de 15", purchase_price_usd_cents: 4977, source_seller: "Zilue" }, 2),
    "Quantité commandée : 2 · 3 paquets de 15 · 49.77 $ l’unité vendue · Zilue");
});

test("la base ne donne le lien qu'au propriétaire connecté", () => {
  const sql = read("supabase/migrations/20270101090000_import_source_links.sql");
  assert.match(sql, /where b\.owner_id = auth\.uid\(\)/);
  assert.match(sql, /revoke all on function public\.my_import_sources\(\) from public, anon;/);
  assert.match(read("site/index.html"), /src="\/import-sources\.js\?v=/);
});
