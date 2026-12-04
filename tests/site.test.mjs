import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import {
  AD_SLOT_COUNT,
  buildAdDisplay,
  formatCents,
  normalizeAdRows,
} from "../site/ads-core.mjs";

import {
  buyerTransitions,
  normalizeOrder,
  sellerTransitions,
} from "../site/orders-core.mjs";

import {
  buyerTransitions,
  normalizeOrder,
  sellerTransitions,
} from "../site/orders-core.mjs";

const site = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");
const repoFile = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const repoExists = (path) => existsSync(new URL(`../${path}`, import.meta.url));

test("le formateur public n'affiche que des GDS", () => {
  assert.equal(formatCents(0), "0,00 GDS");
  assert.equal(formatCents(1500), "15,00 GDS");
  assert.equal(formatCents(150000), "1500,00 GDS");
  assert.equal(formatCents(-1), "—");
  assert.equal(formatCents("x"), "—");
  for (const text of [formatCents(1500), formatCents(123456)]) {
    assert.match(text, / GDS$/);
    assert.doesNotMatch(text, /HTG|USD|DOLA|\$/i);
  }
});

test("les publicites ne retiennent que les emplacements payants complets", () => {
  const rows = [
    { slot_no: 1, kind: "paid", title: "VAlex", shop_name: "VAlex", tier: "standard" },
    { slot_no: 2, kind: "paid", title: "VAlex", shop_name: "VAlex", tier: "standard" },
    {
      slot_no: 3,
      kind: "paid",
      title: "Sac en cuir",
      shop_name: "Boutique A",
      target_url: "/p/sac",
      image_path: "product-images/sac.jpg",
      tier: "premium",
      remaining_seconds: 7200,
    },
    {
      slot_no: 3,
      kind: "paid",
      title: "Doublon",
      shop_name: "Boutique B",
      target_url: "/p/double",
      image_path: "product-images/b.jpg",
      tier: "standard",
    },
    { slot_no: 4, kind: "house", title: "Maison", shop_name: "VAlex", tier: "standard" },
    { slot_no: 5, kind: "paid", title: "Sans boutique", shop_name: "", tier: "standard" },
    { slot_no: 6, kind: "paid", title: "Sans tier", shop_name: "Boutique C", tier: null },
    { slot_no: 11, kind: "paid", title: "Hors plage", shop_name: "Boutique D", tier: "standard" },
  ];
  const display = buildAdDisplay(rows);
  assert.equal(display.paid.length, 1);
  assert.equal(display.filled, 1);
  assert.equal(display.total, AD_SLOT_COUNT);
  assert.equal(display.paid[0].shopName, "Boutique A");
  assert.equal(display.paid[0].slotNo, 3);
  assert.equal(display.paid[0].title, "Sac en cuir");
});

test("aucun bloc publicitaire sans campagne payante reelle", () => {
  assert.deepEqual(normalizeAdRows([]), []);
  assert.deepEqual(normalizeAdRows(null), []);
  const display = buildAdDisplay([]);
  assert.equal(display.paid.length, 0);
  assert.equal(display.filled, 0);
  assert.equal(display.total, 10);
  const html = site("ads.js");
  assert.doesNotMatch(html, /Annonce de la maison/i);
  assert.doesNotMatch(html, /emplacements? actifs?/i);
  assert.doesNotMatch(html, /["'>]PUBLICIT[ÉE][<"']/);
});

test("la page complète VAlex Pro acheteur/vendeur est retirée du frontend", () => {
  const html = site("index.html");
  assert.doesNotMatch(html, /V\.pro\s*=\s*async\s+function/);
  assert.doesNotMatch(html, /const proCache\s*=/);
  assert.doesNotMatch(html, /pro_plans|pro_capacity_prices|credit_packs|credit_costs/);
  assert.doesNotMatch(html, /VAlex Pro\s*[·:-]\s*Acheteur/i);
  assert.doesNotMatch(html, /Pro partagé|Pro personnel/i);
  assert.doesNotMatch(html, /href=["']#\/pro["']/);
  assert.doesNotMatch(html, /r\(['"]#\/pro['"],\s*['"]crown['"],\s*['"]VAlex Pro/);
  assert.match(html, /['"]pro['"]\s*:\s*\(\)\s*=>\s*go\(['"]#\/compte['"]\)/);
});

test("une seule inscription du service worker dans tout le site", () => {
  const pwa = site("pwa.js");
  const push = site("push.js");
  const html = site("index.html");
  assert.match(pwa, /navigator\.serviceWorker\s*\.register\(SW_URL/);
  assert.doesNotMatch(push, /serviceWorker\.register/);
  assert.doesNotMatch(html, /serviceWorker\.register/);
  assert.match(push, /getRegistration as pwaRegistration/);
});

test("le cache hors ligne ne contient aucune donnee Supabase ou privee", () => {
  const sw = site("sw.js");
  const cacheBlock = sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];") + 2);
  assert.doesNotMatch(cacheBlock, /supabase/i);
  assert.doesNotMatch(cacheBlock, /rest\/v1|auth\/v1|functions\/v1/i);
  assert.doesNotMatch(cacheBlock, /wallet|commande|order|profil|message/i);
  assert.match(sw, /valex-static-v3/);
  for (const asset of ["/locale.js", "/account-programs.js", "/moncash.svg", "/natcash.svg"]) {
    assert.ok(sw.includes(asset), `asset PWA attendu : ${asset}`);
  }
  assert.match(sw, /request\.mode === "navigate"/);
});

test("Google GIS utilise un nonce et signInWithIdToken, avec repli OAuth", () => {
  const html = site("index.html");
  assert.match(html, /accounts\.google\.com\/gsi\/client\?hl=fr/);
  assert.match(html, /signInWithIdToken\(\{provider:'google',token:res\.credential,nonce:rawNonce\}\)/);
  assert.match(html, /crypto\.getRandomValues\(new Uint8Array\(32\)\)/);
  assert.match(html, /crypto\.subtle\.digest\('SHA-256'/);
  assert.match(html, /Continuer avec Google/);
  assert.match(html, /signInWithOAuth\(\{provider:'google'/);
  assert.match(html, /use_fedcm_for_prompt:false/);
});

test("le hash CSP reste synchronise entre index.html, _headers et _worker.js", () => {
  const html = site("index.html");
  const cdn = html.indexOf("supabase.js");
  const start = html.indexOf("<script>", cdn);
  const end = html.indexOf("</script>", start);
  assert.ok(cdn > 0 && start > 0 && end > start);
  const inline = html.slice(start + "<script>".length, end);
  const expected = "sha256-" + createHash("sha256").update(inline, "utf8").digest("base64");
  for (const name of ["_headers", "_worker.js"]) {
    const text = site(name);
    assert.ok(text.includes(expected), `${name} ne contient pas ${expected}`);
    assert.ok(text.includes("https://accounts.google.com"), `${name} n'autorise pas Google GIS`);
    assert.ok(text.includes("frame-src https://accounts.google.com"), `${name} n'autorise pas le cadre Google`);
    assert.ok(text.includes("frame-ancestors 'none'"), `${name} n'a plus frame-ancestors`);
  }
});

test("les routes publiques de consentement restent declarees", () => {
  const html = site("index.html");
  assert.match(html, /'confidentialite'/);
  assert.match(html, /'conditions'/);
  assert.match(html, /VAlex Boutique/);
});


test("la migration ad_home expose le vrai nom de boutique sans donnee privee", () => {
  const sql = repoFile("sql/2026-11-24-ad-home-shop-name.sql");
  assert.match(sql, /APPLIQUEE en production le 25 novembre 2026/);
  assert.match(sql, /20261125113318/);
  assert.match(sql, /pg_get_function_result\('public\.ad_home\(\)'::regprocedure\)/);
  assert.doesNotMatch(
    sql,
    /information_schema\.columns[\s\S]{0,120}table_name = 'ad_home'/,
    "ad_home est une fonction : information_schema.columns ne la voit pas",
  );
  assert.match(sql, /shop_id uuid/);
  assert.match(sql, /shop_name text/);
  assert.match(sql, /slot_no between 3 and 10/);
  assert.match(sql, /moderation_status = 'approved'/);
  assert.match(sql, /sh\.status = 'approved'/);
  assert.match(sql, /sh\.is_demo = false/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path to 'pg_catalog'/);
  assert.match(sql, /revoke all on function public\.ad_home\(\) from public/);
  assert.match(sql, /grant execute on function public\.ad_home\(\) to anon, authenticated, service_role/);
  assert.doesNotMatch(sql, /amount_cents|wallet_id|pay_ref/i);
});

test("le durcissement finance applique est documente et limite la lecture", () => {
  const sql = repoFile("sql/2026-11-25-secure-finance-access.sql");
  assert.match(sql, /20261125113651/);
  assert.match(sql, /secure_finance_fee_config_access/);
  assert.match(sql, /REVOKE SELECT ON TABLE public\.fee_config FROM anon/);
  assert.match(sql, /CREATE POLICY fee_config_owner_aal2_select/);
  assert.match(sql, /USING \(public\.is_owner\(\)\)/);
  assert.match(sql, /REVOKE SELECT ON TABLE public\.credit_hold_lines FROM anon, authenticated/);
  assert.match(sql, /REVOKE SELECT ON TABLE public\.pro_capacity_bonus_override FROM anon, authenticated/);
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/);
  assert.doesNotMatch(sql, /GRANT SELECT ON TABLE public\.fee_config/);
});

test("le rollback finance est archive avec un avertissement explicite", () => {
  const sql = repoFile("sql/archive/finance_rls_rollback_2026-11-25.sql");
  assert.match(sql, /NON APPLIQUEE/);
  assert.match(sql, /rollback est PARTIEL/);
  assert.match(sql, /RLS reste active/);
  assert.match(sql, /les GRANT seuls ne/);
  assert.match(sql, /aucune ligne lisible/);
  assert.match(sql, /pg_policies/);
  assert.match(sql, /autorisation explicite/);
  assert.match(sql, /DROP POLICY IF EXISTS fee_config_owner_aal2_select/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.fee_config TO anon, authenticated/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.credit_hold_lines TO anon, authenticated/);
  assert.match(sql, /GRANT SELECT ON TABLE public\.pro_capacity_bonus_override TO anon, authenticated/);
});

test("le rollback ad_home restaure l'ancien contrat sans shop_name", () => {
  const sql = repoFile("sql/archive/ad_home_2026-11-23.sql");
  assert.match(sql, /drop function if exists public\.ad_home\(\)/);
  assert.match(sql, /remaining_seconds bigint/);
  assert.doesNotMatch(sql, /shop_name text/);
  assert.match(sql, /grant execute on function public\.ad_home\(\) to anon, authenticated, service_role/);
});

test("GitHub Actions verifie sans deployer, Workers Builds reste le seul deploiement", () => {
  const verify = repoFile(".github/workflows/verify.yml");
  assert.match(verify, /npm ci --no-audit --no-fund/);
  assert.match(verify, /npm run check/);
  assert.match(verify, /npm test/);
  assert.match(verify, /npm run dry-run/);
  assert.doesNotMatch(verify, /wrangler deploy(?! --dry-run)/);
  assert.doesNotMatch(verify, /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID/);
  assert.equal(repoExists(".github/workflows/publish.yml"), false);
});

test("le mode hors ligne bloque les mutations Supabase", () => {
  const pwa = site("pwa.js");
  assert.match(pwa, /navigator\.onLine === false/);
  assert.match(pwa, /const mutating = method !== "GET" && method !== "HEAD"/);
  assert.ok(pwa.includes("supabase\\.co"));
  assert.ok(pwa.includes('new DOMException("Hors ligne", "NetworkError")'));
});

test("un chargement bloqué quitte le skeleton et propose une vraie reprise", () => {
  const html = site("index.html");
  assert.match(html, /class="card load-error"/);
  assert.match(html, /Le chargement est bloqué/);
  assert.match(html, /id="retryView"/);
  assert.match(html, /retry\.onclick=\(\)=>route\(\)/);
  assert.match(html, /Aucune vidéo disponible/);
});

test("les squelettes reprennent la structure des cartes et des vues réelles", () => {
  const html = site("index.html");
  assert.match(html, /sk-pcard/);
  assert.match(html, /sk-checkout-shop/);
  assert.match(html, /sk-order-card/);
  assert.match(html, /sk-shop-banner/);
  assert.match(html, /sk-cart-row/);
  assert.match(html, /sk-seller-product/);
  assert.match(html, /sk-thread-bubble/);
  assert.match(html, /sk-category-grid/);
  assert.match(html, /sk-stats-grid/);
  assert.match(html, /skeleton\(4,'shop'\)/);
  assert.match(html, /skeleton\(2,'checkout'\)/);
  assert.match(html, /skeleton\(2,'cart'\)/);
  assert.match(html, /skeleton\(3,'sellerProducts'\)/);
  assert.match(html, /skeleton\(2,'messageThread'\)/);
  assert.match(html, /skeleton\(2,'categories'\)/);
  assert.match(html, /skeleton\(2,'stats'\)/);
  assert.match(html, /skeleton\(2,'messages'\)/);
});

test("le Worker ne crée plus de couche squelette superposée au site", () => {
  const worker = site("_worker.js");
  assert.match(worker, /clearLegacySkeletonOverlay/);
  assert.match(worker, /va-skeleton-overlay/);
  assert.doesNotMatch(worker, /initVaSkeletonsV2/);
  assert.doesNotMatch(worker, /document\.body\.appendChild\(overlay\)/);
});

test("les cartes publicitaires utilisent textContent et le vrai nom de boutique", () => {
  const js = site("ads.js");
  assert.match(js, /node\(doc, "strong", "adcard__title", ad\.title\)/);
  assert.match(js, /"de " \+ ad\.shopName/);
  // Le commentaire d'en-tete mentionne innerHTML : on verifie les affectations
  // reelles, pas le mot dans la documentation du module.
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
  assert.doesNotMatch(js, /insertAdjacentHTML|outerHTML\s*=/);
});

test("les erreurs utilisateur sont neutres et les logs masques", () => {
  const html = site("index.html");
  assert.match(html, /const id='VX-'/);
  assert.match(html, /\[masque\]/);
  assert.match(html, /toast\(msg\+' Code '\+id\+'\.'\)/);
  assert.doesNotMatch(html, /toast\(raw\)/);
});


test("le kreyòl est la langue initiale et le bouton permet de basculer", () => {
  const html = site("index.html");
  const locale = site("locale.js");
  assert.match(html, /src=["']\/locale\.js["']/);
  assert.match(locale, /let language = "ht"/);
  assert.match(locale, /valex-language-toggle/);
  assert.match(locale, /setLanguage/);
  assert.match(locale, /language:\s*language/);
});

test("le programme Ambassadeur est dans Compte sans lien vers la page Pro", () => {
  const html = site("index.html");
  const programs = site("account-programs.js");
  assert.match(html, /src=["']\/account-programs\.js["']/);
  assert.match(programs, /#\/programme-ambassadeur/);
  assert.match(programs, /"Influenceur"/);
  assert.match(programs, /"Ambassadeur \/ partenaire"/);
  assert.match(programs, /profile\.nextElementSibling !== programs/);
  assert.doesNotMatch(programs, /querySelectorAll\(["\']a\[href\^="#\/pro["\']\]/);
  assert.doesNotMatch(programs, /routeLink\(\s*["']#\/pro["']/);
  assert.doesNotMatch(html, /href=["']#\/pro["']/);
});

test("le checkout public utilise le paiement groupé Kobara, pas le vieux endpoint individuel", () => {
  const html = site("index.html");
  assert.match(html, /checkout_place_order_group/);
  assert.match(html, /valex-kobara/);
});

test("les logos de paiement sont locaux et disponibles hors ligne", () => {
  const locale = site("locale.js");
  const moncash = site("moncash.svg");
  const natcash = site("natcash.svg");
  assert.match(locale, /\/moncash\.svg/);
  assert.match(locale, /\/natcash\.svg/);
  assert.match(moncash, /aria-label="MonCash"/);
  assert.match(natcash, /aria-label="NatCash"/);
});


test("les conditions de publication frontend correspondent au RPC shop_missing", () => {
  const html = site("index.html");
  assert.doesNotMatch(html, /Frais de livraison pour les 10 départements|Enregistrer les 10 prix|Remplissez les 10 départements/);
  assert.match(html, /Object\.keys\(f\)\.length>=1/);
  assert.match(html, /if\(!Object\.keys\(out\)\.length&&/);
  assert.match(html, /return \['verification'\]/);
  assert.match(html, /Position de ma boutique <span class="t-small">Optionnel<\/span>/);
  assert.doesNotMatch(html, /logo:\['Logo de la boutique'|photo:\['Photo de la boutique'|position:\['Position GPS de la boutique'/);
});


test("la route accueil preserve le script principal sans patch legacy et retire seulement les modules reinjectes", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("function homepageFeatureScriptHandler()");
  const end = worker.indexOf("function checkoutScriptHandler()", start);
  assert.ok(start >= 0 && end > start, "gestionnaire d'assets de la page d'accueil present");
  const factory = new Function(worker.slice(start, end) + "; return homepageFeatureScriptHandler;");
  const handler = factory()();

  const managed = [
    "/ads.js", "/qg.js", "/finance.js", "/refunds.js", "/moderation.js",
    "/support-staff.js", "/ad-moderation.js", "/disputes.js", "/notification-prefs.js",
    "https://valexboutique.store/ads.js?v=2",
  ];
  for (const src of managed) {
    let removed = false;
    handler.element({ getAttribute: (name) => name === "src" ? src : null, remove: () => { removed = true; } });
    assert.equal(removed, true, "module duplique retire : " + src);
  }

  for (const src of [null, "/main-app.js", "https://cdn.example.com/vendor.js"]) {
    let removed = false;
    handler.element({ getAttribute: (name) => name === "src" ? src : null, remove: () => { removed = true; } });
    assert.equal(removed, false, "script non gere conserve : " + src);
  }

  const homeStart = worker.indexOf("async function homeMeta(res, origin) {");
  const homeEnd = worker.indexOf("async function publicPageMeta", homeStart);
  const home = worker.slice(homeStart, homeEnd);
  assert.ok(home.includes("homepageFeatureScriptHandler()"));
  assert.equal(home.includes("checkoutScriptHandler()"), false);

  const injectStart = worker.indexOf("function inject(");
  const injectEnd = worker.indexOf("async function homeMeta", injectStart);
  const inject = worker.slice(injectStart, injectEnd);
  assert.ok(inject.includes("checkoutScriptHandler()"));
});

test("une commande en ligne payée doit être acceptée dans les 24 heures après le paiement", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const future = "2026-12-05T12:00:00.000Z";
  const expired = "2026-12-04T11:59:59.000Z";

  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: future, now }),
    ["accepted_by_seller", "cancelled"],
  );
  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: expired, now }),
    [],
  );
  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: null, now }),
    [],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "pending", acceptBy: future, now }),
    ["cancelled"],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "pending", acceptBy: expired, now }),
    [],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "accepted", acceptBy: future, now }),
    [],
  );
});

test("la normalisation d’une commande expose la décision et l’échéance sans données de paiement privées", () => {
  const order = normalizeOrder({
    id: "11111111-1111-4111-8111-111111111111",
    fulfillment_state: "paid",
    status: "confirmed",
    delivery_mode: "delivery",
    buyer_id: "22222222-2222-4222-8222-222222222222",
    shop_id: "33333333-3333-4333-8333-333333333333",
    payment_method: "online",
    payment_status: "received",
    seller_decision: "pending",
    paid_at: "2026-12-04T12:00:00.000Z",
    accept_by: "2026-12-05T12:00:00.000Z",
    seller_decided_at: null,
  });
  assert.equal(order.state, "paid");
  assert.equal(order.sellerDecision, "pending");
  assert.equal(order.paidAt, "2026-12-04T12:00:00.000Z");
  assert.equal(order.acceptBy, "2026-12-05T12:00:00.000Z");
  assert.equal(order.canBuyerCancel, true);
  assert.equal(Object.hasOwn(order, "destination_phone"), false);
});

test("les écrans commande expliquent le délai de 24 h, le remboursement et les avis de rapidité", () => {
  const html = site("index.html");
  const orders = site("orders.js");
  const core = site("orders-core.mjs");
  assert.match(html, /Payée · à accepter/);
  assert.match(html, /Action requise sous 24 heures/);
  assert.match(html, /buyerCancelPaid/);
  assert.match(html, /shop_order_public_stats/);
  assert.match(html, /rate_order_acceptance/);
  assert.match(html, /remboursement intégral/);
  assert.match(orders, /seller_decision,paid_at,accept_by,seller_decided_at/);
  assert.match(core, /accept_by/);
});

test("les statistiques publiques restent agrégées et les remboursements ne sont pas exposés au navigateur", () => {
  const worker = site("_worker.js");
  const html = site("index.html");
  assert.match(html, /shop_order_public_stats/);
  assert.doesNotMatch(html, /private\.kobara_order_refunds|destination_phone/);
  assert.doesNotMatch(worker, /kobara_refund_dispatch_key/);
});

test("la fenêtre d’acceptation démarre après le paiement et bloque les actions après échéance", () => {
  const now = Date.parse("2026-12-04T12:00:00Z");
  const future = "2026-12-05T12:00:00.000Z";
  const expired = "2026-12-04T11:59:59.000Z";

  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: future, now }),
    ["accepted_by_seller", "cancelled"],
  );
  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: expired, now }),
    [],
  );
  assert.deepEqual(
    sellerTransitions({ state: "paid", deliveryMode: "delivery", sellerDecision: "pending", acceptBy: null, now }),
    [],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "pending", acceptBy: future, now }),
    ["cancelled"],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "pending", acceptBy: expired, now }),
    [],
  );
  assert.deepEqual(
    buyerTransitions({ state: "paid", sellerDecision: "accepted", acceptBy: future, now }),
    [],
  );
});

test("la commande normalisée expose le délai et la décision vendeur, sans numéro de remboursement", () => {
  const order = normalizeOrder({
    id: "11111111-1111-4111-8111-111111111111",
    fulfillment_state: "paid",
    status: "confirmed",
    delivery_mode: "delivery",
    buyer_id: "22222222-2222-4222-8222-222222222222",
    shop_id: "33333333-3333-4333-8333-333333333333",
    payment_method: "online",
    payment_status: "received",
    seller_decision: "pending",
    paid_at: "2026-12-04T12:00:00.000Z",
    accept_by: "2026-12-05T12:00:00.000Z",
    seller_decided_at: null,
  });
  assert.equal(order.state, "paid");
  assert.equal(order.sellerDecision, "pending");
  assert.equal(order.paidAt, "2026-12-04T12:00:00.000Z");
  assert.equal(order.acceptBy, "2026-12-05T12:00:00.000Z");
  assert.equal(order.canBuyerCancel, true);
  assert.equal(Object.hasOwn(order, "destination_phone"), false);
});

test("l’interface relie le paiement Kobara, l’acceptation sous 24 h, le remboursement et la note de rapidité", () => {
  const html = site("index.html");
  const orders = site("orders.js");
  const core = site("orders-core.mjs");
  assert.match(html, /Payée · à accepter/);
  assert.match(html, /Action requise sous 24 heures/);
  assert.match(html, /buyerCancelPaid/);
  assert.match(html, /shop_order_public_stats/);
  assert.match(html, /rate_order_acceptance/);
  assert.match(html, /remboursement intégral/);
  assert.match(orders, /seller_decision,paid_at,accept_by,seller_decided_at/);
  assert.match(core, /accept_by/);
});

test("les statistiques de boutique sont publiques uniquement sous forme agrégée", () => {
  const html = site("index.html");
  assert.match(html, /shop_order_public_stats/);
  assert.doesNotMatch(html, /private\.kobara_order_refunds|destination_phone/);
});
