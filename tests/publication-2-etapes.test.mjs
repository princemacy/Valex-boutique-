import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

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

test("avec des variantes, le prix du haut est grisé et chaque variante porte son prix", () => {
  const form = readFileSync(new URL("../site/publication-2-etapes.js", import.meta.url), "utf8");
  assert.ok(form.includes('$("#p2-price").disabled = !!list.length'));
  assert.ok(form.includes("base_price_cents: ctx.toCents(shownPrice())"));
  assert.ok(form.includes("price_cents: ctx.toCents(v.price)"));
});

test("le chat IA suit la zone visible quand le clavier du téléphone s'ouvre", () => {
  const hub = readFileSync(new URL("../site/ai-hub.js", import.meta.url), "utf8");
  assert.match(hub, /visualViewport\?\.addEventListener\("resize", fitToKeyboard\)/);
});

test("la barre du bas ne recouvre pas la saisie du chat IA", () => {
  const hub = readFileSync(new URL("../site/ai-hub.js", import.meta.url), "utf8");
  assert.ok(hub.includes("body.agentopen #tabbar{display:none!important}"));
  assert.ok(hub.includes("#agentShell{z-index:1500}"));
});

test("sur l'accueil, une même photo ne sert qu'à une seule catégorie", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("top(parent.slug,parent.label,usedCovers)"));
  assert.ok(html.includes("&&!used.has(p.cover_path)"));
});
