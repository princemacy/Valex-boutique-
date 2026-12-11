import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const challenge = readFileSync(new URL("../site/influencer-challenges.js", import.meta.url), "utf8");
const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
const sw = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
const routeGuard = readFileSync(new URL("../site/challenge-route-guard.js", import.meta.url), "utf8");

test("le module défis est protégé contre le fallback accueil du routeur principal", () => {
  assert.match(challenge, /ROUTE_RE/);
  assert.match(challenge, /V\.home = function/);
  assert.match(challenge, /if \(isChallengeRoute\(\)\) return Promise\.resolve\(\)/);
});

test("les actions défi utilisent les RPC existantes sans faux backend ni mouvement financier navigateur", () => {
  for (const rpc of ["challenge_create", "challenge_publish", "challenge_apply", "challenge_submit", "challenge_close"]) {
    assert.ok(challenge.includes(rpc), "RPC absente : " + rpc);
  }
  assert.doesNotMatch(challenge, /DEMO\.|function na\(|FCFA|GDS/);
  assert.doesNotMatch(challenge, /service_role|SUPABASE_SERVICE_ROLE_KEY|ledger_post|wallet_move/);
});

test("la vérification TikTok est manuelle et réservée à l’administration MFA", () => {
  assert.match(challenge, /admin_challenge_queue/);
  assert.match(challenge, /admin_challenge_review/);
  assert.match(challenge, /admin_challenge_reject/);
  assert.match(challenge, /Refuser cette participation/);
  assert.match(challenge, /published.required=true/);
  assert.match(challenge, /Contrôle manuel des participations/);
  assert.match(challenge, /vérifie manuellement le compte, la vidéo, les vues/);
  assert.doesNotMatch(challenge, /Un compte TikTok associé est requis/);
});

test("les règles du module respectent les limites réelles et la devise HTG", () => {
  assert.match(challenge, /reward\.min = "500"/);
  assert.match(challenge, /count\.max = "20"/);
  assert.match(challenge, /currency: "HTG"/);
  assert.match(challenge, /fee_bps/);
  assert.match(challenge, /paid_partnership/);
});

test("le Worker et le service worker servent la version reconstruite", () => {
  assert.match(worker, /challenge-route-guard\.js/);
  assert.match(worker, /influencer-challenges\.js\?v=20261211-manual-admin3/);
  assert.match(sw, /valex-static-v35/);
});

test("le pont de navigation bloque l'accueil uniquement sur les routes Défis", async () => {
  let fallbackCalls = 0;
  const context = {
    location: { hash: "#/defis-influenceur" },
    V: { home() { fallbackCalls += 1; return "home"; } }
  };
  vm.runInNewContext(routeGuard, context);
  assert.equal(context.V.__vxChallengeHomeGuard, true);
  await context.V.home();
  assert.equal(fallbackCalls, 0);
  context.location.hash = "#/";
  assert.equal(context.V.home(), "home");
  assert.equal(fallbackCalls, 1);
});
