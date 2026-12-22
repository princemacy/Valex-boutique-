import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readRaw = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const read = (path) => {
  const content = readRaw(path);
  return path === "site/index.html"
    ? content.replace('<link rel="stylesheet" href="/app.css?v=20261222-maincss1">', '<style>' + readRaw("site/app.css") + '</style>')
    : content;
};

test("les injections asynchrones du tableau de bord vendeur sont annulées après navigation", () => {
  const html = read("site/index.html");
  assert.match(html, /window\.__VALEX_ROUTE_RENDER_TOKEN__\s*=\s*\(window\.__VALEX_ROUTE_RENDER_TOKEN__\s*\|\|\s*0\)\s*\+\s*1/);
  assert.match(html, /function isCurrentSellerDashboard\(view, shopId, routeToken\)/);
  assert.match(html, /location\.hash\.split\('\?'\)\[0\]\s*===\s*'#\/tableau-de-bord'/);
  assert.match(html, /routeToken === window\.__VALEX_ROUTE_RENDER_TOKEN__/);

  for (const marker of [
    "Faites venir vos clients",
    "Ventes des 7 derniers jours",
    "alertsCard(true)",
    "shop_level",
    "my_partner_codes",
    "my_ad_credits",
    "Conseiller de vente"
  ]) {
    assert.ok(html.includes(marker), "module vendeur attendu : " + marker);
  }
  assert.ok((html.match(/isCurrentSellerDashboard\(view,shopId,routeToken\)/g) || []).length >= 12);
  assert.ok(html.includes("if(!isCurrentSellerDashboard(view,shopId,routeToken))return r;"));
  assert.ok(html.includes("if(!isCurrentSellerDashboard(view,shopId,routeToken))return result;"));
  assert.ok(!html.includes("$('#pcB')"));
  assert.ok(!html.includes("$('#adcB')"));
});

test("le menu vendeur ne double plus la barre mobile en affichant la navigation latérale", () => {
  const html = read("site/index.html");
  assert.match(html, /@media \(min-width:1100px\)\{[\s\S]*?\.shell\.vendor #tabbar\{display:none\}/);
  assert.doesNotMatch(html, /@media \(min-width:900px\)\{\s*\.nav\{transform:none\}/);
});

test("les offres VAlex Pro sont empilées et lisibles sur les écrans étroits", () => {
  const css = read("site/valex-pro-public.css");
  const html = read("site/index.html");
  assert.match(css, /@media\(max-width:1000px\)\{[\s\S]*?\.vpp-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
  assert.match(html, /valex-pro-public\.css\?v=20261221-mobile-stack1/);
});

test("le cache PWA est invalidé de façon cohérente après les corrections mobiles", () => {
  const sw = read("site/sw.js");
  const worker = read("site/_worker.js");
  assert.match(sw, /const CACHE = "valex-static-v90"/);
  assert.match(worker, /valex-static-v90/);
});
