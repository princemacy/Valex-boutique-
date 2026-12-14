import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../site/ai-buyer-dashboard.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");

test("aucune mutation de mémoire, de crédits ou d'abonnement", () => {
  assert.doesNotMatch(src, /\.(insert|update|delete|upsert)\(/);
  assert.doesNotMatch(src, /rpc\(\s*["'](?!my_credits)/);
});

test("pas de stockage navigateur ni de taux en dur", () => {
  assert.doesNotMatch(src, /localStorage|sessionStorage/);
  assert.doesNotMatch(src, /0[.,]5\s*%|\b25\s*%|\b95\s*%/);
});

test("les achats restent désactivés depuis ce tableau de bord", () => {
  assert.match(src, /buy\.disabled = true/);
});

test("les fonctions sans backend sont explicitement indisponibles", () => {
  for (const name of ["Comparaison des produits", "Disponibilité et fraîcheur du stock", "Alertes de prix", "Produits surveillés", "Préférences et mémoire", "Profils de comportement", "Style de communication", "Checkout assisté", "Assistance après commande", "Notifications IA"]) {
    assert.ok(src.includes(name), name);
  }
  assert.match(src, /Indisponible/);
});

test("le tableau de bord est chargé comme module et possède une entrée compte", () => {
  assert.match(html, /ai-buyer-dashboard\.js\?v=/);
  assert.match(src, /href = ROUTE/);
  assert.match(src, /#\/ai-acheteur/);
});

test("l'export est limité au compte connecté et annonce son périmètre", () => {
  assert.match(src, /\.eq\("user_id", userId\)/);
  assert.match(src, /conversations_only/);
  assert.match(src, /possible_truncation/);
  assert.match(src, /conversations déjà enregistrées côté serveur uniquement/);
  assert.match(src, /anciens historiques encore présents dans le navigateur ne sont pas inclus/);
});

test("le module IA Acheteur est précaché et les deux service workers partagent la version", () => {
  const asset = "/ai-buyer-dashboard.js?v=20261214-buyer-dashboard1";
  assert.ok(sw.includes(asset));
  assert.ok(worker.includes(asset));
  assert.match(sw, /valex-static-v49/);
  assert.match(worker, /valex-static-v49/);
});