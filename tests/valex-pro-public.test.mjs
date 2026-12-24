import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const catalog = readFileSync(new URL("../site/valex-pro-public.js", import.meta.url), "utf8");
const styles = readFileSync(new URL("../site/valex-pro-public.css", import.meta.url), "utf8");
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");

test("le catalogue VAlex Pro lit les tarifs et quotas actifs depuis pro_plans", () => {
  assert.match(catalog, /window\.VAlexVideoApp[\s\S]*getSupabase/);
  assert.match(catalog, /client\.from\("pro_plans"\)\.select\(PLAN_FIELDS\)\.eq\("active",true\)/);
  assert.doesNotMatch(catalog, /window\.sb\.from/);
  assert.match(catalog, /code,side,shared,price_gds,base_capacity,max_capacity,days,inc_chat,inc_photo,quota_visual,quota_voice_min/);
  assert.match(catalog, /money\(plan\.price_gds\)/);
  assert.doesNotMatch(catalog, /seller_personal:\s*\{|buyer_personal:\s*\{/);
});

test("sélectionner une offre ne déclenche aucun achat", () => {
  const selection = catalog.slice(
    catalog.indexOf('root.querySelectorAll("[data-vpp-offer]")'),
    catalog.indexOf("var paying=false;")
  );
  assert.ok(selection.length > 0, "gestionnaire de sélection introuvable");
  assert.doesNotMatch(selection, /\.rpc\(/);
  assert.match(catalog, /Sélectionner une offre ne déclenche aucun paiement/);
  assert.match(catalog, /Payer depuis mon portefeuille/);
});

test("le paiement est une RPC authentifiée qui transmet uniquement le code du plan", () => {
  assert.match(catalog, /client\.rpc\("pro_subscribe_wallet",\{p_plan:plan\.code\}\)/);
  assert.doesNotMatch(catalog, /window\.sb\.rpc/);
  assert.doesNotMatch(catalog, /p_amount|amount_cents|commission_rate|provider_payment_id/);
  assert.match(catalog, /if\(paying\|\|!selected\|\|selected\.code!==plan\.code\) return/);
});

test("un solde insuffisant ouvre le portefeuille existant sans quitter la page Pro", () => {
  assert.match(catalog, /Solde insuffisant/);
  assert.match(catalog, /window\.VAlexBuyerWallet/);
  assert.match(catalog, /location\.hash="#\/portefeuille"/);
});

test("la réussite propose le tableau de bord correspondant au type d'abonnement", () => {
  assert.match(catalog, /plan\.side==="seller"\?"#\/tableau-de-bord":"#\/compte"/);
  assert.match(catalog, /Abonnement VAlex Pro activé/);
});

test("le parcours Pro n'appelle aucun prestataire de paiement externe", () => {
  assert.doesNotMatch(catalog, /Kobara|Tranzak|NatCash|MonCash|ONLINE_PAY/);
});

test("les états du paiement Pro restent lisibles sur mobile", () => {
  for (const selector of [
    ".vpp-selected-actions",
    ".vpp-pay",
    ".vpp-wallet",
    ".vpp-feedback",
    ".vpp-success",
  ]) assert.ok(styles.includes(selector), "style manquant : " + selector);
  assert.match(styles, /@media\(max-width:480px\)/);
});

test("les assets Pro utilisent une version distincte pour invalider le cache PWA", () => {
  assert.ok(html.includes("valex-pro-public.js?v=20261224-wallet-checkout1"));
  assert.ok(html.includes("valex-pro-public.css?v=20261224-wallet-checkout1"));
});
