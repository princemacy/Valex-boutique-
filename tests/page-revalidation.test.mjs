import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
const start = source.indexOf("async function contentTag(");
const end = source.indexOf("// Scripts embarqués dans le Worker", start);
const { contentTag, tagDate, sameTag, notModified } = new Function(
  source.slice(start, end) + "\nreturn { contentTag, tagDate, sameTag, notModified };")();
const req = (headers) => ({ headers: new Headers(headers) });

test("la même page est reconnue par son étiquette ou, sans elle, par sa date", async () => {
  const a = await contentTag("page A"), b = await contentTag("page B");
  assert.notEqual(a, b);
  assert.notEqual(tagDate(a), tagDate(b));
  assert.equal(sameTag(req({ "if-none-match": a }), a), true);
  assert.equal(sameTag(req({ "if-none-match": b, "if-modified-since": tagDate(a) }), a), false);
  assert.equal(sameTag(req({ "if-modified-since": tagDate(a) }), a), true);
  assert.equal(sameTag(req({ "if-modified-since": tagDate(b) }), a), false);
  assert.equal(sameTag(req({}), a), false);
  assert.ok(Date.parse(tagDate(a)) < Date.UTC(2026, 0, 1));
});

test("une réponse 304 ne remplace jamais la politique de sécurité gardée", async () => {
  const res = notModified(await contentTag("page A"));
  assert.equal(res.status, 304);
  assert.equal(res.headers.get("content-security-policy"), null);
});
