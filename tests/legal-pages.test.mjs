import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../site/", import.meta.url);
const slugs = ["confidentialite","cookies","conditions","achats","vendeurs","securite","aide","apropos"];

test("toutes les pages légales dédiées existent et possèdent un canonical propre", () => {
  for (const slug of slugs) {
    const html = readFileSync(new URL("infos/" + slug + ".html", root), "utf8");
    assert.match(html, /<!doctype html>/i, slug + " doit être un document HTML");
    assert.match(html, new RegExp("https://" + slug + "\\.valexboutique\\.store/"), slug + " doit avoir son URL canonique");
    assert.match(html, /Dernière mise à jour : (?:10|20|28) décembre 2026/);
    assert.match(html, /Contacter l’assistance/);
    assert.match(html, /conditions|données|VAlex/i);
  }
});

test("les pages utilisent la feuille de style commune et les liens inter-pages", () => {
  const css = readFileSync(new URL("infos/legal.css", root), "utf8");
  assert.match(css, /@media\(max-width:600px\)/);
  assert.match(css, /prefers-reduced-motion/);
  for (const slug of slugs) {
    const html = readFileSync(new URL("infos/" + slug + ".html", root), "utf8");
    assert.match(html, /href="\/infos\/legal\.css"/);
    assert.match(html, /https:\/\/confidentialite\.valexboutique\.store\//);
    assert.match(html, /https:\/\/aide\.valexboutique\.store\//);
  }
});

test("le Worker charge les pages et CSS juridiques avec une origine neutre pour les assets", () => {
  const worker = readFileSync(new URL("_worker.js", root), "utf8");
    assert.match(worker, /new Request\("https:\/\/assets\.local" \+ legalAssetRequestPath/);
  assert.match(worker, /const legalStaticAssets = new Set\(\["\/infos\/legal\.css"\]\)/);
  assert.match(worker, /env\.ASSETS\.fetch\(new Request\("https:\/\/assets\.local" \+ legalAssetRequestPath/);
});

test("les anciens liens de confidentialité et de conditions redirigent vers les pages officielles", () => {
  const redirect = readFileSync(new URL("legal-redirect.js", root), "utf8");
  const worker = readFileSync(new URL("_worker.js", root), "utf8");
  assert.match(redirect, /confidentialite\.valexboutique\.store/);
  assert.match(redirect, /conditions\.valexboutique\.store/);
  for (const host of ["confidentialite","cookies","conditions","achats","vendeurs","securite","aide","apropos"]) {
    assert.ok(worker.includes(host + ".valexboutique.store"), "hôte absent du Worker : " + host);
  }
  assert.match(worker, /legal-redirect\.js/);
  assert.match(redirect, /apropos\.valexboutique\.store/);
  assert.match(redirect, /cookies\.valexboutique\.store/);
  assert.match(worker, /a-propos\.html[\s\S]*apropos\.valexboutique\.store/);
  assert.match(worker, /defer src="\/legal-redirect\.js"/);
});

test("la politique explique la conservation temporaire et les limites de Chat V2", () => {
  const html = readFileSync(new URL("infos/confidentialite.html", root), "utf8");
  assert.match(html, /Durée spécifique des messages privés Chat V2/);
  assert.match(html, /60 minutes après la dernière confirmation de lecture/);
  assert.match(html, /un message qui n’est jamais ouvert peut rester sur le serveur/i);
  assert.match(html, /identifiant propre à chaque appareil/i);
  assert.match(html, /chaque appareil destinataire enregistré et actif/i);
  assert.match(html, /90 derniers jours/i);
  assert.match(html, /notifications émises après l’activation de cette règle ne contiennent qu’un avis générique/i);
  assert.match(html, /notifications envoyées avant cette modification peuvent subsister/i);
  assert.match(html, /sauvegardes techniques du prestataire/i);
  assert.match(html, /n’est pas encore chiffrée de bout en bout/i);
});
