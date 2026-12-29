import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const site = resolve(process.env.VALEX_SITE_DIR || "site");
const downloads = resolve(site, "downloads");
const pagePath = resolve(site, "applications-install.html");
const ambassadorPagePath = resolve(site, "ambassadeur-install.html");
const MAX_WORKER_ASSET_BYTES = 25 * 1024 * 1024;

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
  const size = statSync(file).size;
  if (size >= MAX_WORKER_ASSET_BYTES) {
    throw new Error(
      `APK trop volumineux pour le Worker static assets (${label}: ${size} octets, limite stricte de 25 MiB).`,
    );
  }
}

let html = readFileSync(pagePath, "utf8");
const pwaMode = html.includes('data-app-suite="pwa"');
if (pwaMode) {
  // Les pages d'installation web sont la voie publique de cette suite.
  // Une compilation APK facultative ne doit pas remplacer leurs liens.
  console.log("APK validés ; les pages publiques de la suite PWA restent inchangées.");
} else {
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

const pendingNotice = "Les quatre fichiers APK sont encore en préparation : aucun téléchargement n'est annoncé comme disponible tant que la compilation n'a pas réussi et que les fichiers ne sont pas hébergés sur une adresse publique. Une connexion Internet sera nécessaire pour les fonctions qui consultent les comptes et les commandes.";
const readyNotice = "Les quatre APK Android de test ont été compilés, vérifiés et sont hébergés publiquement sur VAlex. Le téléchargement et l’installation sont gratuits. Une connexion Internet reste nécessaire pour les fonctions qui consultent les comptes et les commandes.";
if (html.includes(pendingNotice)) {
  html = html.replace(pendingNotice, readyNotice);
} else if (!html.includes(readyNotice)) {
  throw new Error("Le texte de disponibilité des applications est introuvable.");
}
const pendingFooter = "VAlex Boutique — applications Android gratuites. Les téléchargements seront activés après compilation réussie et mise en ligne publique des fichiers.";
const readyFooter = "VAlex Boutique — applications Android gratuites. Les quatre APK de test sont hébergés publiquement sur ce site.";
if (html.includes(pendingFooter)) {
  html = html.replace(pendingFooter, readyFooter);
} else if (!html.includes(readyFooter)) {
  throw new Error("Le pied de page des applications Android est introuvable.");
}

if (html.includes('aria-disabled="true"')) {
  throw new Error("Un bouton de téléchargement est encore désactivé après la génération des quatre APK.");
}
if ((html.match(/href="\/downloads\//g) || []).length !== 4) {
  throw new Error("La page doit contenir exactement quatre liens de téléchargement publics.");
}
if (html.includes("github.com/princemacy/Valex-boutique-/releases/download")) {
  throw new Error("La page publique ne doit pas dépendre d'une GitHub Release privée.");
}

writeFileSync(pagePath, html);

if (existsSync(ambassadorPagePath)) {
  let ambassadorHtml = readFileSync(ambassadorPagePath, "utf8");
  const pendingLink = '<span class="btn" id="download-apk" aria-disabled="true">APK en préparation</span>';
  const publicLink = '<a class="btn" id="download-apk" href="/downloads/ambassadeur-valex-android-test.apk" download>Télécharger l’application Android (.APK)</a>';
  const privateReleaseUrl = "https://github.com/princemacy/Valex-boutique-/releases/download/ambassador-test-latest/ambassadeur-valex-android-test.apk";
  if (ambassadorHtml.includes(pendingLink)) {
    ambassadorHtml = ambassadorHtml.replace(pendingLink, publicLink);
  } else if (!ambassadorHtml.includes('href="/downloads/ambassadeur-valex-android-test.apk"')) {
    throw new Error("Le bouton APK de la page Ambassadeur est introuvable ou pointe vers une source privée.");
  }
  if (ambassadorHtml.includes(privateReleaseUrl)) {
    throw new Error("Un lien vers une GitHub Release privée subsiste sur la page publique.");
  }
  writeFileSync(ambassadorPagePath, ambassadorHtml);
}

console.log("Quatre APK publics vérifiés : tailles, liens de téléchargement et page Ambassadeur mis à jour.");
}
