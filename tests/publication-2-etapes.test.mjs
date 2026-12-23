import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("un nouveau produit passe par la publication en 2 étapes, la modification garde l'ancien formulaire", () => {
  const html = read("site/index.html");
  assert.match(html, /<script src="\/publication-2-etapes\.js\?v=[^"]+"><\/script>/);
  assert.match(html, /if\(!id&&window\.VAlexPublish2\)return window\.VAlexPublish2\(/);
});

test("la publication ne demande ni frais ni paiement et ne publie qu'en dernier", () => {
  const js = read("site/publication-2-etapes.js");
  assert.match(js, /pay_mode: null, cod_ok: false, ship_mode: null, ship_fee_cents: null/);
  assert.match(js, /minimum_order_quantity: Math\.round\(\+d\.min\)/);
  assert.match(js, /status: "draft", published_at: null/);
  assert.ok(js.indexOf('from("product_images").insert') < js.indexOf('update({ status: "published"'));
});
