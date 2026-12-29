import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const site = resolve(process.env.VALEX_SITE_DIR || "site");
const downloads = resolve(site, "downloads");
const pagePath = resolve(site, "applications-install.html");

const apps = [
  ["valex-android-test.apk", "VAlex Boutique"],
  ["ambassadeur-valex-android-test.apk", "Ambassadeur VAlex"],
  ["commandes-valex-android-test.apk", "VAlex Commandes"],
  ["gestion-valex-android-test.apk", "VAlex Gestion"],
];

for (const [filename, label] of apps) {
  const file = resolve(downloads, filename);
  if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size <= 0) {
    throw new Error(`APK absent ou vide pour ${label}: ${file}`);
  }
}

let html = readFileSync(pagePath, "utf8");
const disabledButton = '<span class="btn" aria-disabled="true">APK en préparation</span>';

for (const [filename] of apps) {
  const index = html.indexOf(disabledButton);
  if (index < 0) {
    const active = `href="/downloads/${filename}"`;
    if (html.includes(active)) continue;
    throw new Error("Bouton de téléchargement en attente introuvable.");
  }
  const activeButton = `<a class="btn" href="/downloads/${filename}" download>Télécharger l’APK</a>`;
  html = html.slice(0, index) + activeButton + html.slice(index + disabledButton.length);
}

if ((html.match(/href="\/downloads\//g) || []).length !== 4) {
  throw new Error("La page doit contenir exactement quatre liens de téléchargement publics.");
}
if (html.includes('aria-disabled="true"')) {
  throw new Error("Un bouton de téléchargement est encore désactivé après la génération des quatre APK.");
}

writeFileSync(pagePath, html);
console.log("Quatre liens publics activés après vérification des quatre APK.");
