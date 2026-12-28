import test from "node:test";
import assert from "node:assert/strict";
import { classify, device, buildTrace, shouldTraceNotFound } from "../server/trace.mjs";
const A = "Mozilla/5.0 (Linux; Android 14; SM-S908B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
test("robots et IA", () => {
  assert.equal(classify("Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)").actor, "ai");
  assert.equal(classify("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)").actor_name, "Google");
  assert.equal(classify("WhatsApp/2.23.20 A").actor, "preview");
  assert.equal(classify("").actor, "suspect");
  assert.equal(classify(A).actor, "human");
});
test("appareil", () => {
  assert.deepEqual(device(A), { brand: "Samsung", model: "SM-S908B", os: "Android", browser: "Chrome" });
  assert.equal(device("Mozilla/5.0 (Linux; Android 10; K) Chrome/130.0").model, null);
});
test("aucun e-mail ni téléphone dans la recherche", () => {
  const req = { headers: new Headers({ "user-agent": A }) };
  assert.equal(buildTrace(req, { search: "a@b.com" }).search, null);
  assert.equal(buildTrace(req, { search: "+509 4846 5079" }).search, null);
  assert.equal(buildTrace(req, { search: "iphone 13" }).search, "iphone 13");
});
test("détails techniques nettoyés", () => {
  const req = { headers: new Headers({ "user-agent": A }) };
  const t = buildTrace(req, { event: "error", detail: "échec a@b.com 50948465079 /x?token=abc", duration_ms: 9e9, event2: 1 });
  assert.equal(t.detail, "échec [email] [num] /x");
  assert.equal(t.duration_ms, 1800000);
  assert.equal(buildTrace(req, { event: "drop table" }).event, "page");
});

function notFoundRequest(path, headers = {}, method = "GET") {
  return {
    url: "https://valexboutique.store" + path,
    method,
    headers: new Headers({ "user-agent": A, ...headers })
  };
}
const NOT_FOUND = { status: 404 };

test("les 404 suivis sont de vraies navigations HTML d'un navigateur", () => {
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "text/html,application/xhtml+xml" }), NOT_FOUND), true);
  assert.equal(shouldTraceNotFound(notFoundRequest("/p/inconnu", { "sec-fetch-dest": "document", "sec-fetch-mode": "navigate", accept: "*/*" }), NOT_FOUND), true);
});

test("les sondages, API et fichiers techniques ne deviennent pas des erreurs de page", () => {
  for (const path of [
    "/config.js", "/config.json", "/api/config.json", "/api/env",
    "/rest/v1/ai_conversations", "/auth/v1/settings", "/storage/v1/bucket",
    "/functions/v1/valex-ai", "/media/challenges/", "/v1/keys",
    "/trace.js.map", "/.well-known/openid-configuration", "/erreur/404",
    "/llms.txt", "/v3/api-docs", "/b/%7Bslug%7D%60", "/p/%7Bidentifiant%7D%60"
  ]) {
    assert.equal(shouldTraceNotFound(notFoundRequest(path, { accept: "text/html" }), NOT_FOUND), false, path);
  }
});

test("un 404 de ressource, une réponse non 404 ou une signature non navigateur sont ignorés", () => {
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "*/*" }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "text/html", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "text/html", "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "text/html" }, "POST"), NOT_FOUND), false);
  assert.equal(shouldTraceNotFound(notFoundRequest("/boutique/inconnue", { accept: "text/html" }), { status: 200 }), false);
});
