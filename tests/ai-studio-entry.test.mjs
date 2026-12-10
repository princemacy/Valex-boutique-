import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const site = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");

test("le raccourci AI Studio reste dans le panneau support et ne recouvre pas le lanceur", () => {
  const entry = site("ai-studio-entry.js");
  assert.match(entry, /querySelector\('#agentQuick'\)/);
  assert.match(entry, /querySelector\('#agentShell \.agent__panel'\)/);
  assert.match(entry, /quick\.parentNode\.insertBefore\(button, quick\)/);
  assert.match(entry, /Mes assistants IA et le Studio/);
  assert.doesNotMatch(entry, /quick\.appendChild\(button\)/);
  assert.match(entry, /data-va-open-ai-studio/);
  assert.match(entry, /VAlexAgentStudio\.open\(\)/);
  assert.doesNotMatch(entry, /position:\s*fixed|z-index:\s*10020/);
  const page = site("index.html");
  assert.match(page, /ai-studio-entry\.js/);
  assert.match(page, /ai-studio-entry\.js\?v=20261210-2/);
});

test("le logo du chargement est animé et respecte reduced motion", () => {
  const page = site("index.html");
  assert.match(page, /class="boot__logo" src="\/favicon\.svg"/);
  assert.match(page, /valexLogoPulse/);
  assert.match(page, /valexLogoFloat/);
  assert.match(page, /prefers-reduced-motion:reduce\)\{\.boot__logo\{animation:none\}\}/);
});
