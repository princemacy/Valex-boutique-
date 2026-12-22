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


test("Mes commandes ignore une réponse réseau terminée après le départ de la route", () => {
  const html = read("site/index.html");
  const start = html.indexOf("async myOrders(){");
  const end = html.indexOf("async orderDetail(", start);
  assert.ok(start >= 0 && end > start, "vue acheteur Mes commandes trouvée");
  const method = html.slice(start, end);
  assert.match(method, /const routeToken=window\.__VALEX_ROUTE_RENDER_TOKEN__/);
  assert.match(method, /V\._myOrdersRenderToken/);
  assert.match(method, /location\.hash\.split\('\?'\)\[0\]==='#\/mes-commandes'/);
  assert.match(method, /if\(!isCurrent\(\)\)return;/);
  assert.ok(method.indexOf("if(!isCurrent())return;") < method.indexOf("if(error)"),
    "une erreur réseau obsolète ne doit pas agir sur la page courante");
  assert.ok(method.lastIndexOf("if(!isCurrent())return;") < method.lastIndexOf("this.set("),
    "le rendu final doit vérifier encore le jeton");
});

test("le masque de navigation ne bloque pas les onglets sous réseau lent", () => {
  const css = read("site/loading-animations.css");
  assert.match(css, /\.va-page-loader\.is-visible\s*\{[^}]*pointer-events:\s*none/s);
});


test("le compte connecté réactive la barre de navigation après restauration de session", () => {
  const html = read("site/index.html");
  const overrideStart = html.indexOf("async account()", html.indexOf("const _origAccount=V.account"));
  const overrideEnd = html.indexOf("async accountInfos()", overrideStart);
  assert.ok(overrideStart >= 0 && overrideEnd > overrideStart, "override du compte trouvé");
  const account = html.slice(overrideStart, overrideEnd);
  const restoreLayout = "document.body.classList.toggle('auth-login',!S.user);";
  assert.ok(account.includes(restoreLayout));
  assert.ok(account.indexOf(restoreLayout) < account.indexOf("if(!S.user)return _origAccount.call(V);"),
    "le mode connexion doit être synchronisé avant le rendu du compte connecté");
});
