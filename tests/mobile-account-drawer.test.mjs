import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const readSite = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");
const site = (name) => name === "index.html" ? readSite(name) + "\n" + readSite("app.css") : readSite(name);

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

test("les menus conservent leur défilement tactile indépendant sur mobile", () => {
  const css = site("partner-dashboard.css");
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
