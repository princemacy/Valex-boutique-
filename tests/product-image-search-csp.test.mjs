import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const worker = readFileSync(new URL("site/_worker.js", root), "utf8");
const headers = readFileSync(new URL("site/_headers", root), "utf8");
const hub = readFileSync(new URL("site/ai-hub.js", root), "utf8");
const publication = readFileSync(new URL("site/publication-2-etapes.js", root), "utf8");

test("CSP autorise les miniatures Pixabay sans ouvrir les images HTTPS arbitraires", () => {
  for (const source of [worker, headers]) {
    assert.match(source, /https:\/\/pixabay\.com/);
    assert.match(source, /https:\/\/cdn\.pixabay\.com/);
    assert.match(source, /https:\/\/api\.openverse\.org/);
    assert.match(source, /img-src[^;]*https:\/\/\*\.gstatic\.com/);
    assert.match(source, /img-src[^;]*https:\/\/\*\.googleusercontent\.com/);
    assert.doesNotMatch(source, /img-src[^;]*\shttps:(?:\s|;)/);
  }
});

test("les miniatures Google ne sont chargées que depuis les domaines de miniatures Google", () => {
  assert.match(hub, /function safeGoogleThumbnailUrl/);
  assert.match(hub, /host\.endsWith\("\.gstatic\.com"\)/);
  assert.match(hub, /host\.endsWith\("\.googleusercontent\.com"\)/);
  assert.match(hub, /item\.provider === "google_images"[\s\S]{0,130}safeGoogleThumbnailUrl/);
  assert.match(hub, /Referrer-Policy|referrerPolicy/);
});


test("les miniatures Openverse sont limitées au domaine API officiel", () => {
  assert.match(publication, /provider === "openverse" && host === "api\.openverse\.org"/);
  assert.match(publication, /provider === "google_images"/);
  assert.match(publication, /Ouvrir la source/);
});
