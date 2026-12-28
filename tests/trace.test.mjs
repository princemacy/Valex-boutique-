import test from "node:test";
import assert from "node:assert/strict";
import { classify, device, buildTrace } from "../server/trace.mjs";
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
