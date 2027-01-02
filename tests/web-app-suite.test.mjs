import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const readJson = path => JSON.parse(read(path));

const apps = [
  { name:"VAlex Boutique", file:"site/manifest.json", page:"site/installer-valex-boutique.html", route:"/?va_app=valex#/", id:"/", icon:"site/icon-192.png" },
  { name:"Ambassadeur VAlex", file:"site/ambassador.webmanifest", page:"site/ambassadeur-install.html", route:"/?va_app=ambassador#/programme-ambassadeur", id:"/ambassador-app", icon:"site/ambassador-192.png" },
  { name:"VAlex Commandes", file:"site/valex-commandes.webmanifest", page:"site/installer-valex-commandes.html", route:"/?va_app=orders#/commandes", id:"/valex-commandes-app", icon:"site/valex-commandes-192.png", icon512:"site/valex-commandes-512.png" },
  { name:"VAlex Gestion", file:"site/valex-gestion.webmanifest", page:"site/installer-valex-gestion.html", route:"/?va_app=management#/tableau-de-bord", id:"/valex-gestion-app", icon:"site/valex-gestion-192.png", icon512:"site/valex-gestion-512.png" },
];

test("les quatre applications web ont des identités PWA indépendantes et des points d’entrée distincts", () => {
  const ids = new Set();
  for (const app of apps) {
    const manifest = readJson(app.file);
    const page = read(app.page);
    assert.equal(manifest.name, app.name);
    assert.equal(manifest.id, app.id);
    assert.equal(manifest.start_url, app.route);
    assert.equal(manifest.scope, "/");
    assert.equal(manifest.display, "standalone");
    assert.ok(manifest.icons.length > 0);
    assert.ok(existsSync(new URL("../" + app.icon, import.meta.url)), "icône absente : " + app.icon);
    if (app.icon512) assert.ok(existsSync(new URL("../" + app.icon512, import.meta.url)), "icône 512 absente : " + app.icon512);
    assert.ok(manifest.icons.some(icon => icon.sizes === "192x192" && icon.type === "image/png"));
    assert.ok(manifest.icons.some(icon => icon.sizes === "512x512" && icon.type === "image/png"));
    assert.ok(page.includes('rel="manifest"'));
    assert.ok(page.includes(app.file.replace("site", "")));
    assert.ok(page.includes('href="' + app.route + '"'));
    assert.ok(!ids.has(manifest.id), "identifiant PWA dupliqué : " + manifest.id);
    ids.add(manifest.id);
  }
});

test("les quatre applications réutilisent la même authentification sans mélanger leurs écrans après connexion", () => {
  const entry = read("site/android-app-entry.js");
  const home = read("site/index.html");
  assert.match(home, /android-app-entry\.js/);
  for (const name of ["valex", "ambassador", "orders", "management"]) assert.ok(entry.includes(name));
  assert.match(entry, /sessionStorage\.setItem/);
  assert.match(entry, /sessionStorage\.getItem/);
  assert.match(entry, /sessionStorage\.removeItem/);
  assert.match(entry, /currentRoute\(\) !== "#\/profil\/me"/);
  assert.match(entry, /currentRoute\(\) === "#\/profil\/me"/);
  assert.match(entry, /event === "INITIAL_SESSION"/);
  assert.match(entry, /auth\.getSession/);
  assert.match(entry, /auth\.onAuthStateChange/);
  assert.match(entry, /DOMContentLoaded/);
  assert.match(entry, /restoreExistingSession/);
  assert.match(entry, /event !== "SIGNED_IN"/);
  assert.match(entry, /data && data\.session/);
  assert.match(home, /const VENDOR=\['tableau-de-bord','ma-boutique','produits','commandes'/);
  assert.ok(home.includes("eq('shop_id',S.shop.id)"), "VAlex Commandes doit charger les commandes de la boutique du vendeur");
  assert.ok(home.includes("'#/mes-commandes'"), "le suivi des achats de l’acheteur doit rester séparé");
  assert.doesNotMatch(entry, /localStorage/);
  assert.doesNotMatch(entry, /#\/qg/);
});

test("les pages d’installation proposent une action réelle et enregistrent le service worker commun", () => {
  const js = read("site/app-install.js");
  const css = read("site/app-install.css");
  const index = read("site/applications-install.html");
  const ambassadorPage = read("site/ambassadeur-install.html");
  assert.match(js, /beforeinstallprompt/);
  assert.match(js, /promptEvent\.prompt\(\)/);
  assert.match(js, /navigator\.serviceWorker\.register\("\/sw\.js"/);
  assert.match(js, /appinstalled/);
  assert.match(ambassadorPage, /src="\/app-install\.js\?v=20261229-pwa-suite1"/);
  assert.match(ambassadorPage, /id="install-app"/);
  assert.match(ambassadorPage, /id="install-status"/);
  assert.match(ambassadorPage, /button\[hidden\]\{display:none\}/);
  assert.doesNotMatch(ambassadorPage, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.match(css, /\.button\[hidden\]/);
  for (const name of ["VAlex Boutique","Ambassadeur VAlex","VAlex Commandes","VAlex Gestion"]) assert.ok(index.includes(name));
  assert.match(index, /aucun abonnement ni achat intégré/i);
});

test("les manifestes sont servis avec le type MIME PWA et les assets d’installation sont versionnés", () => {
  const worker = read("site/_worker.js");
  const sw = read("site/sw.js");
  assert.match(worker, /application\/manifest\+json/);
  assert.match(worker, /\.webmanifest/);
  assert.doesNotMatch(worker, /application\/vnd\.android\.package-archive/);
  assert.doesNotMatch(worker, /(?:valex-android-test|ambassadeur-valex-android-test|commandes-valex-android-test|gestion-valex-android-test)\.apk/);
  assert.match(sw, /valex-static-v134/);
  assert.match(sw, /app-install\.css\?v=20261229-pwa-suite1/);
  assert.match(sw, /app-install\.js\?v=20261229-pwa-suite1/);
  for (const asset of [
    "/applications-install.html",
    "/installer-valex-boutique.html",
    "/installer-valex-commandes.html",
    "/installer-valex-gestion.html",
    "/valex-commandes-192.png",
    "/valex-commandes-512.png",
    "/valex-gestion-192.png",
    "/valex-gestion-512.png",
  ]) {
    assert.ok(sw.includes(asset), "asset PWA non précaché : " + asset);
  }
  const start = worker.indexOf("const VALEX_SW_SOURCE=");
  const end = worker.indexOf(";\n\n/* R2 video pipeline", start);
  assert.ok(start >= 0 && end > start);
  assert.equal(JSON.parse(worker.slice(start + "const VALEX_SW_SOURCE=".length, end)), sw);
});
