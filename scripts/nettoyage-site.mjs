// Nettoyage VAlex Boutique : doublons, incohérences d'interface, squelettes, logo.
// Usage (depuis la racine du dépôt) :  node scripts/nettoyage-site.mjs site/_worker.js
// Idempotent : relancé, il dit « déjà appliqué » et ne change rien. Chaque remplacement
// vérifie qu'il trouve exactement le texte attendu, sinon il s'arrête sans rien écrire.
import fs from "node:fs";

const file = process.argv[2] || "site/_worker.js";
let src = fs.readFileSync(file, "utf8");
if (src.includes("nettoyage-2026-12-03")) { console.log("Déjà appliqué : rien à faire."); process.exit(0); }

const lit = (name) => {
  const re = new RegExp("^const " + name + "\\s*=\\s*(\"(?:[^\"\\\\]|\\\\.)*\")\\s*;+\\s*$", "m");
  const m = src.match(re);
  if (!m) throw new Error("constante introuvable : " + name);
  return { line: m[0], value: new Function("return " + m[1])() };
};
const save = (name, oldLine, value) => {
  src = src.replace(oldLine, () => "const " + name + "=" + JSON.stringify(value) + ";");
};
const count = (s, x) => s.split(x).length - 1;
const once = (s, a, b, label) => { const n = count(s, a); if (n !== 1) throw new Error(label + " : " + n + " occurrence(s) au lieu de 1"); return s.replace(a, () => b); };
const all = (s, a, b, label) => { const n = count(s, a); if (n < 1) throw new Error(label + " : introuvable"); return s.split(a).join(b); };
const between = (s, start, end, repl, label) => {
  const i = s.indexOf(start); if (i < 0) throw new Error(label + " : début introuvable");
  const j = s.indexOf(end, i); if (j < 0) throw new Error(label + " : fin introuvable");
  return s.slice(0, i) + repl + s.slice(j);
};
const rx = (s, re, b, label) => { if (!re.test(s)) throw new Error(label + " : motif introuvable"); return s.replace(re, () => b); };

/* ---------- 1. Couche « va » : ENHANCEMENTS_JS ---------- */
{
  const c = lit("ENHANCEMENTS_JS"); let v = c.value;

  // « Créer ma boutique » = doublon de « Ouvrir ma boutique » (assistant du site, #/devenir-vendeur)
  v = all(v, "#/va-creer-boutique", "#/devenir-vendeur", "liens boutique");
  v = all(v, "Créer ma boutique", "Ouvrir ma boutique", "libellés boutique");
  v = between(v, "async function renderCreateShop(){", "async function renderOrders(){", "", "formulaire doublon");
  v = once(v, "\"va-pro-vendeur\",\"va-creer-boutique\",\"va-commandes\"", "\"va-pro-vendeur\",\"va-commandes\"", "liste routes");
  v = once(v, "   else if(p===\"va-creer-boutique\")await renderCreateShop();\n", "", "appel formulaire doublon");

  // Menu « Mon compte » : lignes natives, sans doublons
  v = between(v, " const icons={\n  orders:", "async function render(){",
` const settingsIcon='<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.6V20a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1A1.7 1.7 0 0 0 8 15a1.7 1.7 0 0 0-1.6-1H6.2v-2.6h.2A1.7 1.7 0 0 0 8 10a1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2H15v.2a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v2.6h-.2a1.7 1.7 0 0 0-1.6 1Z"/></svg>';
 const chevron=before.querySelector(":scope>svg:last-child");
 const link=document.createElement("a");link.href="#/va-parametres";link.dataset.vaIntegratedAccount="settings";
 link.setAttribute("aria-label","Paramètres");link.className=before.className||"";
 link.innerHTML=settingsIcon+"<span>Paramètres</span>"+(chevron?chevron.outerHTML:"");
 group.insertBefore(link,before);
}
`, "menu compte");

  // Routes : plus de piège du bouton Retour, et « Commandes » vendeur n'est plus détourné vers les commandes acheteur
  v = once(v, "\"commandes\":\"va-commandes\",", "", "alias commandes vendeur");
  v = once(v, "\"suivre-mes-commandes\":\"va-commandes\",", "\"va-creer-boutique\":\"devenir-vendeur\",\"suivre-mes-commandes\":\"va-commandes\",", "alias ancien formulaire");
  v = once(v, "if(aliases[p]){location.hash=\"#/\"+aliases[p];return;}", "if(aliases[p]){location.replace(\"#/\"+aliases[p]);return;}", "alias sans piège retour");

  // Apparence alignée sur le reste du site (noir/or, mêmes tailles)
  v = all(v, "#132a4a", "#111111", "bleu marine");
  v = once(v, ".va-head h1{font-size:25px;line-height:1.2;margin:0}", ".va-head h1{font-family:var(--ff-d,inherit);font-size:24px;font-weight:800;letter-spacing:-.03em;line-height:1.2;margin:0}", "titre");
  v = rx(v, /\.va-card\{[^}]*\}/, ".va-card{background:var(--card,#FFFCF7);border:1px solid var(--line,#E8E8E8);border-radius:var(--r-m,12px);padding:16px;margin:12px 0;box-shadow:none}", "carte");
  v = rx(v, /\.va-input,\.va-page select,\.va-page textarea\{[^}]*\}/, ".va-input,.va-page select,.va-page textarea{box-sizing:border-box;width:100%;padding:10px 12px;border:1px solid var(--line,#E8E8E8);border-radius:var(--r-s,8px);background:var(--sunk,#F6F6F6);color:var(--ink,#111111);font:inherit;font-size:15px;min-height:44px}", "champs");
  v = rx(v, /\.va-btn\{[^}]*\}\.va-btn\.secondary\{[^}]*\}\.va-btn\.orange\{[^}]*\}/, ".va-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1px solid #111111;border-radius:var(--r-s,8px);padding:10px 17px;background:#111111;color:#FFFCF7!important;font-size:14.5px;font-weight:600;text-decoration:none;cursor:pointer;min-height:44px}.va-btn.secondary{background:var(--card,#FFFCF7);border-color:var(--line,#E8E8E8);color:#111111!important}.va-btn.orange{background:#FF6A00;border-color:#FF6A00;color:#FFFCF7!important}", "boutons");
  save("ENHANCEMENTS_JS", c.line, v);
}

/* ---------- 2. Programme influenceurs : mêmes libellés ---------- */
{
  const c = lit("INFLUENCER_UI_JS"); let v = c.value;
  v = all(v, "#/va-creer-boutique", "#/devenir-vendeur", "liens influenceurs");
  v = all(v, "Créer ma boutique", "Ouvrir ma boutique", "libellés influenceurs");
  save("INFLUENCER_UI_JS", c.line, v);
}

/* ---------- 3. Squelettes de chargement : un modèle par type d'écran ---------- */
{
  const c = lit("BRAND_JS"); let v = c.value;
  v = once(v, "'#/va-creer-boutique': 'formulaire', ", "", "carte squelettes");
  v = once(v, "'#/legal/livreurs': 'texte'", `'#/legal/livreurs': 'texte',
    '#/favoris': 'grille', '#/historique': 'grille', '#/explorer': 'grille', '#/categories': 'grille', '#/suivis': 'boutiques', '#/panier-partage': 'panier',
    '#/messages': 'liste', '#/notifications': 'liste', '#/mes-remboursements': 'liste', '#/remboursements': 'liste', '#/produits': 'liste', '#/litiges': 'liste', '#/moderation': 'liste',
    '#/tableau-de-bord': 'tableau', '#/statistiques': 'tableau', '#/finances': 'tableau', '#/qg': 'tableau', '#/commandes': 'commandes',
    '#/parametres': 'formulaire', '#/reglages': 'formulaire', '#/ma-boutique': 'formulaire', '#/livraison': 'formulaire', '#/paiement': 'formulaire', '#/adresses': 'formulaire',
    '#/commander': 'formulaire', '#/pro': 'formulaire', '#/abonnement': 'formulaire', '#/publicite': 'formulaire', '#/verification': 'formulaire', '#/va-studio-photo': 'formulaire',
    '#/assistant': 'assistance', '#/va-ia': 'assistance'`, "routes squelettes");
  v = once(v, "    parrainage: function () {", `    grille: function () {
      return subBar() + '<main style="padding-top:14px"><div class="row" style="gap:8px;overflow:hidden">' + [70, 92, 80, 96].map(function (w) { return s(w + 'px', 32, 'border-radius:999px;flex:0 0 auto'); }).join('') + '</div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:16px">' + rep(6, function () { return '<div class="card col" style="gap:8px;padding:8px">' + s('100%', 0, 'aspect-ratio:1/1;height:auto;border-radius:10px') + s('80%', 12) + s('45%', 14) + '</div>'; }) + '</div></main>';
    },
    liste: function () {
      return subBar() + '<main style="padding-top:12px">' + rep(7, function () { return '<div class="row" style="padding:12px 0;border-bottom:1px solid var(--line)">' + s('52px', 52, 'border-radius:10px;flex:0 0 52px') + '<div class="col" style="gap:8px;flex:1">' + s('60%', 13) + s('40%', 11) + '</div>' + s('46px', 20, 'border-radius:999px') + '</div>'; }) + '</main>';
    },
    tableau: function () {
      return subBar() + '<main style="padding-top:16px">' + s('55%', 22) + '<div style="height:8px"></div>' + s('75%', 12) +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px">' + rep(4, function () { return '<div class="card col" style="gap:10px">' + s('45%', 22) + s('70%', 11) + '</div>'; }) + '</div>' +
        '<div class="card col" style="gap:14px;margin-top:16px">' + s('40%', 14) + rep(4, function () { return '<div class="row">' + s('22px', 22, 'border-radius:6px;flex:0 0 22px') + '<div class="col" style="gap:7px;flex:1">' + s('65%', 12) + s('45%', 10) + '</div></div>'; }) + '</div></main>';
    },
    parrainage: function () {`, "modèles squelettes");
  v = once(v, "    if (route.indexOf('#/boutique/') === 0 || route.indexOf('#/vendeur/') === 0) return 'boutiques';", `    if (route.indexOf('#/boutique/') === 0 || route.indexOf('#/vendeur/') === 0) return 'boutiques';
    if (/^#\\/(recherche|rayon|occasion|enfants)\\//.test(route)) return 'grille';
    if (route.indexOf('#/commande/') === 0) return 'commandes';
    if (route.indexOf('#/messages/') === 0 || route.indexOf('#/assistance/') === 0) return 'assistance';
    if (/^#\\/(compte|produits|payer)\\//.test(route)) return 'formulaire';`, "préfixes squelettes");
  save("BRAND_JS", c.line, v);
}

/* ---------- 4. Logo : même orange partout (celui de l'image fournie) ---------- */
{
  const c = lit("BRAND_MARK"); let v = c.value;
  v = once(v, "%23C24F00", "%23FF6A00", "logo");
  save("BRAND_MARK", c.line, v);
  src = all(src, "#C24F00", "#FF6A00", "logo écran de démarrage");
}

src = src.replace(/^/, "// nettoyage-2026-12-03 : doublons, menu compte, squelettes, logo (voir scripts/nettoyage-site.mjs)\n");
fs.writeFileSync(file, src);
console.log("Nettoyage appliqué à " + file);
