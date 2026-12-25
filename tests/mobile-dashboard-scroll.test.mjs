import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../site/partner-dashboard.css", import.meta.url), "utf8");

test("seller and partner navigation panels remain independently scrollable on mobile", () => {
  const accountNav = css.match(/\.nav\s*\{[^}]*\}/s)?.[0] || "";
  assert.match(accountNav, /overflow-y:\s*auto/);
  assert.match(accountNav, /height:\s*100vh;\s*height:\s*100dvh/);
  assert.match(accountNav, /overscroll-behavior-y:\s*contain/);
  assert.match(accountNav, /-webkit-overflow-scrolling:\s*touch/);
  const drawerScrollRule = css.match(/\.partner-drawer\s+\{[^}]*\}/s)?.[0] || "";
  assert.match(drawerScrollRule, /height:\s*calc\(100vh\s*-\s*20px\);\s*height:\s*calc\(100dvh\s*-\s*20px\)/);
  assert.match(drawerScrollRule, /overflow-y:\s*auto/);
  assert.match(drawerScrollRule, /overscroll-behavior-y:\s*contain/);
  assert.match(drawerScrollRule, /-webkit-overflow-scrolling:\s*touch/);
});


test("le tiroir partenaire conserve ses libellés et sa largeur sur mobile", () => {
  const css = css;
  const drawer = css.slice(css.indexOf("/* VAlex — espace partenaire : correction du tiroir mobile"));
  assert.match(drawer, /\.partner-drawer__nav,[\s\S]*?grid-template-columns:minmax\(0,1fr\)/);
  assert.match(drawer, /\.partner-drawer__item\{[\s\S]*?display:grid;[\s\S]*?grid-template-columns:minmax\(0,1fr\) auto/);
  assert.match(drawer, /\.partner-drawer__label\{[\s\S]*?display:block;[\s\S]*?word-break:normal;[\s\S]*?overflow-wrap:break-word/);
  assert.match(drawer, /width:min\(380px,calc\(100vw - 36px\)\)/);
});

test("toutes les vues internes partenaires utilisent un espacement plus aéré", () => {
  const css = css;
  const refresh = css.slice(css.indexOf("/* VAlex — espace partenaire : correction du tiroir mobile"));
  for (const selector of [".partner-view", ".partner-card", ".partner-record-list", ".partner-form", ".partner-permission-grid", ".partner-empty"]) {
    assert.ok(refresh.includes(selector), "style commun manquant : " + selector);
  }
  assert.match(refresh, /\.partner-view\{gap:20px\}/);
  assert.match(refresh, /\.partner-card\{[\s\S]*?border-radius:18px/);
  assert.match(refresh, /@media\(max-width:600px\)/);
});


test("la feuille de style partenaire est bien versionnée dans les trois points de service", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
  const asset = "/partner-dashboard.css?v=20261225-breathing1";
  assert.ok(html.includes(asset), "le HTML doit charger la nouvelle feuille de style");
  assert.ok(sw.includes(asset), "le service worker doit précacher la nouvelle feuille de style");
  assert.ok(worker.includes(asset), "le Worker doit embarquer la même version du service worker");
  assert.ok(sw.includes("valex-static-v103"));
  assert.ok(worker.includes("valex-static-v103"));
  assert.doesNotMatch(sw, /valex-static-v103|partner-dashboard\.css\?v=20261225-breathing1/);
});


test("les écrans secondaires gardent la même hiérarchie visuelle", () => {
  const css = css;
  const refresh = css.slice(css.indexOf("/* Harmonisation des écrans secondaires"));
  for (const selector of [".partner-right-card", ".partner-api-key-form", ".partner-directory-card", ".partner-rate-form", ".partner-terms-summary", ".partner-negotiation-history li"]) {
    assert.ok(refresh.includes(selector), "composant secondaire absent : " + selector);
  }
  assert.match(refresh, /\.partner-page \.partner-card__body\{padding:0 22px 22px\}/);
  assert.match(refresh, /\.partner-rights-grid\{[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(refresh, /@media\(max-width:600px\)[\s\S]*?\.partner-rights-grid\{grid-template-columns:1fr/);
});
