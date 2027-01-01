/* VAlex — modules chargés après la page.
   Une cliente qui regarde l'accueil n'a pas besoin des outils de compte, de vente ou
   d'administration : sur un réseau lent, ils retardaient les produits de plusieurs secondes.
   L'ordre de la liste est celui d'origine ; chaque module sait démarrer en retard. */
const MODULES = [
  "/notifications.js",
  "/orders.js",
  "/qg.js",
  "/ai-supervision.js?v=20261206-qg-provider-check",
  "/finance.js",
  "/refunds.js",
  "/moderation.js",
  "/support-staff.js",
  "/ad-moderation.js",
  "/disputes.js",
  "/notification-prefs.js?v=20261219-email-preferences1",
  "/account-programs.js?v=20261226-access-manager1",
  "/account-security.js?v=20261207-fix1",
  "/account-wallet.js?v=20261219-two-balances",
  "/partner-dashboard.js?v=20261219-session-guard1",
  "/support.js",
  "/agent.js?v=20261224-clavier",
  "/shop-create-validation.js?v=20261231-shop-errors2",
  "/push.js?v=20261214-subscription-recovery1",
  "/va-pro-buyer-dashboard.js",
];
// Pages publiques où ces modules peuvent attendre. Ailleurs, ils partent tout de suite.
const PUBLIC_ROUTES = new Set(["", "accueil", "catalogue", "recherche", "produit", "produits", "p", "boutique",
  "boutiques", "b", "rayon", "categories", "decouvrir", "explorer"]);
const WAIT_AFTER_LOAD_MS = 2500;
let started = null;

const routeName = () => (location.hash || "#/").replace(/^#\/?/, "").split(/[/?]/)[0].toLowerCase();

export function loadLateModules() {
  if (started) return started;
  removeEventListener("hashchange", onRoute);
  // Téléchargement en parallèle, exécution dans l'ordre.
  for (const url of MODULES) {
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = url;
    document.head.appendChild(link);
  }
  started = (async () => {
    for (const url of MODULES) {
      try { await import(url); } catch (error) { console.warn("[VAlex] module indisponible", url, error); }
    }
    document.documentElement.dataset.vxModules = "ready";
  })();
  return started;
}

function onRoute() { if (!PUBLIC_ROUTES.has(routeName())) loadLateModules(); }

// Une adresse avec des paramètres (assistant, retour de paiement ou de connexion) a besoin de tout.
// Les seules balises de provenance (utm_, fbclid…) n'en font pas partie.
const SOURCE_TAG = /^(utm_\w+|fbclid|gclid|ttclid|igshid|ref)$/i;
const needsAll = [...new URLSearchParams(location.search).keys()].some((key) => !SOURCE_TAG.test(key));
if (needsAll || !PUBLIC_ROUTES.has(routeName())) loadLateModules();
else {
  addEventListener("hashchange", onRoute);
  // Un appui dans le bas de l'écran annonce souvent l'ouverture du compte.
  addEventListener("pointerdown", (event) => {
    const link = event.target.closest && event.target.closest('a[href^="#/"]');
    if (link && !PUBLIC_ROUTES.has(link.getAttribute("href").slice(2).split(/[/?]/)[0].toLowerCase())) loadLateModules();
  }, { passive: true });
  const later = () => setTimeout(loadLateModules, WAIT_AFTER_LOAD_MS);
  if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true });
}
