// Resynchronise l'empreinte de sécurité (CSP) du script de site/index.html dans
// site/_headers et site/_worker.js. Même calcul que tests/site.test.mjs.
// Usage (depuis la racine du dépôt) : node scripts/sync-csp-hash.mjs
import fs from "node:fs";
import { createHash } from "node:crypto";

const html = fs.readFileSync("site/index.html", "utf8");
const cdn = html.indexOf("supabase.js");
const start = html.indexOf("<script>", cdn);
const end = html.indexOf("</script>", start);
if (!(cdn > 0 && start > 0 && end > start)) throw new Error("script de index.html introuvable");
const expected = "sha256-" + createHash("sha256").update(html.slice(start + "<script>".length, end), "utf8").digest("base64");

let headers = fs.readFileSync("site/_headers", "utf8");
let worker = fs.readFileSync("site/_worker.js", "utf8");
const m = headers.match(/script-src[^;\n]*?'(sha256-[A-Za-z0-9+/]{43}=)'/);
if (!m) throw new Error("empreinte introuvable dans site/_headers");
const old = m[1];

if (old === expected && worker.includes(expected)) {
  console.log("Empreinte déjà à jour : " + expected);
  process.exit(0);
}
headers = headers.split(old).join(expected);
if (worker.includes(old)) worker = worker.split(old).join(expected);
if (!worker.includes(expected)) {
  const i = worker.indexOf("script-src 'self' ");
  if (i < 0) throw new Error("script-src introuvable dans site/_worker.js");
  const k = i + "script-src 'self' ".length;
  worker = worker.slice(0, k) + "'" + expected + "' " + worker.slice(k);
}
if (!headers.includes(expected) || !worker.includes(expected)) throw new Error("synchronisation incomplète");
fs.writeFileSync("site/_headers", headers);
fs.writeFileSync("site/_worker.js", worker);
console.log("Empreinte mise à jour : " + old + " -> " + expected);
