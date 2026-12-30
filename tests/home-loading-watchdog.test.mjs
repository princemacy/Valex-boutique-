import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");

test("l'accueil annule son watchdog dès que le premier catalogue est affiché", () => {
  const start = html.lastIndexOf("async home(){");
  const end = html.indexOf("/* CATÉGORIES", start);
  assert.ok(start >= 0 && end > start, "la méthode home active doit être trouvée");
  const home = html.slice(start, end);

  assert.match(home, /let all;\s*try\{\s*all=await fetchCatalog\(\{limit:60,offset:0\}\);/);
  assert.match(home, /catch\(error\)\{[\s\S]*data-catalog-home-retry/);

  const firstRender = home.indexOf("hbody.innerHTML=");
  const clearWatchdog = home.indexOf("clearTimeout(V._skTimer)", firstRender);
  const feedSetup = home.indexOf("const feeds=", firstRender);
  assert.ok(firstRender >= 0 && clearWatchdog > firstRender, "le watchdog doit être annulé après le rendu principal");
  assert.ok(feedSetup > clearWatchdog, "la pagination différée doit démarrer après l'annulation du watchdog");
  assert.match(home, /if\(renderSeq===V\._skSeq&&V\._skTimer\)\{clearTimeout\(V\._skTimer\);V\._skTimer=null;\}/);
});

test("le watchdog global ignore le squelette de pagination #more", () => {
  const start = html.indexOf("  set(h){");
  const end = html.indexOf("\n\n  async home(){", start);
  assert.ok(start >= 0 && end > start, "le setter de vue doit être trouvé");
  const setter = html.slice(start, end);
  assert.match(setter, /!el\.closest\('#more'\)&&el\.getClientRects\(\)\.length>0/);
});
