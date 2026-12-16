import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");

test("le panneau IA remplace l'ancien bouton de lancement du Studio séparé", () => {
  const agent = site("agent.js");
  const hub = site("ai-hub.js");
  const photoCore = site("ai-photo-core.mjs");
  const page = site("index.html");
  const worker = site("_worker.js");
  const sw = site("sw.js");
  assert.match(agent, /import ["']\.\/ai-hub\.js(?:\?[^"']*)?["']/);
  assert.match(hub, /vahub-assistant-btn/);
  assert.match(hub, /vahub-history-btn/);
  assert.match(hub, /vahub-settings-btn/);
  assert.match(hub, /ai_conversation_messages/);
  assert.match(photoCore, /Améliorer doucement/);
  assert.match(photoCore, /Détourer le fond/);
  assert.match(photoCore, /Fond blanc studio/);
  assert.match(photoCore, /Nouveau décor/);
  assert.match(photoCore, /photoActionsFor\(isProSeller\)/);
  assert.match(hub, /state\.selected = state\.proSeller \? "luma_pro" : "luma"/);
  assert.match(hub, /Le mode mannequin\/personne n’est pas encore activé/);
  assert.match(hub, /aperçu privé/);
  assert.doesNotMatch(page, /ai-studio-entry\.js/);
  assert.match(worker, /open-ai/);
  assert.match(sw, /url\.pathname === "\/ai-hub\.js"/);
  assert.doesNotMatch(worker, /VALEX_AI_STUDIO_HTML/);
  const moduleSource = hub.replace(/^import .*;\s*/gm, "").replace(/^export .*;?\s*$/gm, "");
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
