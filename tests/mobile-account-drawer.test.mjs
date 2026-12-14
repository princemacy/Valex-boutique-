import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");
// Les styles de la page sont dans app.css : ils comptent comme faisant partie de index.html.
const site = (name) => name === "index.html" ? read(name) + "\n" + read("app.css") : read(name);

test("le menu vendeur reste au-dessus de la barre inférieure sur mobile", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const navRule = html.match(/\.nav\{[^}]*\}/)?.[0] || "";
  assert.match(navRule, /position:\s*fixed/);
  assert.match(navRule, /top:\s*0/);
  assert.match(navRule, /bottom:\s*0/);
  assert.match(worker, /#tabbar\{[^}]*z-index:1300!important/);
  assert.match(worker, /#nav\{z-index:1400!important\}#scrim\{z-index:1390!important\}/);
  assert.ok(
    worker.indexOf("#nav{z-index:1400!important}") < worker.indexOf("#tabbar::after"),
    "les couches du menu doivent être déclarées dans le thème Worker",
  );
});

test("le menu conserve son défilement tactile indépendant", () => {
  const css = site("partner-dashboard.css");
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*height:\s*100vh;\s*height:\s*100dvh/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*overscroll-behavior-y:\s*contain/s);
  assert.match(css, /\.nav,\s*\.partner-drawer\s*\{[^}]*-webkit-overflow-scrolling:\s*touch/s);
});
