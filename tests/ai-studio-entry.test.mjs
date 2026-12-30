import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");

test("le panneau IA remplace l'ancien bouton de lancement du Studio séparé", () => {
  const agent = site("agent.js");
  const hub = site("ai-hub.js");
  const page = site("index.html");
  const worker = site("_worker.js");
  const sw = site("sw.js");
  assert.match(agent, /import ["']\.\/ai-hub\.js(?:\?[^"']*)?["']/);
  assert.match(hub, /vahub-assistant-btn/);
  assert.match(hub, /vahub-history-btn/);
  assert.match(hub, /vahub-settings-btn/);
  assert.match(hub, /ai_conversation_messages/);
  assert.doesNotMatch(page, /ai-studio-entry\.js/);
  assert.match(worker, /open-ai/);
  assert.match(sw, /url\.pathname === "\/ai-hub\.js"/);
  assert.doesNotMatch(worker, /VALEX_AI_STUDIO_HTML/);
  const moduleSource = hub.replace(/^import .*;\s*/m, "").replace(/^export .*;?\s*$/m, "");
  assert.doesNotThrow(() => new Function(moduleSource), "le module IA intégré doit être syntaxiquement valide");

});

test("le démarrage affiche le sac de connexion dès le HTML initial et respecte reduced motion", () => {
  const page = site("index.html");
  const styles = site("loading-animations.css");
  assert.match(page, /class="va-loading-mark va-loading-mark--draw"/);
  assert.match(page, /class="va-initial-loading__label"/);
  assert.doesNotMatch(page, /va-boot-login|va-boot-trace|va-boot-word|boot__logo|valexLogoPulse|valexLogoFloat/);
  assert.match(styles, /prefers-reduced-motion:reduce/);
});


test("Luma convertit les photos HEIC/HEIF localement avant leur préparation", () => {
  const hub = site("ai-hub.js");
  assert.ok(hub.includes("heic2any@0.0.4/dist/heic2any.min.js"));
  assert.ok(hub.includes("function isHeicImageFile(file)"));
  assert.ok(hub.includes("function loadHeicDecoder()"));
  assert.ok(hub.includes("await convert({"));
  assert.ok(hub.includes('toType: "image/jpeg"'));
  assert.ok(hub.includes("async function decodeImageBlob(blob)"));
  assert.ok(hub.includes("URL.createObjectURL(blob)"));
  assert.ok(hub.includes("return await decodeImageBlob(convertedBlob)"));
  assert.ok(hub.includes("file.size > MAX_IMAGE_BYTES"));
  assert.ok(hub.includes("Conversion de la photo HEIC/HEIF en cours"));
  assert.ok(hub.includes("Format d’image non pris en charge."));
});

test("la CSP autorise WebAssembly sans activer unsafe-eval global", () => {
  const worker = site("_worker.js");
  const headers = site("_headers");
  for (const policy of [worker, headers]) {
    assert.ok(policy.includes("script-src 'self' 'wasm-unsafe-eval'"));
    assert.ok(!policy.includes(" 'unsafe-eval'"));
  }
});
