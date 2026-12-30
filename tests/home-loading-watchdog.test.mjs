import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const html = read("site/index.html");
const monitor = read("site/sentry-monitor.js");

test("le setter de vue ne possède aucun watchdog global", () => {
  const start = html.indexOf("  set(h){");
  const end = html.indexOf("\n\n  async home(){", start);
  assert.ok(start >= 0 && end > start, "le setter de vue doit exister");
  const setter = html.slice(start, end);
  assert.match(setter, /v\.innerHTML=h/);
  assert.match(setter, /V\._skSeq=/);
  assert.doesNotMatch(setter, /setTimeout|_skTimer|load-error|Le chargement est bloqué/);
  assert.doesNotMatch(html, /V\._skTimer/);
});

test("une exception de route conserve la vue et ne montre aucun toast générique", () => {
  const start = html.indexOf("async function route(){");
  const end = html.indexOf("/* ==========================================================\n   8. FRAGMENTS", start);
  assert.ok(start >= 0 && end > start, "le routeur principal doit exister");
  const route = html.slice(start, end);
  const catchStart = route.indexOf("try{ await (R[seg]||R['']).call(V); }catch(err){");
  const catchEnd = route.indexOf("\n  if(seg==='invitation')", catchStart);
  assert.ok(catchStart >= 0 && catchEnd > catchStart, "le catch du routeur doit exister");
  const handler = route.slice(catchStart, catchEnd);
  assert.match(handler, /reportRenderFailure\(err,seg,'spa-route'\)/);
  assert.doesNotMatch(handler, /fail\(|toast\(|V\.set\(/);
  assert.doesNotMatch(handler, /load-error|retryView|Cette page ne s’est pas chargée/);
});

test("l'accueil garde un message de reprise propre au catalogue sans toast global", () => {
  const start = html.lastIndexOf("async home(){");
  const end = html.indexOf("/* CATÉGORIES", start);
  assert.ok(start >= 0 && end > start, "la méthode home active doit être trouvée");
  const home = html.slice(start, end);
  assert.match(home, /reportRenderFailure\(error,'home','catalogue-initial'\)/);
  assert.match(home, /data-catalog-home-retry/);
  assert.doesNotMatch(home, /fail\(error/);
  assert.doesNotMatch(home, /V\._skTimer/);
});

test("Sentry conserve uniquement les étiquettes sûres de route pour diagnostiquer le rendu", () => {
  assert.match(monitor, /const route = String\(event\.tags\?\.route/);
  assert.match(monitor, /const area = String\(event\.tags\?\.area/);
  assert.match(monitor, /event\.tags = \{ app: "valex"/);
  assert.match(monitor, /delete event\.user/);
  assert.match(monitor, /delete event\.request/);
});
