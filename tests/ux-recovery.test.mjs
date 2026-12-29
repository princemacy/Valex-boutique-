import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = async (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [html, ux, css, refunds, pwa] = await Promise.all([
  read("site/index.html"),
  read("site/ux-recovery.js"),
  read("site/ux-recovery.css"),
  read("site/refunds.js"),
  read("site/pwa.js"),
]);

test("the UX recovery assets are loaded once by the public SPA", () => {
  assert.match(html, /ux-recovery\.css\?v=20261229-ux-recovery1/);
  assert.match(html, /ux-recovery\.js\?v=20261229-ux-recovery1/);
});

test("in-app back navigation uses an internal route stack and safe fallbacks", () => {
  assert.match(ux, /routeHistory/);
  assert.match(ux, /safeBackFallback/);
  assert.match(ux, /stopImmediatePropagation/);
  assert.doesNotMatch(ux, /history\.back\(\)/);
});

test("delivery lead times include options through one month", () => {
  assert.match(html, /const DELAYS=\[[^\]]*1 semaine[^\]]*1 mois/);
});

test("buyer orders and order details load relations independently from the base order", () => {
  assert.match(html, /const rawOrders=data\|\|\[\]/);
  assert.match(html, /order_items'\)\.select\('\*'\)/);
  assert.match(html, /const \[shopResult,itemResult,eventResult,codeResult\]=await Promise\.all/);
  assert.match(html, /L’historique détaillé est temporairement indisponible/);
});

test("refund read failures are surfaced instead of being converted into an empty list", () => {
  assert.match(refunds, /if \(error\) throw error;/);
  assert.match(refunds, /if \(result\.error\) throw result\.error;/);
  assert.match(refunds, /Impossible de charger les remboursements/);
});

test("the PWA exposes an installation action for the Settings button", () => {
  assert.match(pwa, /export async function installFromSettings/);
  assert.match(pwa, /installFromSettings/);
  assert.match(ux, /installFromSettings/);
});

test("light and dark modes are stored and applied to the document", () => {
  assert.match(ux, /valex_theme_mode/);
  assert.match(ux, /dataset\.valexTheme/);
  assert.match(css, /html\[data-valex-theme="dark"\]/);
});

test("advertising uploads are normalized to a fixed 16:9 JPEG after manual cropping", () => {
  assert.match(ux, /image\/jpeg,image\/png,image\/webp/);
  assert.match(ux, /1200/);
  assert.match(ux, /675/);
  assert.match(ux, /new File\(\[blob\].*image\/jpeg/);
  assert.match(html, /Format final 16:9/);
});

test("seller partner cards are moved out of the shop dashboard into the referral page", () => {
  assert.match(ux, /moveReferralCardsToHolder/);
  assert.match(ux, /showReferralCards/);
  assert.match(ux, /oldPath === "#\/tableau-de-bord"/);
  assert.match(html, /document\.getElementById\('pcCard'\)/);
  assert.match(html, /document\.getElementById\('adcCard'\)/);
});

test("the third-party order screen states that payment by a third party is not active", () => {
  assert.match(html, /Consulter la commande d’un proche/);
  assert.match(html, /Le paiement par un tiers n’est pas encore actif/);
});
