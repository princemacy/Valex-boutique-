import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const worker = readFileSync(new URL("site/_worker.js", root), "utf8");
const headers = readFileSync(new URL("site/_headers", root), "utf8");
const hub = readFileSync(new URL("site/ai-hub.js", root), "utf8");
const publication = readFileSync(new URL("site/publication-2-etapes.js", root), "utf8");

test("la CSP applique une liste fermée de domaines HTTPS pour les miniatures", () => {
  for (const source of [worker, headers]) {
    assert.match(source, /img-src[^;]*https:\/\/pixabay\.com/);
    assert.match(source, /img-src[^;]*https:\/\/api\.openverse\.org/);
    assert.match(source, /img-src[^;]*https:\/\/\*\.gstatic\.com/);
    assert.match(source, /img-src[^;]*https:\/\/\*\.googleusercontent\.com/);
    assert.doesNotMatch(source, /img-src[^;]*\shttps:(?:\s|;)/);
  }
});

test("l’assistant valide les miniatures par une allowlist HTTPS générique", () => {
  assert.match(hub, /function safeDiscoveryThumbnailUrl/);
  assert.match(hub, /host === "gstatic\.com"/);
  assert.match(hub, /host === "googleusercontent\.com"/);
  assert.match(hub, /host === "pixabay\.com"/);
  assert.match(hub, /host === "api\.openverse\.org"/);
  assert.match(hub, /Referrer-Policy|referrerPolicy/);
});

test("le formulaire applique la même allowlist et ne donne pas de lien source direct", () => {
  assert.match(publication, /function imageResultUrl\(value\)/);
  assert.match(publication, /host === "api\.openverse\.org"/);
  assert.match(publication, /host === "gstatic\.com"/);
  assert.match(publication, /host === "pixabay\.com"/);
  assert.doesNotMatch(publication, /Ouvrir la source|providerName|item\.provider/);
});
