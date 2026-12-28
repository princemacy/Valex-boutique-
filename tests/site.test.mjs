import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { usernameError } from "../site/username-core.mjs";

import {
  AD_SLOT_COUNT,
  VALEX_HOUSE_ADS,
  buildAdDisplay,
  formatCents,
  normalizeAdRows,
} from "../site/ads-core.mjs";

const readSite = (name) => readFileSync(new URL(`../site/${name}`, import.meta.url), "utf8");
const site = (name) => name === "index.html" ? readSite(name) + "\n" + readSite("app.css") : readSite(name);
const repoFile = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const repoExists = (path) => existsSync(new URL(`../${path}`, import.meta.url));

test("la page principale charge ses styles et images depuis des assets statiques", () => {
  const html = readSite("index.html");
  const css = readSite("app.css");
  const sw = readSite("sw.js");
  const headers = readSite("_headers");
  assert.ok(html.includes('href="/app.css?v=20261227-catalog-sort-filter1"'));
  assert.ok(!html.includes("<style>"));
  assert.ok(!html.includes("data:image/webp;base64,"));
  for (const key of ["b_fond", "basket", "r_chaussures", "r_sacs", "r_tech", "r_beaute", "r_maison", "r_bebe", "r_autre"]) {
    assert.ok(html.includes('/img/' + key + '.webp?v=20261222-maincss1'), "image externalisée manquante : " + key);
  }
  assert.ok(css.includes("--pine:#FF6A00"));
  assert.ok(css.includes(".feed__list:has(>.feed__empty)"));
  assert.ok(sw.includes('"/app.css?v=20261227-catalog-sort-filter1"'));
  assert.ok(sw.includes("valex-static-v115"));
  assert.ok(headers.includes("/app.css"));
  assert.ok(headers.includes("max-age=86400"));
  assert.ok(headers.includes("/img/*"));
  assert.ok(headers.includes("max-age=604800"));
});
test("le diagnostic temporaire de démarrage est retiré et le module VAlex Pro est versionné", () => {
  const html = site("index.html");
  const pro = site("valex-pro-public.js");
  assert.ok(html.includes('<script src="/valex-pro-public.js?v=20261224-remove-boot-diag1" defer></script>'));
  assert.doesNotMatch(html, /<script src="\/valex-pro-public\.js" defer><\/script>/);
  assert.doesNotMatch(pro, /va-diag|Toujours sur le logo après 8 s|Supabase joignable : HTTP|service workers :/);
  assert.doesNotMatch(pro, /Diagnostic temporaire de démarrage/);
});

test("une route profonde ne bloque pas l’écran initial et attend la session seulement pour une page privée", () => {
  const html = readSite("index.html");
  const start = html.slice(html.indexOf("async function start(){"), html.indexOf("start().catch"));
  assert.ok(!start.includes("bootDeadline(Promise.all([sessionTask,categoryTask]),20000,'reprise')"),
    "le démarrage ne doit pas attendre simultanément la session et le catalogue");
  assert.match(html, /let SESSION_READY = false;/);
  assert.match(html, /finally\{sessionInFlight=null;SESSION_READY=true;\}/);
  assert.match(html, /const BOOT_PUBLIC_ROUTES = new Set\(/);
  assert.match(html, /needsSession&&!SESSION_READY/);
  assert.match(html, /requiresBootSession&&!SESSION_READY/);
  assert.ok(html.includes("Vérification de votre session…"));
});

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

test("les promotions VAlex restent distinctes des campagnes boutique payantes", () => {
  assert.deepEqual(normalizeAdRows([]), []);
  assert.deepEqual(normalizeAdRows(null), []);
  const display = buildAdDisplay([]);
  assert.equal(VALEX_HOUSE_ADS.length, 4);
  assert.equal(display.house.length, 4);
  assert.equal(display.paid.length, 0);
  assert.equal(display.filled, 0);
  assert.equal(display.total, AD_SLOT_COUNT);
  assert.deepEqual(
    display.house.map((ad) => ad.id),
    ["valex-visibilite", "valex-clients", "valex-promotions", "valex-nouveautes"],
  );
  const html = site("ads.js");
  assert.match(html, /display\.house/);
  assert.match(html, /publicités des boutiques/i);
  assert.match(html, /adrotor/);
  assert.doesNotMatch(html, /adcarousel__dot/);
  assert.match(html, /aria-roledescription/);
  assert.doesNotMatch(html, /adcard__title|adcard__note/);
});

test("la publicité d'accueil montre une seule image pleine largeur qui défile seule, sans points", () => {
  const ads = site("ads.js");
  assert.match(ads, /const AD_DELAY = 6000/);
  assert.match(ads, /\.adrotor>\.adslide\{grid-area:1\/1;width:100%/);
  assert.match(ads, /prefers-reduced-motion/);
  assert.match(ads, /ArrowRight/);
  assert.match(ads, /"h2", "", "Catégories"/);
  assert.doesNotMatch(ads, /adcarousel__dot/);
  assert.doesNotMatch(ads, /node\(doc, "strong"|adcard__title|adcard__note/);
});

test("les quatre visuels officiels existent et sont precaches pour le mobile", () => {
  for (const ad of VALEX_HOUSE_ADS) {
    const path = `site/${ad.imagePath.replace(/^\//, "")}`;
    assert.ok(repoExists(path), `visuel manquant : ${path}`);
    const svg = repoFile(path);
    assert.match(svg, /#FF6A00/);
    assert.match(svg, /#FFFCF7/);
    assert.match(svg, /#111111/);
  }
  const sw = site("sw.js");
  assert.match(sw, /valex-static-v115/);
  assert.match(sw, /20261224-rotor/);
  for (const ad of VALEX_HOUSE_ADS) {
    assert.ok(sw.includes(ad.imagePath), `visuel absent du cache : ${ad.imagePath}`);
  }
});

test("la reservation publicitaire boutique utilise le portefeuille VAlex sans gate Kobara", () => {
  const html = site("index.html");
  const start = html.indexOf("async ads(){");
  const end = html.indexOf("\n  async support(", start);
  assert.ok(start >= 0 && end > start);
  const route = html.slice(start, end);
  assert.match(route, /ad_purchase|createPayment/);
  assert.match(route, /Payer depuis mon portefeuille/);
  assert.doesNotMatch(route, /paymentReady|providerResult|onlineResult/);
  assert.doesNotMatch(route, /Exemples de publicités|ad-preview-grid|promoGallery|promoAds|A\.houseAds/);
  assert.match(route, /Tarifs/);
  assert.match(route, /Mes campagnes/);
  assert.match(route, /sb\.rpc\('my_wallet'\)/);
  assert.match(route, /walletAvailableCents/);
  assert.match(route, /adWalletHint/);
  assert.match(route, /Le contrôle final est toujours effectué par le serveur/);
  assert.match(html, /il vous manque/);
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
  assert.match(pwa, /navigator\.serviceWorker\s*\.register\(SW_URL,\s*\{\s*scope:\s*["']\/["'],\s*updateViaCache:\s*["']none["']/);
  assert.match(pwa, /registration\.update\(\)/);
  assert.doesNotMatch(push, /serviceWorker\.register/);
  assert.doesNotMatch(html, /serviceWorker\.register/);
  assert.match(push, /getRegistration as pwaRegistration/);
});

test("une mise à jour PWA ne recharge pas une session ouverte", () => {
  const pwa = site("pwa.js");
  assert.doesNotMatch(pwa, /window\.location\.reload\s*\(/);
  assert.doesNotMatch(pwa, /controllerchange[\s\S]{0,220}reload/);
});

test("Portefeuille acheteur reste dans le SPA et ne force plus une navigation complète", () => {
  const entry = site("account-wallet.js");
  const wallet = site("buyer-wallet.js");
  assert.match(entry, /buyer-wallet\.html\?embed=1/);
  assert.match(entry, /VALEX_WALLET_CLOSE/);
  assert.match(entry, /VALEX_WALLET_READY/);
  assert.doesNotMatch(entry, /location\.assign\(/);
  assert.match(wallet, /window\.top\.location\.assign\(d\.payment_url\)/);
  assert.match(wallet, /VALEX_WALLET_CLOSE/);
  assert.match(wallet, /VALEX_WALLET_READY/);
});

test("wallet iframe provides retry and direct-page recovery if embed hangs", () => {
  const entry = site("account-wallet.js");
  assert.match(entry, /Le portefeuille met trop de temps à s’ouvrir/);
  assert.match(entry, /12000/);
  assert.match(entry, /frame.addEventListener/);
  assert.match(entry, /Réessayer/);
  assert.match(entry, /location.href = frame.src/);
  assert.match(entry, /Votre solde n’a pas été modifié/);
  assert.match(entry, /armLoadRecovery/);
  assert.match(entry, /clearTimeout\(loadTimer\)/);
});
test("VAlex AI ouvre un panneau intégré sans iframe ni page Studio séparée", () => {
  const agent = site("agent.js");
  const hub = site("ai-hub.js");
  const worker = site("_worker.js");
  const index = site("index.html");
  assert.match(agent, /import ["']\.\/ai-hub\.js(?:\?[^"']*)?["']/);
  assert.match(hub, /vahub-assistant-btn/);
  assert.match(hub, /vahub-history-btn/);
  assert.match(hub, /vahub-settings-btn/);
  assert.match(worker, /destination\.searchParams\.set\("open-ai", "1"\)/);
  assert.match(worker, /Response\.redirect\(destination\.toString\(\), 302\)/);
  assert.doesNotMatch(worker, /VALEX_AI_STUDIO_HTML|studioCSP/);
  assert.doesNotMatch(index, /ai-studio-entry\.js/);
  assert.doesNotMatch(hub, /createElement\(["']iframe["']\)/);
});
test("les vues principales et le portefeuille disposent de breakpoints téléphone/tablette/ordinateur", () => {
  const html = site("index.html");
  const wallet = site("buyer-wallet.html");
  assert.doesNotMatch(html, /maximum-scale=1|user-scalable=no/);
  assert.match(html, /@media\(min-width:1440px\)/);
  assert.match(html, /@media\(max-height:560px\) and \(orientation:landscape\)/);
  assert.match(wallet, /grid-template-areas/);
  assert.match(wallet, /@media\(min-width:1280px\)/);
  assert.match(wallet, /100dvh/);
});

test("les alertes utilisent le push natif du navigateur, sans application ntfy", () => {
  const html = site("index.html");
  const push = site("push.js");
  assert.doesNotMatch(html, /NTFY_APP|ntfy_topic|ntfy_on|application ntfy|io\.heckel\.ntfy/i);
  assert.match(html, /id="pushEnable"/);
  assert.match(html, /id="f_tc"/);
  assert.doesNotMatch(html, /consentPush\.addEventListener/);
  assert.match(html, /Notification\.requestPermission\(\)/);
  assert.match(html, /pushPermission=Notification\.permission/);
  assert.match(html, /async function activatePendingSignupPush\(\)/);
  assert.match(html, /valex_push_after_signup/);
  assert.match(html, /window\.VAlexPush\.enable\(\)/);
  assert.match(html, /push_test/);
  assert.match(push, /Notification\.requestPermission/);
  assert.match(push, /push_subscribe/);
  assert.match(site("sw.js"), /self\.addEventListener\("push"/);
  assert.match(site("sw.js"), /showNotification/);
});

test("le cache hors ligne ne contient aucune donnee Supabase ou privee", () => {
  const sw = site("sw.js");
  const cacheBlock = sw.slice(sw.indexOf("const PRECACHE"), sw.indexOf("];") + 2);
  assert.doesNotMatch(cacheBlock, /supabase/i);
  assert.doesNotMatch(cacheBlock, /rest\/v1|auth\/v1|functions\/v1/i);
  assert.doesNotMatch(cacheBlock, /wallet|commande|order|profil/i);
  assert.ok(!cacheBlock.includes("/messages/"));
  assert.match(sw, /valex-static-v115/);
  assert.doesNotMatch(sw, /valex-static-v57/);
  assert.doesNotMatch(sw, /valex-static-v23/);
  assert.doesNotMatch(sw, /valex-static-v89/);
  assert.doesNotMatch(sw, /valex-static-v7["']/);
  assert.doesNotMatch(sw, /valex-static-v(56|57|58|59|60)/);
  assert.doesNotMatch(sw, /valex-static-v4["\']/);
  assert.doesNotMatch(sw, /valex-static-v3["\']/);
  for (const asset of ["/locale.js", "/account-programs.js", "/account-messaging.css?v=20261224-chat-invite1", "/chat-v2.js?v=20261224-chat-invite1", "/chat-viewport.js?v=20261224-chat-keyboard2", "/pwa.js?v=20261220-install-dismiss1", "/video-upload.js?v=20261222-upload-durable1", "/video-upload.css?v=20261222-upload-mobile-sticky1", "/moncash.svg", "/natcash.svg"]) {
    assert.ok(sw.includes(asset), `asset PWA attendu : ${asset}`);
  }
  assert.match(sw, /request\.mode === "navigate"/);
});

test("les photos publiques approuvées sont mises en cache hors ligne sans exposer les médias privés", () => {
  const sw = site("sw.js");
  assert.ok(sw.includes('const PUBLIC_IMAGE_CACHE = "valex-public-images-v1"'));
  assert.ok(sw.includes('!url.searchParams.has("token")'));
  assert.ok(sw.includes('!request.headers.has("authorization")'));
  assert.ok(sw.includes("PUBLIC_IMAGE_CACHE_LIMIT = 50"));
  assert.ok(sw.includes("PUBLIC_IMAGE_MAX_BYTES = 1000000"));
  assert.ok(sw.includes("A storage quota failure must never prevent the online image from displaying."));
  assert.ok(sw.includes("key !== PUBLIC_IMAGE_CACHE"));
  assert.ok(sw.includes("PUBLIC_MEDIA_PATH.test(url.pathname)"));
  assert.ok(sw.indexOf("url.origin === PUBLIC_MEDIA_ORIGIN") < sw.indexOf("if (url.origin !== self.location.origin) return;"));
  assert.doesNotMatch(sw, /media-staging|video-staging|product-videos/);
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
  assert.match(html, /async function syncGoogleProfile/);
  assert.match(html, /m\.avatar_url\|\|m\.picture/);
  assert.match(html, /id="googleFinishCard"/);
  assert.match(html, /id="googleFinishSave"/);
  assert.match(html, /Complétez ces informations pour activer votre compte VAlex/);
  assert.match(html, /id="gfAge"/);
  assert.match(html, /age<18/);
  assert.match(html, /id="gfPw"/);
  assert.match(html, /valex_password_set:true/);
  assert.ok(html.includes(String.raw`if(!/^\d{8}$/.test(phone))`));
  assert.ok(!html.includes(String.raw`if(!/^\\d{8}$/.test(phone))`));
  assert.ok(html.includes(String.raw`/\d/.test(pw)`));
  assert.ok(!html.includes(String.raw`/\\d/.test(pw)`));
  assert.doesNotMatch(html, /id="fiP"|id="fiD"/);
  const gis = html.slice(html.indexOf("async function gisSignIn"), html.indexOf("async function mountGis"));
  assert.doesNotMatch(gis, /password|mot de passe/i);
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
    assert.ok(text.includes("frame-src 'self' https://accounts.google.com"), `${name} n'autorise pas le cadre Google`);
    assert.ok(text.includes("frame-ancestors 'none'"), `${name} n'a plus frame-ancestors`);
  }
});

test("les documents juridiques ne sont plus intégrés à la SPA et ouvrent les sous-domaines", () => {
  const html = site("index.html");
  assert.doesNotMatch(html, /Ce que nous collectons|Votre âge n'est jamais public|const LEGAL=|function legalIndex\(/);
  assert.doesNotMatch(html, /V\.legal|legal\(kind\)\s*\{/);
  assert.match(html, /function redirectLegalRoute\(kind\)/);
  assert.match(html, /'confidentialite':\(\)=>redirectLegalRoute\('confidentialite'\)/);
  assert.match(html, /'conditions':\(\)=>redirectLegalRoute\('conditions'\)/);
  assert.match(html, /'aide':\(\)=>redirectLegalRoute\('aide'\)/);
  assert.match(html, /'legal':\(\)=>redirectLegalRoute\(a\|\|'conditions'\)/);
  for (const host of ["confidentialite","conditions","vendeurs","achats","securite","cookies","apropos","aide"]) {
    assert.ok(html.includes(host + ".valexboutique.store"), "sous-domaine absent : " + host);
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
  assert.match(html, /Aucune vidéo pour le moment/);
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
  assert.ok(html.includes('V.chat=async function(cid)'));
  assert.ok(html.includes('id="mIn"'));
});

test("le Worker ne crée plus de couche squelette superposée au site", () => {
  const worker = site("_worker.js");
  assert.match(worker, /clearLegacySkeletonOverlay/);
  assert.match(worker, /va-skeleton-overlay/);
  assert.doesNotMatch(worker, /initVaSkeletonsV2/);
  assert.doesNotMatch(worker, /document\.body\.appendChild\(overlay\)/);
});

test("les publicités utilisent des images accessibles sans légendes visibles", () => {
  const js = site("ads.js");
  assert.match(js, /element\.textContent = text/);
  assert.match(js, /card\.setAttribute\("aria-label", label\)/);
  assert.match(js, /String\(ad\.title/);
  assert.match(js, /ad\.shopName/);
  assert.doesNotMatch(js, /adcard__title|adcard__note/);
  assert.doesNotMatch(js, /\.innerHTML\s*=/);
  assert.doesNotMatch(js, /insertAdjacentHTML|outerHTML\s*=/);
});

test("les erreurs utilisateur sont masquées puis affichées dans une alerte rouge", () => {
  const html = site("index.html");
  assert.match(html, /const id='VX-'/);
  assert.match(html, /\[masque\]/);
  assert.match(html, /toast\(displayMsg\+' Code '\+id\+'\.',\s*'error'\)/);
  assert.doesNotMatch(html, /toast\(raw\)/);
});


test("les erreurs du site et du portefeuille utilisent des alertes rouges contextuelles", () => {
  const html = site("index.html");
  const css = site("app.css");
  const walletHtml = site("buyer-wallet.html");
  const walletJs = site("buyer-wallet.js");

  assert.match(html, /role="status" aria-live="polite" aria-atomic="true"/);
  assert.match(html, /function toastKind\(message,requested\)/);
  assert.match(html, /toast\(displayMsg\+' Code '\+id\+'\.',\s*'error'\)/);
  assert.match(css, /\.toast--error\{[^}]*background:#FFF1EF/s);
  assert.match(css, /\.toast--success\{[^}]*background:#EDF8F1/s);
  assert.doesNotMatch(css, /\.toast\{[^}]*background:var\(--ink\)/s);
  assert.match(walletHtml, /toast--info/);
  assert.match(walletHtml, /aria-live="polite" aria-atomic="true"/);
  assert.match(walletHtml, /\.toast\.toast--error\{[^}]*background:#FFF1EF/s);
  assert.match(walletJs, /function toastKind\(message,requested\)/);
  assert.match(walletJs, /e\.setAttribute\('role',type==='error'\?'alert':'status'\)/);
  assert.match(walletJs, /e\.classList\.add\('toast--'\+type\)/);
});

test("le kreyòl reste la langue initiale sans bouton visible de changement de langue", () => {
  const html = site("index.html");
  const locale = site("locale.js");
  const sw = site("sw.js");
  const worker = site("_worker.js");
  assert.match(html, /src=["']\/locale\.js\?v=20261226-product-creole1["']/);
  assert.match(locale, /let language = "ht"/);
  assert.doesNotMatch(locale, /valex-language-toggle|valex-lang-toggle|ensureLanguageControl|updateLanguageControl/);
  assert.match(locale, /function setLanguage\(value\)/);
  assert.match(locale, /translateRoot\(document\.body\)/);
  assert.match(locale, /language:\s*language/);
  assert.match(sw, /valex-static-v115/);
  assert.match(sw, /locale\.js\?v=20261226-product-creole1/);
  assert.match(worker, /valex-static-v115/);
  assert.match(worker, /locale\.js\?v=20261226-product-creole1/);
});

test("le compte met en avant le programme Ambassadeur et masque l’ancien accès partenariats", () => {
  const html = site("index.html");
  const programs = site("account-programs.js");
  assert.match(html, /src="\/account-programs\.js(?:\?[^"]*)?"/);
  assert.ok(programs.includes('const menu = host.querySelector(".lcard")'));
  assert.ok(programs.includes('ambassadorLink.id = "valex-ambassador-link"'));
  assert.ok(programs.includes('routeLink("#/programme-ambassadeur", "Espace Ambassadeur"'));
  assert.ok(programs.includes('^#\\/(?:programme-ambassadeur|espace-partenaires)'));
  assert.doesNotMatch(programs, /Partenariats & influence/);
  assert.doesNotMatch(programs, /valex-partner-dashboard-link/);
  assert.ok(!programs.includes("Programmes VAlex"));
  assert.ok(!programs.includes("lcard enter valex-programs"));
});


test("le checkout public paie depuis le portefeuille, sans prestataire ni vieux endpoint", () => {
  const html = site("index.html");
  const start = html.indexOf("V.checkout = async function");
  const end = html.indexOf("V.paymentReturn = async function", start);
  const ui = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.match(ui, /sb\.rpc\("wallet_checkout"/);
  assert.match(ui, /my_buyer_wallet/);
  assert.match(ui, /checkout_place_order_group_v2/);
   assert.match(ui, /p_method: "natcash"/);
   assert.doesNotMatch(ui, /functions\.invoke\(paymentFunction/);
  assert.ok(!/functions\.invoke\(paymentFunction/.test(ui), "la caisse n'ouvre plus de session externe");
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


test("les anciennes exigences rouges ne bloquent plus la publication frontend", () => {
  const html = site("index.html");
  assert.ok(!html.includes("const SETUP="));
  assert.ok(!html.includes("shopMissing"));
  assert.ok(!html.includes("Obligatoire avant de publier"));
  assert.ok(!html.includes("cases rouges du tableau de bord"));
  const migration = repoFile("supabase/migrations/20261205123000_social_profiles_private_message_attachments.sql");
  assert.ok(migration.includes("CREATE OR REPLACE FUNCTION public.shop_missing"));
  assert.ok(migration.includes("RETURN '[]'::jsonb"));
});


test("la route accueil preserve le script principal, applique le patch vendeur et retire les modules reinjectes", () => {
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
  assert.ok(home.includes("checkoutScriptHandler()"));
  assert.equal(home.includes("homepageFeatureScriptHandler()"), false);

  const injectStart = worker.indexOf("function inject(");
  const injectEnd = worker.indexOf("async function homeMeta", injectStart);
  const inject = worker.slice(injectStart, injectEnd);
  assert.ok(inject.includes("checkoutScriptHandler()"));
});


test("le script service worker est toujours revalide par le navigateur", () => {
  const headers = site("_headers");
  const swRule = headers.split("/sw.js")[1]?.split("\n\n")[0] || "";
  assert.match(swRule, /Cache-Control: no-cache, must-revalidate/i);
});


test("VAlex Pro est une route publique et ne passe plus par le contrôle vendeur", () => {
  const html = site("index.html");
  const vendorStart = html.indexOf("const VENDOR=");
  const vendorEnd = html.indexOf(";", vendorStart);
  assert.ok(vendorStart >= 0 && vendorEnd > vendorStart);
  assert.doesNotMatch(html.slice(vendorStart, vendorEnd), /abonnement/);
  assert.match(html, /'abonnement':\(\)=>\{topbar\('public'\);\}/);
  assert.match(html, /'abonnement':\['VAlex Pro \| VAlex Boutique'/);

  assert.doesNotMatch(html, /async plan\s*\(/);
  assert.doesNotMatch(html, /V\.plan\s*\(/);

  const catalog = site("valex-pro-public.js");
  assert.match(html, /src="\/valex-pro-public\.js\?v=20261224-remove-boot-diag1" defer/);
  assert.match(catalog, /location\.hash\.split\("\?"\)\[0\]!=="#\/abonnement"/);
  assert.match(catalog, /Sélectionner une offre ne déclenche aucun paiement/);
});

test("la politique CSP ne conserve plus l'empreinte de l'ancien script principal", () => {
  const obsolete = "sha256-Nto3IZGi57E26o1UCStO/XPmYf3onFNzirQWKW/xYf4=";
  for (const name of ["_headers", "_worker.js"]) {
    assert.equal(site(name).includes(obsolete), false, name + " conserve une empreinte obsolète");
  }
});


test("la création d'un produit a son propre titre de page", () => {
  const html = site("index.html");
  assert.match(html, /'produits\/nouveau':\['Nouveau produit \| VAlex Boutique'/);
  assert.match(html, /pageMeta\(h\.split\('\?'\)\[0\]\)/);
});

test("le bandeau obsolète Avant-première est désactivé en production", () => {
  const html = site("index.html");
  assert.match(html, /const BETA=false/);
});

test("le catalogue qui répond après le délai efface l'alerte et réactive la fiche", () => {
  const html = site("index.html");
  const start = html.indexOf("async function loadCategories(force){");
  const end = html.indexOf("const subsOf=", start);
  assert.ok(start >= 0 && end > start);
  const loader = html.slice(start, end);
  assert.match(loader, /NET_OK=S\.rayons\.length>0/);
  assert.match(loader, /bar\.dataset\.state==='catalog-error'/);
  assert.match(loader, /APP_READY&&\$\('#retryProductCatalog'\)\) route\(\)/);
  assert.match(html, /catalog\?\x27retryCatalog\x27:\x27retrySession\x27/);
});

test("le formulaire produit ne lit pas une catégorie absente", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  assert.ok(start >= 0 && end > start);
  const form = html.slice(start, end);
  assert.match(form, /!Array\.isArray\(S\.rayons\)\|\|!S\.rayons\.length/);
  assert.match(form, /id="retryProductCatalog"/);
});

test("le retour OAuth expiré ne contamine pas la route après connexion", () => {
  const html = site("index.html");
  assert.match(html, /oauthParams\.get\('error_code'\)==='bad_oauth_state'/);
  assert.match(html, /history\.replaceState\(null,'',location\.pathname\+\(location\.hash\|\|'#\/'\)\)/);
});

test("la fiche produit dispose des libellés kreyòl nécessaires", () => {
  const locale = site("locale.js");
  for (const key of ["Nouveau produit", "Nom du produit", "Variantes et stock", "Garder en brouillon", "Livraison de cet article"]) {
    assert.ok(locale.includes(JSON.stringify(key)), `traduction manquante : ${key}`);
  }
});

test("le formulaire produit utilise le paiement central VAlex sans numéro personnel vendeur", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  assert.ok(start >= 0 && end > start);
  const form = html.slice(start, end);
  assert.match(form, /payModeHTML\(\)/);
  assert.match(html, /Paiement centralisé VAlex/);
  assert.doesNotMatch(form, /pmode|pNum|pNet|shop_payment|MonCash ou NatCash \(8 chiffres\)/);
  assert.match(html, /pay_mode:\s*null,\s*cod_ok:\s*false/);
});


test("les photos de variantes utilisent un sélecteur unique et gardent la cible pendant l'import", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const css = site("app.css");
  assert.match(html, /function bindVariantPhotoManager\(\)/);
  assert.match(html, /id="vxVariantPhotoTarget"/);
  assert.match(html, /id="vxVariantPhotoInput"/);
  assert.match(html, /targetKey=String\(select\.value\|\|''\)/);
  assert.match(html, /variant_id:targetKey/);
  assert.match(html, /assigned\.startsWith\('new:'\)/);
  assert.match(html, /d\.vars\[Number\(assigned\.slice\(4\)\)\]/);
  assert.match(html, /VAlex limite un produit à 8 photos/);
  assert.doesNotMatch(worker, /data-vx-remove-variant-photo=/);
  assert.match(css, /\.vx-variant-photo-manager__controls/);
});

test("les options de variantes restent neutres avant la classification automatique", () => {
  const worker = site("_worker.js");
  assert.ok(worker.includes("window.__VALEX_PRODUCT_CLASSIFY_ALLOWED&&!window.__VALEX_PRODUCT_AUTO_CATEGORY"));
  assert.ok(worker.includes("fields:[],sizes:SIZES"));
  assert.ok(worker.includes("Taille / modèle"));
  assert.ok(worker.includes("Taille unique") && worker.includes("colorOptions:palette"));
});
test("la publication relie les photos aux variantes exactes", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  const form = html.slice(start, end);
  assert.match(form, /variant_id:i\.variant_id\|\|null/);
  assert.match(form, /data-vi=/);
  assert.match(form, /variant_id:variantId/);
  assert.match(html, /images\.filter\(x=>x\.variant_id===sel\.id\)/);
  assert.doesNotMatch(html, /if\(!im\.length\)im=images/);
  assert.match(html, /sel=nv;media=mediaFor\(\);cur=0;render\(\)/);
  assert.doesNotMatch(form, /pColFor|id="pCol"|id="pMax"/);
});

test("la description doit être renseignée et l'IA la rédige en kreyòl", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  const form = html.slice(start, end);
  assert.match(form, /Description en créole haïtien/);
  assert.match(form, /id="pD" required/);
  assert.match(form, /callAI\('describe',[\s\S]*language:'ht'/);
  assert.match(form, /!String\(d\.description\|\|''\)\.trim\(\)/);
});

test("la page principale de l’application exécute le transformateur du formulaire vendeur", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("async function homeMeta(res, origin)");
  const end = worker.indexOf("async function publicPageMeta", start);
  assert.ok(start >= 0 && end > start, "homeMeta doit être présent avant publicPageMeta");
  const home = worker.slice(start, end);
  assert.ok(home.includes('.on("script", checkoutScriptHandler())'));
  assert.ok(!home.includes('.on("script", homepageFeatureScriptHandler())'));
  assert.ok(worker.includes("function checkoutScriptHandler()"));
  assert.ok(worker.includes("function patchProductPublishingUX(source)"));
});

test("le commentaire historique ne bloque pas l’injection du formulaire vendeur", () => {
  const worker = site("_worker.js");
  const html = site("index.html");
  assert.ok(html.includes("/* VALEX_PRODUCT_PUBLISHING_UX */"));
  assert.ok(!html.includes("window.__VALEX_PRODUCT_PUBLISHING_UX=true;"));
  assert.ok(worker.includes('source.includes("window.__VALEX_PRODUCT_PUBLISHING_UX=true;")'));
  assert.ok(!worker.includes("vx-publish-guide"));
  assert.ok(!worker.includes("vx-variant-help"));
  assert.ok(!worker.includes("vx-photo-help"));
  assert.ok(!worker.includes("vx-photo-ai"));
  assert.ok(!worker.includes("vx-ai-classify"));
  assert.ok(worker.includes("vx-auto-category"));
  assert.ok(worker.includes("classify_product"));
});


test("la rédaction IA de la description produit n’est pas affichée en double", () => {
  const html = site("index.html");
  assert.ok(html.includes('id="pDescAI"'), "le bouton intégré en kreyòl doit rester présent");
  assert.ok(html.includes("if($('#pDescAI'))return;"), "le bouton IA global doit laisser la place au bouton ciblé");
});

test("les filtres publics priorisent le public Enfant et respectent les sous-rayons genrés", () => {
  const html = site("index.html");
  assert.match(html, /const isChildAudienceProduct=p=>/);
  assert.match(html, /p\.audience==='enfant'\|\|p\.kid_gender!=null\|\|p\.age_group!=null\|\|p\.rayon_slug==='bebe'/);
  assert.match(html, /const publicAudienceForCatalog=p=>/);
  assert.match(html, /FEMALE_AUDIENCE_CATEGORY_SLUGS/);
  assert.match(html, /MALE_AUDIENCE_CATEGORY_SLUGS/);
  assert.match(html, /femme:p=>\{const audience=publicAudienceForCatalog\(p\);return audience==='femme'\|\|audience==='mixte';\}/);
  assert.match(html, /homme:p=>\{const audience=publicAudienceForCatalog\(p\);return audience==='homme'\|\|audience==='mixte';\}/);
  assert.match(html, /enfant:p=>isChildAudienceProduct\(p\)/);
  assert.match(html, /isChildAudienceProduct\(p\)\&\&\(p\.kid_gender===g\|\|p\.kid_gender==='mixte'\)/);
});

test("le formulaire vendeur harmonise le public avec le rayon et bloque une incohérence avant sauvegarde", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  const form = html.slice(start, end);
  assert.match(form, /const expectedAudienceForCategory=\(\)=>/);
  assert.match(form, /function applyExpectedAudience\(\)/);
  assert.match(form, /function audienceValidationError\(status\)/);
  assert.match(form, /Ce sous-rayon est réservé au public/);
  assert.match(form, /Sélectionnez le public cible avant de publier un vêtement ou une chaussure/);
  assert.match(form, /applyExpectedAudience\(\);\s*const audienceProblem=audienceValidationError\(status\)/);
  assert.match(form, /id="audienceHint"/);
  assert.match(form, /d\.audience==='enfant'\&\&\$\('#pAge'\)/);
});

test("la migration SQL verrouille les marqueurs enfants et le public des sous-rayons genrés", () => {
  const migration = repoFile("supabase/migrations/20261219193000_product_audience_consistency.sql");
  assert.match(migration, /products_normalize_audience/);
  assert.match(migration, /normalize_product_audience\(\)/);
  assert.match(migration, /mode-hauts-femme/);
  assert.match(migration, /mode-hauts-homme/);
  assert.match(migration, /chaussures-femme/);
  assert.match(migration, /chaussures-homme/);
  assert.match(migration, /audience IS NOT DISTINCT FROM 'enfant'/);
  assert.match(migration, /status::text = 'published'/);
  assert.match(migration, /products_child_metadata_requires_enfant/);
});

test("les métadonnées de composition et de livraison sont gérées par le Worker et visibles côté acheteur", () => {
  const worker = site("_worker.js");
  assert.match(worker, /patchProductPublishingUX/);
  assert.match(worker, /piece_mode:/);
  assert.match(worker, /included_pieces:/);
  assert.match(worker, /delivery_scope:/);
  assert.match(worker, /delivery_departments:/);
  assert.match(worker, /Ce que vous recevrez/);
  assert.match(worker, /Départements où la livraison est possible/);
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  const form = html.slice(start, end);
  assert.doesNotMatch(form, /pPieceMode|pIncludedPieces|pLimitDepartments|pDeliveryDepartments/);
  assert.doesNotMatch(form, /pMax|pColFor|id="pCol"/);
});

test("les cartes publiques et la fiche acheteur affichent les nouvelles métadonnées du produit", () => {
  const worker = site("_worker.js");
  for (const token of [
    "publicCatalogRuntime",
    "vx-public-product-meta",
    "vx-buyer-product-facts",
    "audienceText",
    "ageText",
    "Public concerné",
    "Tranche d’âge",
    "Occasions",
    "Grande taille",
    "Zones de livraison limitées",
    "Ensemble · "
  ]) {
    assert.ok(worker.includes(token), "affichage public manquant : " + token);
  }
  assert.ok(worker.includes("pc-t"), "les métadonnées doivent être rattachées au titre de la carte produit");
});

test("le classement produit est automatique et n'affiche plus l'atelier IA au vendeur", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const runtime = ");
  const quote = worker.indexOf('"', start);
  const end = worker.indexOf(" + publicCatalogRuntime;", quote);
  assert.ok(start >= 0 && quote > start && end > quote);
  const runtime = JSON.parse(worker.slice(quote, end));
  assert.match(runtime, /runAutoProductClassification/);
  assert.match(runtime, /callAI\("classify_product"/);
  assert.match(runtime, /Catégorie déterminée automatiquement après la photo/);
  assert.doesNotMatch(runtime, /vx-photo-ai|vx-ai-review|vx-ai-classify|Atelier photo IA/);
});

test("la classification automatique analyse photo, catalogue et sous-catégories actives", () => {
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  const worker = site("_worker.js");
  assert.match(edge, /const taxonomy/);
  assert.match(edge, /category_id_guess/);
  assert.match(edge, /audience_guess/);
  assert.match(edge, /Ne confonds jamais un article enfant porté par un adulte/);
  assert.match(edge, /leafCategories/);
  assert.match(edge, /\.eq\("is_active", true\)/);
  assert.match(edge, /autre-divers/);
  assert.match(worker, /runAutoProductClassification/);
  assert.match(worker, /applyAutoProductCategory/);
  assert.doesNotMatch(worker, /runAIClassify/);
});

test("la catégorie et le public sont appliqués sans étape de confirmation manuelle", () => {
  const worker = site("_worker.js");
  assert.match(worker, /window\.__VALEX_PRODUCT_AUTO_CATEGORY/);
  assert.match(worker, /applyAutoProductCategory/);
  assert.match(worker, /category_id:categoryId/);
  assert.doesNotMatch(worker, /Appliquer les propositions|Aucune catégorie ni aucun public ne sera modifié sans votre confirmation|runAIClassify/);
});

test("la page Paiement vendeur n'expose plus de numéros de paiement personnels", () => {
  const html = site("index.html");
  const start = html.indexOf("  async payment(){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  assert.ok(start >= 0 && end > start);
  const view = html.slice(start, end);
  assert.match(view, /payment_providers/);
  assert.match(view, /mode==='live'/);
  assert.match(view, /Checkout central indisponible/);
  assert.doesNotMatch(view, /shop_payment|Numéro MonCash|Numéro NatCash|cash_on_delivery/);
});

test("la traduction kreyòl couvre les onglets, champs et options de la fiche produit", () => {
  const locale = site("locale.js");
  for (const key of ["L'article", "Variantes et stock", "Photos", "Code-barres", "Sous-rayon", "Prix en GDS", "Femme", "Homme", "Choisir…"]) {
    assert.ok(locale.includes(JSON.stringify(key)), `traduction manquante : ${key}`);
  }
  assert.doesNotMatch(locale, /script,style,noscript,textarea,input,select,option/);
});

test("les informations de paiement restent vérifiées et le nouvel assistant ne contient pas de conseil de paiement codé en dur", () => {
  const faq = site("faq.html");
  const hub = site("ai-hub.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  assert.match(faq, /NatCash ou avec le solde disponible de votre Carte VAlex/);
  assert.match(faq, /recharger votre Carte VAlex, utilisez une carte bancaire, notamment Mastercard/);
  assert.match(faq, /Les retraits utilisent le moyen permanent enregistré/);
  assert.doesNotMatch(faq, /Tranzak/i);
  assert.match(faq, /statut « Payé » apparaît dans votre compte VAlex/);
  assert.match(faq, /gratuites jusqu'au 31 décembre 2026 inclus/);
  assert.ok(faq.includes("https://apropos.valexboutique.store/#gratuite"));
  assert.doesNotMatch(faq, /paiement VAlex via MonCash est activé en production|NatCash n'est pas proposé/);
  for (const jargon of ["webhook", "côté serveur", "America/Port-au-Prince", "registre comptable distinct", "QG", "depuis l'API"]) {
    assert.equal(faq.includes(jargon), false, "terme technique encore présent : " + jargon);
  }
  assert.match(faq, /N'effectuez aucun transfert direct au numéro personnel d'un vendeur/);
  assert.match(faq, /Les frais VALEX documentés sont de 3 % sur une recharge/);
  assert.doesNotMatch(faq, /service\.\./);
  assert.doesNotMatch(faq, /Ne transférez pas d/);
  assert.doesNotMatch(faq, /Kobara/i);
  assert.doesNotMatch(hub, /Kobara|MonCash|Utilisez le paiement direct au vendeur/i);
  assert.match(edge, /faits de configuration en direct/);
  assert.match(edge, /online_pay/);
  assert.match(edge, /ne demande pas au client d'envoyer de l'argent hors de l'application/);
});
test("les pages publiques n'annoncent plus le paiement à la livraison", () => {
  const manifest = repoFile("site/manifest.json");
  const html = site("index.html");
  const about = site("infos/apropos.html");
  assert.match(manifest, /paiement centralisé VAlex/);
  assert.doesNotMatch(manifest, /paiement à la livraison/i);
  assert.match(html, /Paiement centralisé VAlex/);
  assert.doesNotMatch(html, /paiement à la livraison/i);
  assert.doesNotMatch(html, /le client vous paie directement/);
  assert.match(html, /paiement centralisé VAlex, avec le moyen affiché au checkout/);
  assert.doesNotMatch(html, /Commandez et payez à la livraison/);
  assert.match(html, /Boutique approuvée/);
  assert.doesNotMatch(html, /Boutique validée/);
  assert.match(html, /modalités de paiement et de livraison affichées avant de commander/);
  assert.match(about, /https:\/\/apropos\.valexboutique\.store\//);
  assert.doesNotMatch(about, /paiement à la livraison/i);
});

test("le Worker tolère un bandeau beta déjà désactivé dans index.html", () => {
  const worker = site("_worker.js");
  assert.match(worker, /if\(source\.includes\("const BETA=true;"\)\)/);
  assert.match(worker, /else if\(!source\.includes\("const BETA=false;"\)\)/);
});

test("le contrôle pré-publication vérifie tous les scripts inline", () => {
  const check = repoFile("scripts/check-site.mjs");
  assert.match(check, /Tous les scripts inline/);
  assert.match(check, /inlineBlocks/);
  assert.match(check, /node --check|\["--check", jsFile\]/);
});


test("le profil public est limité et la navigation ouvre les messages", () => {
  const html = site("index.html");
  assert.ok(html.includes("'profil':()=>V.profile(a)"));
  assert.ok(html.includes("public_profile"));
  assert.ok(html.includes("'messages':()=>{sessionStorage.setItem('valex_inb','msg')"));
  assert.ok(html.includes("href='#/profil/me'"));
  assert.ok(!html.includes("Obligatoire avant de publier"));
  assert.ok(!html.includes("cases rouges du tableau de bord"));
});

test("la messagerie propose une nouvelle conversation et des photos", () => {
  const html = site("index.html");
  assert.ok(html.includes("messages/nouveau"));
  assert.ok(html.includes("open_conversation"));
  assert.ok(html.includes("message-attachments"));
  assert.ok(html.includes("attachment_path"));
  assert.ok(html.includes("createSignedUrl(m.attachment_path,86400)"));
  assert.ok(!html.includes("VAlex ne les lit pas"));
  const css = site("account-messaging.css");
  assert.ok(css.includes("--va-chat-height"));
  assert.ok(css.includes("position:fixed;top:var(--va-chat-offset-top"));
  assert.ok(css.includes("border:0!important;outline:0!important;box-shadow:none!important"));
  assert.ok(html.includes('src="/chat-viewport.js?v=20261224-chat-keyboard2"'));
  assert.ok(css.includes("body.inchat #tabbar"));
});

test("le logo de marque n'est plus injecté dans les en-têtes internes", () => {
  const html = site("index.html");
  assert.ok(!html.includes("if(!t.querySelector('.brand__ic'))"));
  assert.ok(!html.includes("topbar__brand-icon"));
  assert.ok(html.includes('brand--wordmark'));
});

test("la section Ambassadeur est une ligne normale et aucun raccourci Worker n'est dupliqué", () => {
  const programs = site("account-programs.js");
  assert.ok(programs.includes('ambassadorLink.id = "valex-ambassador-link"'));
  assert.ok(programs.includes('const menu = host.querySelector(".lcard")'));
  assert.doesNotMatch(programs, /valex-partner-dashboard-link/);
  assert.ok(!programs.includes("Programmes VAlex"));
  assert.ok(!programs.includes("valex-programs__heading"));
  const worker = site("_worker.js");
  assert.ok(!worker.includes('Programme VAlex</strong><span style="display:flex;gap:8px;flex-wrap:wrap"><a href="#/programme-influenceur"'));
});


test("la messagerie prend en charge les notes vocales et la visionneuse photo", () => {
  const html = site("index.html");
  const css = site("account-messaging.css");
  const migration = repoFile("supabase/migrations/20261211175311_private_message_audio_attachments.sql");
  assert.ok(html.includes('id="mRecord"'));
  assert.ok(html.includes("MediaRecorder"));
  assert.ok(html.includes("msg-image-open"));
  assert.ok(html.includes("va-image-viewer"));
  assert.ok(html.includes("msg-audio"));
  assert.ok(css.includes(".va-image-viewer.open"));
  assert.ok(css.includes("max-height:88px"));
  assert.ok(migration.includes("'audio/webm'"));
  assert.ok(migration.includes("message_attachments_upload_sender"));
});

test("la migration protège les profils et les photos de conversation", () => {
  const migration = repoFile("supabase/migrations/20261205123000_social_profiles_private_message_attachments.sql");
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.public_profile(text) FROM PUBLIC"));
  assert.ok(migration.includes("CREATE POLICY follows_insert_buyer_only"));
  assert.ok(migration.includes("CREATE POLICY message_attachments_read_participants"));
  assert.ok(migration.includes("public.in_conversation"));
  assert.ok(migration.includes("5242880"));
  assert.ok(migration.includes("RETURN '[]'::jsonb"));
});


test("les RPC de nom d'utilisateur utilisent les arguments et réponses de la base", () => {
  const html = site("index.html");
  const calls = [...html.matchAll(/sb[.]rpc[(]['"](set_username|username_available)['"],[{]([^}]*)[}][)]/g)];
  assert.equal(calls.length, 5);
  assert.ok(calls.every((call) => call[2].includes("p_name:")));
  assert.doesNotMatch(html, /sb[.]rpc[(]['"](set_username|username_available)['"],[{]p_username:/);
  assert.ok(html.includes("available&&available.available===false"));
  assert.ok(html.includes("data&&data.available===false"));
});


test("le nom boutique est autorisé comme suffixe sans libérer le pseudo réservé exact", () => {
  assert.equal(usernameError("dave.boutique"), "");
  assert.equal(usernameError("dave_boutique"), "");
  assert.equal(usernameError("boutique"), "Ce nom est réservé.");
  assert.match(usernameError("dave..boutique"), /sans séparateur au début, à la fin ni en double/);
  const html = site("index.html");
  assert.ok(html.includes("UN_RESERVED.has(x)&&!(x==='boutique'&&v!=='boutique')"));
});

test("le compte conserve le formulaire Google natif sans formulaire Worker en doublon", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  assert.match(html, /id="googleFinishCard"/);
  assert.match(html, /id="googleFinishSave"/);
  assert.doesNotMatch(worker, /iv-google-onboard|Finaliser votre inscription/);
  const start = html.indexOf("function showShopAccountGateNotice()");
  const end = html.indexOf("function refreshShopAccountGateAfterCompletion()", start);
  assert.ok(start >= 0 && end > start);
  const gate = html.slice(start, end);
  assert.doesNotMatch(gate, /Finaliser mon compte/);
  assert.match(gate, /state\.kind==='profile'/);
});


test("la validation des photos de conversation accepte les extensions JPEG, PNG et WebP", () => {
  const migration = repoFile("supabase/migrations/20261205190000_private_message_attachment_path_validation_fix.sql");
  assert.ok(migration.includes("[.](jpg|jpeg|png|webp)$"));
  assert.ok(migration.includes("'[.](jpg|jpeg)$'"));
  assert.ok(migration.includes("'[.]png$'"));
  assert.ok(migration.includes("'[.]webp$'"));
  assert.ok(!migration.includes("\\\\.(jpg|jpeg|png|webp)$"));
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.in_conversation(uuid) FROM PUBLIC, anon"));
  assert.ok(migration.includes("VOLATILE"));
});


test("le cinquième onglet ouvre le compte et regroupe les routes du profil", () => {
  const html = site("index.html");
  const start = html.indexOf("function paintTabbar()");
  const end = html.indexOf("function topbar(", start);
  assert.ok(start >= 0 && end > start);
  const tabbar = html.slice(start, end);
  assert.ok(tabbar.includes("name:'compte',label:'Kont',href:'#/compte'"));
  assert.ok(tabbar.includes("accountRoutes=['compte','profil','mes-commandes'"));
  assert.ok(tabbar.includes("active:accountRoutes.includes(seg)"));
});

test("le vendeur peut ouvrir son profil depuis le menu et revenir à son espace", () => {
  const html = site("index.html");
  assert.ok(html.includes("href=\"#/profil/me\">'+ico('user')+'Mon profil"));
  assert.ok(html.includes("href=\"#/tableau-de-bord\">Ouvrir mon espace vendeur"));
  assert.ok(html.includes("href=\"#/compte\">Paramètres et activités du compte"));
});


test("le panneau IA intégré retire les anciens raccourcis de messagerie sans supprimer la messagerie du site", () => {
  const agent = site("agent.js");
  const hub = site("ai-hub.js");
  const html = site("index.html");
  assert.match(agent, /import ["']\.\/ai-hub\.js(?:\?[^"']*)?["']/);
  assert.doesNotMatch(hub, /agentSellerMessages|Suivre ma commande|Mes conversations avec les vendeurs/);
  assert.ok(hub.includes('id="vahub-history-btn"'));
  assert.ok(hub.includes("renderHistory"));
  assert.ok(html.includes('href="#/messages">Mes conversations avec les vendeurs'));
});
test("le transfert vers un agent humain conserve le fil IA enregistré", () => {
  const hub = site("ai-hub.js");
  const start = hub.indexOf("async function transferToHuman()");
  const end = hub.indexOf("\n  function renderAssistantPicker()", start);
  assert.ok(start >= 0 && end > start);
  const handler = hub.slice(start, end);
  assert.ok(handler.includes("state.messages.slice(-60)"));
  assert.ok(handler.includes("support.saveAITranscript(ticketId, transcript, \"fr\")"));
  assert.ok(handler.includes("state.ticketId = ticketId"));
  assert.ok(!handler.includes("state.messages = []"));
});
test("les compteurs sociaux sont consolidés dans le profil du compte", () => {
  const html = site("index.html");
  assert.ok(html.includes("followersCount"));
  assert.ok(html.includes("followingCount"));
  assert.ok(html.includes('class="profile-counts"'));
  assert.ok(html.includes("Acheteur · Boutique liée"));
  assert.ok(html.includes("href:'#/messages'"));
  assert.ok(html.includes("active:seg==='messages'||seg==='notifications'"));
  assert.ok(!html.includes("Boutiques suivies</span></a></div>"));
});

test("le programme Ambassadeur reste l’unique programme mis en avant dans le menu Compte", () => {
  const program = site("account-programs.js");
  assert.ok(program.includes('const menu = host.querySelector(".lcard")'));
  assert.ok(program.includes('ambassadorLink.id = "valex-ambassador-link"'));
  assert.doesNotMatch(program, /Partenariats & influence/);
  assert.doesNotMatch(program, /valex-partner-dashboard-link/);
  assert.ok(!program.includes('valex-programs__heading{background'));
  assert.ok(!program.includes('make("div", null, "lcard enter valex-programs")'));
});

test("l'ouverture du compte ne charge pas les recommandations du catalogue", () => {
  const html = site("index.html");
  const start = html.lastIndexOf("async account(){");
  const end = html.indexOf("async accountInfos(){", start);
  const account = html.slice(start, end);
  assert.ok(!account.includes("fetchCatalog({limit:40})"));
  assert.ok(!account.includes("Recommandés pour vous"));
  assert.ok(account.includes("shopOrdersResult"));
  assert.ok(account.includes("shopFollowersResult"));
});

test("les boutiques suivies ne sont pas comptées deux fois", () => {
  const html = site("index.html");
  const start = html.lastIndexOf("async account(){");
  const end = html.indexOf("async accountInfos(){", start);
  const account = html.slice(start, end);
  assert.ok(account.includes("Abonnements"));
  assert.ok(account.includes("Vus récemment"));
  assert.ok(!account.includes("Boutiques suivies"));
  assert.ok(html.includes("grid-template-columns:repeat(2,minmax(0,1fr))"));
});


test("les nouveaux retraits du portefeuille passent par Kobara avec le minimum VALEX de 75 GDS", () => {
  const wallet = site("buyer-wallet.js");
  const payout = repoFile("supabase/functions/valex-kobara/index.ts");
  const migration = repoFile("supabase/migrations/20261218022500_valex_tranzak_exclusive_wallet_fee_rules.sql");
  assert.match(wallet, /Retrait autorisé : 75 à 75 000 GDS/);
  assert.match(wallet, /valex-kobara/);
  assert.match(payout, /async function walletWithdrawCreate/);
  assert.match(payout, /amountCents<7500/);
  assert.match(payout, /amountCents>7500000/);
  assert.match(migration, /amount_cents>=7500/);
  assert.match(migration, /p_amount_cents<7500/);
});
test("les contenus publics et les erreurs de paiement ne révèlent pas les détails internes", () => {
  const locale = site("locale.js");
  assert.doesNotMatch(locale, /Kobara/i);

  const llms = site("llms.txt");
  assert.doesNotMatch(llms, /Kobara|2 %|aucun portefeuille acheteur|aucun solde/i);
  assert.match(llms, /soldes, écritures comptables, paramètres de paiement et données de retrait internes ne sont pas publiés/i);
  assert.match(llms, /Un acheteur ayant une commande livrée peut soumettre un avis/i);

  const worker = site("_worker.js");
  assert.doesNotMatch(worker, /Paiement centralisé VAlex \\(Kobara\\)|Kobara confirme avant|via Kobara lorsque|fonds du vendeur restent bloqués|l'argent est gardé jusqu'à la livraison/i);
  const html = site("index.html");
  assert.ok(html.includes("const PAY_LABEL={cash:'Espèces à la livraison',moncash:'MonCash',natcash:'NatCash',online:'Portefeuille VAlex'};"));
  assert.match(worker, /PAY_LABEL\[o\.payment_method\]/);
  assert.match(worker, /const methods=ONLINE_PAY\?\['moncash'\]:\[\]/);
  assert.match(worker, /if\(method!=='moncash'\)/);
  assert.doesNotMatch(worker, /const methods=ONLINE_PAY\?\['moncash','natcash'\]:\[\]/);
  assert.ok(worker.includes("startKobaraCheckout"));
  assert.ok(worker.includes("valex-kobara"));

  const readme = repoFile("README.md");
  assert.doesNotMatch(readme, /Kobara/i);

  const paymentFunction = repoFile("supabase/functions/valex-kobara/index.ts");
  assert.doesNotMatch(paymentFunction, /error:\s*"[^"]*Kobara|new Error\("[^"]*Kobara|p_error_message:\s*"[^"]*Kobara/i);
});

test("les textes publics du paiement restent neutres sur le prestataire", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  assert.doesNotMatch(html, /Paiement confirmé par le serveur Kobara|checkout sécurisé Kobara|Payer et réserver via Kobara|Continuer vers Kobara|Kobara a refusé le paiement|MonCashConnect retiré/i);
  assert.doesNotMatch(worker, /Google Gemini, Groq, Mistral, OpenRouter, NVIDIA, SambaNova|Google OAuth lorsque vous choisissez|Cloudflare\. La base de données et l’authentification/i);
  assert.match(worker, /prestataires spécialisés en intelligence artificielle/);
  const cookies = site("infos/cookies.html");
  const privacy = site("infos/confidentialite.html");
  const analytics = site("firebase-analytics.js");
  const partner = site("partner-dashboard.js");
  const upload = site("video-upload.js");
  const hub = site("ai-hub.js");
  assert.doesNotMatch(cookies, /Firebase Analytics|signaux publicitaires Google/i);
  assert.doesNotMatch(privacy, /Firebase Analytics/i);
  assert.doesNotMatch(analytics, /Mesure d’audience Firebase Analytics facultative/i);
  assert.doesNotMatch(partner, /Brevo a accepté le message|Accepté par Brevo|Message bloqué par Brevo/i);
  assert.doesNotMatch(upload, /Cloudflare R2/i);
  assert.doesNotMatch(hub, /Les soldes sont lus depuis Supabase/i);
});

test("les textes clients ne révèlent pas le fournisseur interne ni les fonds bloqués", () => {
  const html = site("index.html");
  assert.match(html, /Le paiement central VAlex est actif en production/);
  assert.match(html, /Restituer les frais de traitement initiaux/);
  assert.doesNotMatch(html, /Kobara est configuré|via Kobara lorsqu|Kobara a confirmé|frais Kobara initiaux/i);
  assert.doesNotMatch(html, /fonds du vendeur restent bloqués/i);
});

test("les réponses IA restent neutres sur les fournisseurs et respectent les avis éligibles", () => {
  const hub = site("ai-hub.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  const llms = site("llms.txt");
  assert.doesNotMatch(hub, /Kobara|MonCash/i);
  assert.doesNotMatch(edge, /Kobara/i);
  assert.match(edge, /faits de configuration en direct/);
  assert.match(llms, /Un acheteur ayant une commande livrée peut soumettre un avis/);
});
test("la section IA accepte une photo, montre des articles et propose le bilan vendeur", () => {
  const worker = site("_worker.js");
  const encoded = worker.match(/const ENHANCEMENTS_JS=("(?:(?:\\.)|[^"\\])*");/s);
  assert.ok(encoded, "bundle IA présent");
  const app = JSON.parse(encoded[1]);
  assert.doesNotThrow(() => new Function(app), "bundle IA syntaxiquement valide");
  assert.ok(app.includes('id="va-ai-image-file"'));
  assert.ok(app.includes("image:attachedImage"));
  assert.ok(app.includes("aiMatchesHtml"));
  assert.ok(app.includes("Analyser ma boutique"));
  assert.ok(app.includes("slice(0,-1).slice(-6)"));

  const ai = repoFile("supabase/functions/valex-ai/index.ts");
  assert.doesNotMatch(ai, /Kobara/i);
  assert.ok(ai.includes("matches"));
  assert.ok(ai.includes("Les avis sont soumis aux conditions d’éligibilité"));
  assert.ok(!ai.includes('applies_to,provider'));
});

test("le nouvel espace partenaires est chargé, distinct du programme ambassadeur et limité par RPC", () => {
  const html = site("index.html");
  const programs = site("account-programs.js");
  const dashboard = site("partner-dashboard.js");
  const css = site("partner-dashboard.css");
  const migration = repoFile("supabase/migrations/20261206103940_partner_dashboard_rpc.sql");
  const lifecycle = repoFile("supabase/migrations/20261212030000_seller_partner_lifecycle_controls.sql");
  const sw = site("sw.js");

  assert.match(html, /src="\/partner-dashboard\.js(?:\?[^"]*)?"/);
  assert.match(html, /href="\/partner-dashboard\.css(?:\?[^"]*)?"/);
  assert.doesNotMatch(programs, /valex-partner-dashboard-link/);
  assert.ok(dashboard.includes('const OWNER_ROUTE = "#/espace-partenaires/gestion"'));
  assert.ok(dashboard.includes('const PARTNER_ROUTE = "#/espace-partenaires"'));
  assert.ok(dashboard.includes('seller_partner_dashboard_summary'));
  assert.ok(dashboard.includes('seller_partner_request_create'));
  assert.ok(dashboard.includes('seller_partner_request_accept'));
  assert.ok(dashboard.includes('seller_partner_request_counter'));
  assert.ok(dashboard.includes('seller_partner_request_respond'));
  assert.ok(dashboard.includes('seller_partner_request_negotiation_list'));
  assert.ok(dashboard.includes('seller_partner_commission_history'));
  assert.ok(dashboard.includes('seller_partner_invitation_decide'));
  assert.ok(dashboard.includes('seller_partner_permissions_set'));
  assert.ok(dashboard.includes('seller_partner_revoke'));
  assert.ok(dashboard.includes('seller_partner_invitation_cancel'));
  assert.ok(dashboard.includes('seller_partner_suspend'));
  assert.ok(dashboard.includes('seller_partner_resume'));
  assert.ok(dashboard.includes('seller_partner_renewal_request'));
  assert.ok(dashboard.includes('seller_partner_renewal_decide'));
  assert.ok(dashboard.includes('seller_partner_renewal_cancel'));
  assert.ok(dashboard.includes('seller_partner_renewal_requests'));
  const renewalHardening = repoFile("supabase/migrations/20261212043000_seller_partner_renewal_terms_hardening.sql");
  assert.ok(lifecycle.includes('seller_partner_suspensions'));
  assert.ok(lifecycle.includes('seller_partner_renewal_requests'));
  assert.ok(lifecycle.includes("a.status IN ('active','expired','revoked','renewed','suspended')"));
  assert.ok(renewalHardening.includes("p_accept IS NULL"));
  assert.ok(renewalHardening.includes("v_old.commission_rate_bps"));
  assert.ok(renewalHardening.includes("make_interval(days => v_old.term_days)"));
  assert.ok(dashboard.includes('partner_refund_debt_cents'));
  assert.ok(css.includes('.partner-statgrid'));
  assert.ok(sw.includes('/partner-dashboard.js'));
  assert.ok(sw.includes('/partner-dashboard.css'));
  assert.match(migration, /security definer/i);
  assert.match(migration, /revoke all on function public\.seller_partner_dashboard_summary\(\) from public,anon/i);
  assert.match(migration, /grant execute on function public\.seller_partner_dashboard_summary\(\) to authenticated/i);
  assert.doesNotMatch(migration, /grant select on public\.influencer_commissions/i);
  assert.doesNotMatch(dashboard, /service_role|SUPABASE_SERVICE_ROLE_KEY|moncash_number|natcash_number/i);
});


test("VAlex AI Hub et le tableau partenaire ne révèlent pas de noms de fournisseurs", () => {
  const partner = site("partner-dashboard.js");
  assert.ok(partner.includes('label.placeholder = "Nom de la clé (ex. clé personnelle)"'));
  assert.doesNotMatch(partner, /ChatGPT|OpenAI|Gemini|Claude|Kobara|Tranzak/i);
});
 
test("VAlex AI Hub masque les fournisseurs et réserve les assistants Pro côté serveur", () => {
  const hub = site("ai-hub.js");
  const agent = site("agent.js");
  const html = site("index.html");
  const worker = site("_worker.js");
  const ai = repoFile("supabase/functions/valex-ai/index.ts");
  const billing = repoFile("supabase/functions/valex-ai/core/ai-billing.mjs");

  assert.ok(agent.includes("./ai-hub.js"));
  assert.ok(hub.includes("assistant_persona: assistant.persona"));
  assert.ok(hub.includes("task: assistant.task"));
  assert.ok(hub.includes("persona_status"));
  assert.ok(hub.includes("function isUnlocked(assistant)"));
  assert.ok(hub.indexOf("auth.getSession()") < hub.indexOf("auth.getUser()"));
  assert.match(hub, /Votre session VAlex n’est pas active/);
  assert.match(hub, /input\.disabled = false/);
  assert.match(hub, /setComposerAvailability\(false\)/);
  assert.match(hub, /if \(state\.busy\) return/);
  assert.match(hub, /const user = await signedInUser\(\)/);
  assert.match(hub, /Vous pouvez quand même rédiger un message/);
  assert.match(hub, /pack\.side === activeAssistant\.mode && pack\.kind === packKind/);
  assert.match(hub, /Aucun pack de crédits photo n’est configuré/);
  assert.doesNotMatch(hub, /m\.meta\.provider|d\.provider|Cloudflare AI|groq:|openrouter:|siliconflow|api\.z\.ai|opencode\.ai/i);
  assert.doesNotMatch(hub, /localStorage\.setItem|sessionStorage\.setItem/);
  assert.doesNotMatch(html, /ai-studio-entry\.js/);
  assert.ok(worker.includes("/influencer-program.js?v=20261206-safe"));
  assert.ok(repoExists("site/influencer-program.js"));

  for (const provider of ['id: "siliconflow"', 'id: "zai"', 'id: "openrouter"', 'id: "opencode"']) {
    assert.ok(ai.includes(provider), "provider route missing: " + provider);
  }
  assert.ok(ai.includes('task === "persona_status"'));
  assert.ok(ai.includes('code: "persona_pro_required"'));
  assert.ok(ai.includes("delete publicOut.provider"));
  assert.ok(ai.includes("OPENCODE_API_KEY"));
  assert.ok(billing.includes("buyer_macy"));
  assert.ok(billing.includes("buyer_ulyss"));
  assert.ok(billing.includes("seller_macy"));
  assert.ok(billing.includes("seller_ulyss"));
});
test("la clé OpenCode ne se configure que dans le QG MFA et reste dans le Vault", () => {
  const qg = site("ai-supervision.js");
  const ai = repoFile("supabase/functions/valex-ai/index.ts");
  const migration = repoFile("supabase/migrations/20261206150500_secure_opencode_provider_vault_config.sql");
  assert.ok(qg.includes('type="password"'));
  assert.ok(qg.includes('task:"opencode_config"'));
  assert.ok(qg.includes('task:"opencode_status"'));
  assert.ok(qg.includes("va-ai-provider-test"));
  assert.ok(qg.includes('task:"ai_provider_health"'));
  assert.ok(ai.includes("aiProviderHealthForQG"));
  assert.ok(ai.includes("response.status === 401 || response.status === 403"));
  assert.ok(qg.includes('$("#va-opencode-key").value=""'));
  assert.ok(ai.includes("configureOpenCodeForQG"));
  assert.ok(ai.includes('adminResult.data !== true || aalResult.data !== "aal2"'));
  assert.ok(ai.includes('task === "opencode_config"'));
  assert.ok(ai.includes("admin_ai_provider_secret_set"));
  assert.match(migration, /revoke all on function public\.admin_ai_provider_secret_set\(text, text\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.admin_ai_provider_secret_set\(text, text\) to service_role/i);
  assert.doesNotMatch(qg, /localStorage.*va-opencode-key|console\.log.*apiKey/i);
});


test("l'ancien endpoint de paiement répond en 410 sans nommer le prestataire", () => {
  const retired = repoFile("supabase/functions/valex-pay/index.ts");
  assert.ok(retired.includes('error: "legacy_payment_disabled"'));
  assert.ok(retired.includes("status: 410"));
  assert.doesNotMatch(retired, /MonCashConnect|Kobara/i);
});

test("les défis influenceurs à paliers sont reliés au Worker, à Supabase et au bucket R2", () => {
  const worker = site("_worker.js");
  const index = site("index.html");
  const challenge = site("influencer-challenges.js");
  const sw = site("sw.js");
  const wrangler = repoFile("wrangler.toml");
  assert.match(worker, /influencer-challenges\.js\?v=20261211-tiered1/);
  assert.match(worker, /async function challengeMedia/);
  assert.match(worker, /MEDIA_BUCKET\.put/);
  assert.match(worker, /MEDIA_SIZE_LIMIT/);
  assert.match(worker, /MEDIA_BUCKET\.get/);
  assert.match(worker, /scope !== "challenge-evidence" \|\| visibility !== "private"/);
  assert.match(worker, /\/api\/media\/upload/);
  assert.match(challenge, /p_bucket:"media-staging"/);
  assert.match(challenge, /storage_set_publish_bucket/);
  assert.match(challenge, /getPublicUrl\(c\.cover_media_path\)/);
  assert.doesNotMatch(challenge, /challenge-cover/);
  assert.doesNotMatch(index, /influencer-program\.js/);
  assert.match(challenge, /influencer_campaigns/);
  assert.match(challenge, /influencer_campaign_tiers/);
  assert.match(challenge, /influencer_ambassador_applications/);
  assert.match(challenge, /influencer_campaign_create/);
  assert.match(challenge, /influencer_campaign_publish/);
  assert.match(challenge, /influencer_campaign_apply/);
  assert.match(challenge, /influencer_campaign_submit/);
  assert.match(challenge, /influencer_campaign_admin_record_views/);
  assert.match(challenge, /influencer_campaign_admin_pay_tier/);
  assert.match(challenge, /influencer_campaign_close/);
  assert.doesNotMatch(challenge, /service_role|SUPABASE_SERVICE_ROLE_KEY|ledger_post|wallet_move/);
  assert.match(sw, /influencer-challenges\.js\?v=20261211-tiered1/);
  assert.match(sw, /valex-static-v115/);
  assert.match(wrangler, /binding = "MEDIA_BUCKET"/);
  assert.match(wrangler, /bucket_name = "valexboutique"/);
  assert.doesNotMatch(sw, /valex-static-v23/);
});

test("les e-mails Auth VAlex ont les variables Supabase réelles et restent hors du frontend", () => {
  const templates = JSON.parse(repoFile("supabase/email-templates/valex-auth-templates.json"));
  const apply = repoFile("scripts/apply-auth-email-templates.mjs");
  const readme = repoFile("supabase/email-templates/README.md");
  assert.ok(templates.mailer_templates_confirmation_content.includes("{{ .ConfirmationURL }}"));
  assert.ok(templates.mailer_templates_recovery_content.includes("{{ .ConfirmationURL }}"));
  assert.ok(templates.mailer_templates_reauthentication_content.includes("{{ .Token }}"));
  assert.ok(templates.mailer_templates_email_change_content.includes("{{ .NewEmail }}"));
  assert.ok(templates.mailer_templates_email_changed_notification_content.includes("{{ .OldEmail }}"));
  assert.ok(templates.mailer_templates_identity_linked_notification_content.includes("{{ .Provider }}"));
  assert.ok(templates.mailer_templates_mfa_factor_enrolled_notification_content.includes("{{ .FactorType }}"));
  assert.ok(!Object.keys(templates).some(key => /password/i.test(key) && /content/i.test(key) && String(templates[key]).includes("{{ .Password }}")));
  assert.ok(Object.keys(templates).length >= 30);
  assert.match(apply, /DRY RUN/);
  assert.match(apply, /--apply/);
  assert.match(apply, /read-back verification/i);
  assert.match(readme, /ne sont jamais stockés/);
});

test("les inscriptions utilisent la confirmation Brevo et exigent le code avant connexion", () => {
  const html = site("index.html");
  const edge = repoFile("supabase/functions/valex-signup-confirmation/index.ts");
  const migration = repoFile("supabase/migrations/20261226221500_auth_signup_email_confirmation.sql");
  assert.match(html, /functions\.invoke\('valex-signup-confirmation'/);
  assert.match(html, /action:'signup'/);
  assert.match(html, /action:'resend'/);
  assert.match(html, /action:'verify'/);
  assert.match(html, /id="liConfirmBox"/);
  assert.match(html, /id="liConfirmVerify"/);
  assert.match(edge, /auth\.admin\.createUser/);
  assert.match(edge, /email_confirm:\s*false/);
  assert.match(edge, /vault_get/);
  assert.match(edge, /signup-confirmation/);
  assert.match(edge, /messageId/);
  assert.match(html, /if\(draft\.role==='buyer'\)\{\s*VAlexResume\.clear\('wizard'\)/);
  assert.match(html, /pendingWizard\.role==='seller'/);
  assert.match(html, /pendingWizard\.owner===\(\(S\.user&&S\.user\.id\)\|\|''\)/);
  assert.match(migration, /valex_signup_confirmation_reserve/);
  assert.match(migration, /valex_signup_confirmation_store/);
  assert.match(migration, /valex_signup_confirmation_verify/);
  assert.doesNotMatch(edge, /xkeysib-[A-Za-z0-9_-]{20,}/);
});

test("la gestion du mot de passe revient à la connexion après une réinitialisation réussie", () => {
  const html = site("index.html");
  const security = site("account-security.js");
  const worker = site("_worker.js");
  const programs = site("account-programs.js");
  assert.match(html, /go\('#\/compte'\);toast\('Mot de passe modifié/);
  assert.match(security, /auth\.signInWithPassword/);
  assert.match(security, /auth\.updateUser\(\{password:/);
  assert.match(security, /reinitialiser-mot-de-passe/);
  assert.match(security, /getAuthenticatorAssuranceLevel/);
  assert.match(security, /12 caractères/);
  assert.doesNotMatch(security, /localStorage|sessionStorage|console\.(log|info|debug)/);
  assert.match(programs, /valex-account-security-link/);
  assert.match(worker, /account-security\.js/);
  assert.match(worker, /'securite-compte':\(\)=>\{\}/);
});

test("les migrations influenceur et défis correspondent à la base déjà appliquée", () => {
  const foundation = repoFile("supabase/migrations/20261129110615_influencer_program_foundation_v1.sql");
  const contracts = repoFile("supabase/migrations/20261206102149_seller_partner_contracts_wallet.sql");
  const challenges = repoFile("supabase/migrations/20261206191046_influencer_challenges.sql");
  assert.match(foundation, /seller_commission_rate_bps integer not null default 200/);
  assert.match(foundation, /commission_hold_days integer not null default 7/);
  assert.match(contracts, /commission_rate_bps.*500/);
  assert.match(contracts, /365/);
  assert.match(challenges, /fee_bps int not null default 1000/);
  assert.match(challenges, /challenge_record_views/);
  assert.match(challenges, /auth\.role\(\).*service_role/i);
  assert.match(challenges, /challenge_publish/);
  assert.match(challenges, /challenge_apply/);
});

test("les sources des trois services d’e-mail déployés sont versionnées", () => {
  const brevo = repoFile("supabase/functions/valex-brevo/index.ts");
  const notify = repoFile("supabase/functions/valex-notify/index.ts");
  const notifyCore = repoFile("supabase/functions/valex-notify/core/notify.mjs");
  const influencer = repoFile("supabase/functions/valex-influencer-mailer/index.ts");
  assert.match(brevo, /email_outbox_claim/);
  assert.match(brevo, /email_outbox_finish/);
  assert.match(brevo, /vault_get/);
  assert.match(notify, /notify_user/);
  assert.match(notifyCore, /supportedEvents/);
  assert.match(influencer, /seller_partner_invitations/);
  assert.match(influencer, /influencer_email_enabled/);
  for (const source of [brevo,notify,influencer]) assert.doesNotMatch(source,/xkeysib-[A-Za-z0-9_-]{20,}/);
});

test("les e-mails de défi sont admis dans la file transactionnelle, pas le marketing", () => {
  const migration = repoFile("supabase/migrations/20261207072720_challenge_influencer_email_notifications.sql");
  const brevo = repoFile("supabase/functions/valex-brevo/index.ts");
  assert.match(migration, /challenge_/);
  assert.match(migration, /challenge_participation_notifications/);
  assert.match(migration, /challenge_lifecycle_notifications/);
  assert.match(migration, /public\.notify_user/);
  assert.match(brevo, /challenge_/);
  assert.match(brevo, /influencer_/);
  assert.match(brevo, /safePath/);
  assert.match(brevo, /actionUrl/);
  assert.match(brevo, /rawPath\.startsWith\("\/\/"/);
});

test("le marchand crée un brouillon avec des paliers puis publie séparément", () => {
  const challenge = site("influencer-challenges.js");
  assert.match(challenge, /from\("products"\)\.select\("id,title,shop_id"\)/);
  assert.match(challenge, /Enregistrer le brouillon/);
  assert.match(challenge, /TIERS=\[1,1000,10000,100000,1000000\]/);
  assert.match(challenge, /form\.elements\["tier"\+n\]/);
  assert.match(challenge, /reward_gourdes/);
  const createStart = challenge.indexOf('form.onsubmit=async e=>');
  const createEnd = challenge.indexOf('async function refresh()',createStart);
  assert.ok(createStart>=0&&createEnd>createStart);
  assert.match(challenge.slice(createStart,createEnd), /influencer_campaign_create/);
  assert.doesNotMatch(challenge.slice(createStart,createEnd), /influencer_campaign_publish/);
  assert.match(challenge, /influencer_campaign_publish/);
  assert.match(challenge, /p_publish_fee_cents|25000/);
});


test("le serveur contrôle la boutique et revalide le produit avant publication", () => {
  const migration = repoFile("supabase/migrations/20261211170042_influencer_tiered_campaigns.sql");
  const publishGuard = repoFile("supabase/migrations/20261211170517_influencer_campaign_publish_guard.sql");
  const validationGuard = repoFile("supabase/migrations/20261211170947_influencer_campaign_validation_guards.sql");
  const payoutGuard = repoFile("supabase/migrations/20261211171040_influencer_payout_reverification.sql");
  const forfeitGuard = repoFile("supabase/migrations/20261211171200_influencer_tier_forfeit.sql");
  const stagedCovers = repoFile("supabase/migrations/20261211171620_influencer_campaign_staged_covers.sql");
  const challenge = site("influencer-challenges.js");
  assert.match(migration, /s\.status='approved'/);
  assert.match(migration, /s\.is_active and not s\.is_demo/);
  assert.match(migration, /p\.shop_id=p_shop/);
  assert.match(migration, /p\.status='published' and not p\.is_demo/);
  assert.match(publishGuard, /Le produit lié n’est plus publié ou disponible/);
  assert.match(validationGuard, /p_paid_partnership is distinct from true/);
  assert.match(validationGuard, /p_views is null or p_views<0/);
  assert.match(validationGuard, /p_is_public is distinct from true/);
  assert.match(payoutGuard, /p_views is null or p_views<0/);
  assert.match(payoutGuard, /p_is_public is distinct from true/);
  assert.match(challenge, /p_is_public:pub/);
  assert.match(forfeitGuard, /tier_winner_forfeited/);
  assert.match(stagedCovers, /cover_media_asset_id/);
  assert.match(stagedCovers, /influencer_sync_campaign_cover/);
  assert.match(stagedCovers, /storage_set_publish_bucket/);
  assert.match(challenge, /influencer_campaign_admin_forfeit_tier/);
  assert.match(challenge, /Disqualifier et rouvrir le palier/);
  assert.match(challenge, /eq\("status","approved"\)/);
  assert.match(challenge, /eq\("status","published"\)/);
});




test("le HTML du portefeuille ne rend pas un saut de ligne échappé dans l'en-tête", () => {
  const page = site("buyer-wallet.html");
  assert.doesNotMatch(page, /\\n<\/head>/);
  assert.match(page, /<\/script>\s*<\/head>/);
});


test("wallet buyer deposits keep the fixed 3% VALEX fee and use Kobara for new deposits", () => {
  const wallet = site("buyer-wallet.js");
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  assert.ok(wallet.includes("TOPUP_FEE_BPS=300"));
  assert.ok(wallet.includes("Retenue VALEX (3 %)"));
  assert.ok(!wallet.includes("Retenue VAlex (5 %)"));
  assert.ok(wallet.includes("Crédit net"));
  assert.ok(wallet.includes('const functionName="valex-kobara"'));
  assert.match(edge, /const feeCents=Math\.round\(amountCents\*300\/10000\)/);
  assert.ok(edge.includes("charge_amount_cents"));
  assert.ok(edge.includes("net_amount_cents"));
  assert.ok(wallet.includes("Montant du paiement"));
  assert.ok(wallet.includes("Confirmation en attente"));
  assert.ok(wallet.includes('x.provider==="tranzak"'));
});
test("VAlex transmet le moyen choisi au checkout Kobara sans second choix", () => {
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  const wallet = site("buyer-wallet.js");
  const page = site("buyer-wallet.html");
  assert.match(edge, /amount,currency:"HTG",provider:method/);
  assert.ok(edge.includes("function validKobaraCheckoutUrl(v: unknown): boolean") && edge.includes('host.endsWith(".kobara.app")'));
  assert.ok(edge.includes('host==="moncashbutton.digicelgroup.com"'), "Le checkout MonCash officiel doit être accepté en HTTPS.");
  assert.ok(edge.includes('!u.username&&!u.password&&!u.port'), "Les URLs de paiement refusent les identifiants intégrés et ports non standards.");
  assert.match(edge, /u\.pathname\.replace\(\/\\\/\+\$\/,""\)==="\/Moncash-middleware\/Payment\/Redirect"/);
  assert.ok(edge.includes('tokens.length===1&&Boolean(tokens[0].trim())'), "Le lien MonCash exige un unique jeton de paiement.");
  assert.ok(edge.includes("function paymentRedirectUrl(payment:any): string"));
  assert.ok(edge.includes('.select("id,status,provider_payment_id,checkout_url").maybeSingle()'));
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_REPLAY_RECONCILE_FAILED"));
  assert.ok(edge.includes("function moncashSessionExpired(checkoutUrl:unknown, nowMs=Date.now()): boolean"));
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_EXPIRED_CHECKOUT_BLOCKED"));
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_REPLAY_EXPIRED_CHECKOUT_BLOCKED"));
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_EXPIRED_SESSION_CLOSED"));
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_EXPIRED_IDEMPOTENCY_ROTATED"));
  assert.ok(edge.includes("active.expires_at&&Date.parse(active.expires_at)<=Date.now()"));
  assert.ok(edge.includes("Le lien MonCash précédent a expiré"));
  assert.match(edge, /method!=="moncash"/);
   assert.match(edge, /checkout_group_settle_with_receipt/);
   assert.match(edge, /buyer_wallet_topup_settle_card/);
   assert.match(edge, /type TopupMethod = Method \| "card"/);
    assert.match(edge, /provider:method/);
   assert.match(edge, /payment_methods:\["card"\]/);
  const natcashButton = wallet.slice(wallet.indexOf('data-m="natcash"'), wallet.indexOf('data-m="natcash"') + 140);
  assert.ok(natcashButton.includes("NatCash"), "NatCash reste disponible comme destination de retrait enregistrée");
  assert.match(natcashButton, /hidden/);
  assert.match(wallet, /location\.href=d\.payment_url/);
  assert.match(page, /buyer-wallet\.js\?v=20261224-contextual-toast1/);
  assert.doesNotMatch(wallet, /NatCash · Indisponible pour le moment/);
});


test("le portefeuille acheteur utilise son écran dédié et les opérations sécurisées", () => {
  const html = site("index.html");
  const account = site("account-programs.js");
  const security = site("account-security.js");
  const walletEntry = site("account-wallet.js");
  const buyerWallet = site("buyer-wallet.html");
  const buyerWalletJs = site("buyer-wallet.js");
  assert.match(account, /#\/securite-compte/);
  assert.match(account, /#\/portefeuille/);
  assert.match(html, /['"]securite-compte['"]\s*:/);
  assert.match(html, /['"]portefeuille['"]\s*:/);
  assert.match(html, /src=["']\/account-security\.js/);
  assert.match(html, /src=["']\/account-wallet\.js/);
  assert.match(security, /window\.VAlexAccountSecurity\s*=\s*\{\s*render\s*\}/);
  assert.match(walletEntry, /buyer-wallet\.html/);
  assert.match(buyerWalletJs, /my_buyer_wallet/);
  assert.match(buyerWalletJs, /buyer_wallet_topup_create/);
   assert.match(buyerWalletJs, /kobara_card_enabled/);
   assert.match(buyerWalletJs, /client_token/);
   assert.match(buyerWalletJs, /SDK\.initialize/);
   assert.match(buyerWalletJs, /payments\.start\(\{method:"card"\}\)/);
   assert.match(buyerWalletJs, /receiptId/);
   assert.match(buyerWalletJs, /Le paiement par carte n’est pas encore activé/);
   assert.match(html, /checkoutMethod === "natcash"/);
   assert.match(html, /checkout_place_order_group_v2/);
   assert.match(html, /p_method: "natcash"/);
   assert.match(site("_headers"), /https:\/\/kobara\.app/);
   assert.match(site("_headers"), /payment=\(self "https:\/\/kobara\.app"\)/);
  assert.match(buyerWalletJs, /buyer_wallet_withdraw_create/);
  assert.match(buyerWalletJs, /buyer_wallet_transactions/);
  assert.match(buyerWallet, /Un seul portefeuille VALEX/);
  assert.match(buyerWalletJs, /Solde bloqué/);
  assert.match(buyerWalletJs, /blocked_gds/);
  assert.match(buyerWalletJs, /total_gds/);
  assert.match(buyerWalletJs, /tierOf\(S\.total\)/);
  assert.match(buyerWallet, /Recharger/);
  assert.match(buyerWallet, /Retirer/);
});


test("À propos redirige vers son sous-domaine et la FAQ conserve son rendu robuste", () => {
  const worker = site("_worker.js");
  assert.match(worker, /a-propos\.html[\s\S]*apropos\.valexboutique\.store/);
  assert.match(worker, /u\.pathname === "\/faq"/);
  const routeStart = worker.indexOf('if (u.pathname === "/faq")');
  const routeEnd = worker.indexOf('if (u.pathname === "/404")', routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, "route FAQ trouvée");
  const route = worker.slice(routeStart, routeEnd);
  assert.match(route, /try\s*\{/);
  assert.match(route, /faq-source\.htm/);
  assert.doesNotMatch(route, /a-propos-source\.htm/);
  assert.match(route, /new Response\(req\.method === "HEAD" \? null : asset\.body/);
  assert.match(route, /catch\s*\(error\)/);
  assert.match(route, /VALEX_PUBLIC_PAGE_RENDER/);
});

test("la CSP ne contient aucun guillemet apostrophe isolé après un hash", () => {
  for (const name of ["_headers", "_worker.js"]) {
    const source = site(name);
    assert.doesNotMatch(source, /sha256-[A-Za-z0-9+/=]+=''\s/ , name + " : token CSP mal fermé");
  }
});

test("les assets sources des pages publiques restent identiques aux pages éditoriales", () => {
  assert.equal(site("faq-source.htm"), site("faq.html"));
});

test("les vues asynchrones ne modifient pas une route après navigation", () => {
  const html = site("index.html");
  for (const [start,end] of [
    ["async home(){","async explore(){"],
    ["async explore(){","async rayon(slug){"],
    ["async history(){","async follows(){"],
    ["async search(q){","async product(id){"],
    ["async product(id){","async shopPage(slug){"],
    ["async shopPage(slug){","async cart(){"]
  ]) {
    const a=html.indexOf(start),b=html.indexOf(end,a+start.length);
    assert.ok(a>=0&&b>a,start+" section trouvée");
    const method=html.slice(a,b);
    assert.match(method,/const routeToken=location\.hash/);
    assert.match(method,/if\(location\.hash!==routeToken\)return;/);
  }
});

test("la dictée affiche une aide si le navigateur refuse le démarrage du micro", () => {
  const html=site("index.html");
  assert.match(html,/catch\(e\)\{b\.classList\.remove\('on'\);toast\('Micro indisponible/);
});

test("la directive CSP script-src est correctement séparée et ne garde pas l'ancien hash", () => {
  const html = site("index.html");
  const cdn = html.indexOf("supabase.js");
  const start = html.indexOf("<script>", cdn);
  const end = html.indexOf("</script>", start);
  assert.ok(cdn > 0 && start > 0 && end > start, "script inline principal trouvé");
  const expected = "'sha256-" + createHash("sha256").update(html.slice(start + "<script>".length, end), "utf8").digest("base64") + "'";
  for (const name of ["_headers", "_worker.js"]) {
    const source = site(name);
    assert.match(source, /script-src\s+'self'/, name + " : espace script-src absent");
    assert.ok(source.includes(expected), name + " : hash inline actuel absent");
    assert.doesNotMatch(source, /script-src'self'/, name + " : directive invalide");
    assert.doesNotMatch(source, /sha256-SMm1UgZS6VSntyHw/, name + " : ancien hash encore présent");
  }
});

test("le fil vidéo ne touche plus le DOM d'une autre route après une navigation", () => {
  const html = site("index.html");
  const a = html.indexOf("async feed(startId){");
  const b = html.indexOf("FICHE PRODUIT", a);
  assert.ok(a >= 0 && b > a, "méthode du fil vidéo trouvée");
  const feed = html.slice(a, b);
  assert.match(feed, /const routeToken=location\.hash/);
  assert.match(feed, /const feedIsCurrent=\(\)=>location\.hash===routeToken&&renderSeq===V\._skSeq&&feedL\.isConnected/);
  assert.match(feed, /if\(feedLoadTimedOut\|\|!feedIsCurrent\(\)\)return;/);
  assert.match(feed, /feedL\.innerHTML/);
});


test("Luma et Luma Pro restent intégrées au panneau avec préparation photo", () => {
  const hub = site("ai-hub.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  const billing = repoFile("supabase/functions/valex-ai/core/ai-billing.mjs");
  assert.match(hub, /id: "luma", name: "Luma"/);
  assert.match(hub, /id: "luma_pro", name: "Luma Pro"/);
  assert.match(hub, /task: "seller_photo"/);
  assert.match(hub, /async function prepareImage/);
  assert.match(hub, /body\.image = state\.photoData/);
  assert.match(hub, /if \(!value && !state\.photoData\) return;/);
  assert.match(hub, /assistant_message_id/);
  assert.match(edge, /assistantPersona === "photo_pro" && !isProSeller/);
  assert.match(edge, /assistantPersona === "photo" && \["pro_background","protected_retouch","three_variants"\]/);
  assert.match(billing, /remove_background: "photo_remove_bg"/);
});
test("recharges acheteur: retenue 3%, montant net et limites 100 HTG à 1M HTG", () => {
  const js = site("buyer-wallet.js");
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  const policy = repoFile("supabase/migrations/20261218022500_valex_tranzak_exclusive_wallet_fee_rules.sql");
  assert.ok(js.includes("in:100,max:1000000"));
  assert.ok(js.includes("TOPUP_FEE_BPS=300"));
  assert.ok(js.includes("topupFeeGds(a)"));
  assert.ok(js.includes("Retenue VALEX (3 %)"));
  assert.match(edge, /amountCents\s*<\s*10000\s*\|\|\s*amountCents\s*>\s*100000000/);
  assert.match(edge, /Math\.round\(amountCents\s*\*\s*300\s*\/\s*10000\)/);
  assert.match(edge, /net_amount_cents\s*:\s*netCents/);
  assert.match(policy, /rate_bps\s*,\s*payer\s*,\s*base/);
});

test("buyer wallet internal transfers apply the active VALEX 3.5% fee", () => {
  const js = site("buyer-wallet.js");
  const migration = repoFile("supabase/migrations/20261218022500_valex_tranzak_exclusive_wallet_fee_rules.sql");
  assert.match(js, /buyer_wallet_internal_transfer/);
  assert.ok(js.includes("fee=Math.round(a*350)/10000"));
  assert.ok(js.includes("Commission VALEX (3,5 %)"));
  assert.ok(js.includes("valex_wallet_transfer_intent_v1"));
  assert.ok(js.includes("sessionStorage.setItem(transferIntentStorageKey"));
  assert.match(migration, /fee := round\(p_gross_cents \* 350 \/ 10000\.0\)/);
  assert.match(migration, /valex_wallet_transfer_fee/);
  assert.match(migration, /p_amount_cents<7500/);
});

test("VAlex Pro acheteur est ajouté une seule fois au compte et pointe vers l’abonnement", () => {
  const html = site("index.html");
  const module = site("va-pro-buyer-dashboard.js");
  assert.match(html, /<script type="module" src="\/va-pro-buyer-dashboard\.js"><\/script>/);
  assert.match(module, /route !== 'compte'/);
  assert.match(module, /href = '#\/abonnement'/);
  assert.match(module, /href="#\/assistant"/);
  assert.match(module, /MutationObserver/);
  assert.match(module, /Pro acheteur et Pro vendeur/);
});


test("VAlex Pro injecte le lien acheteur une seule fois après le rerendu", () => {
  const source = site("va-pro-buyer-dashboard.js");
  let inserted = null;
  let observerCallback = null;
  const card = { querySelector: () => inserted && inserted.href === "#/abonnement" ? inserted : null };
  const assistant = {
    closest: () => card,
    insertAdjacentElement: (_position, element) => { inserted = element; }
  };
  const view = {};
  const document = {
    readyState: "complete",
    head: { appendChild() {} },
    body: { appendChild() {} },
    querySelector: (selector) => selector === '#view .lcard a.lrow[href="#/assistant"]' ? assistant : null,
    getElementById: (id) => id === "view" ? view : null,
    createElement: () => ({ attributes: {}, setAttribute(k,v){this.attributes[k]=v;}, addEventListener(){}, className:"", href:"", innerHTML:"" }),
    addEventListener() {}
  };
  class Observer {
    constructor(callback) { observerCallback = callback; }
    observe() {}
  }
  vm.runInNewContext(source, { document, window: { addEventListener() {} }, location: { hash: "#/compte" }, MutationObserver: Observer });
  assert.ok(inserted);
  assert.equal(inserted.href, "#/abonnement");
  assert.equal(inserted.attributes["aria-label"], "VAlex Pro : Pro acheteur et Pro vendeur");
  observerCallback();
  assert.equal(inserted.href, "#/abonnement", "le rerendu ne doit pas ajouter de deuxième lien");
});

test("La mesure d’audience reste désactivée sans consentement et ne journalise pas les URL privées", () => {
  const html = site("index.html");
  const analytics = site("firebase-analytics.js");
  const worker = site("_worker.js");
  const headers = site("_headers");
  assert.match(html, /<script type="module" src="\/firebase-analytics\.js(?:\?v=[^"]+)?"><\/script>/);
  assert.match(analytics, /valex\.analytics\.consent\.v1/);
  assert.match(analytics, /if \(readChoice\(\) === 'accepted'\)\s*\{\s*recordFirstPartyVisit\(\);\s*startCollection\(\);\s*\}/);
  assert.match(analytics, /if \(readChoice\(\) !== 'accepted'\) return;/);
  assert.match(analytics, /sessionStorage\.setItem\(key, value\)/);
  assert.match(analytics, /record_activity_attributed/);
  assert.doesNotMatch(analytics, /localStorage\.(?:getItem|setItem)\(['"]valex_vid/);
  assert.doesNotMatch(analytics, /id\s*=\s*['"]va-analytics-settings|#va-analytics-settings/);
  assert.match(analytics, /data-va-analytics-settings/);
  assert.match(analytics, /syncPrivacyPreferencesEntry/);
  assert.match(analytics, /send_page_view: false/);
  assert.doesNotMatch(analytics, /Mesure d’audience Firebase Analytics facultative/i);
  assert.match(analytics, /allow_google_signals: false/);
  assert.match(analytics, /page_title: 'VAlex Boutique'/);
  assert.doesNotMatch(analytics, /page_location:\s*location\.href/);
  assert.match(worker, /pathname === "\/api\/firebase-config"/);
  assert.match(worker, /projectId: "valex-57ae7"/);
  assert.match(worker, /apiKey: env\.FIREBASE_WEB_API_KEY/);
  assert.doesNotMatch(worker, /AIza[0-9A-Za-z_-]{30,}/, "la clé API web reste hors du dépôt");
  assert.match(worker, /measurementId: "G-E5BSP4FWDZ"/);
  assert.match(worker, /https:\/\/www\.gstatic\.com/);
  assert.match(headers, /https:\/\/www\.gstatic\.com/);
});

test("Sentry browser monitoring is enabled with strict client-side privacy scrubbing", () => {
  const monitor = site("sentry-monitor.js");
  const index = site("index.html");
  const wallet = site("buyer-wallet.html");
  const worker = site("_worker.js");
  const headers = site("_headers");

  assert.ok(index.includes("sentry-monitor.js"));
  assert.ok(wallet.includes("sentry-monitor.js"));
  assert.ok(index.includes("https://js.sentry-cdn.com/376bb1970fa55b72628ca2577580efa0.min.js"));
  assert.ok(monitor.includes("sendDefaultPii: false"));
  assert.ok(monitor.includes("maxBreadcrumbs: 0"));
  assert.ok(monitor.includes("tracesSampleRate: 0"));
  assert.ok(monitor.includes("replaysSessionSampleRate: 0"));
  assert.ok(monitor.includes("delete event.user"));
  assert.ok(monitor.includes("delete event.request"));
  assert.ok(monitor.includes("event.breadcrumbs = []"));
  assert.ok(worker.includes("https://js.sentry-cdn.com"));
  assert.ok(headers.includes("https://js.sentry-cdn.com"));
  assert.ok(worker.includes("https://o4512573527621632.ingest.us.sentry.io"));
  assert.ok(headers.includes("https://o4512573527621632.ingest.us.sentry.io"));
});

test("les six assistants Free et Pro sont visibles et leurs droits sont validés côté serveur", () => {
  const hub = site("ai-hub.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  const billing = repoFile("supabase/functions/valex-ai/core/ai-billing.mjs");
  for (const id of ['maky','vira','macy','ulyss','luma','luma_pro']) assert.ok(hub.includes('id: "' + id + '"'));
  assert.match(hub, /task: "persona_status"/);
  assert.match(hub, /function isUnlocked\(assistant\)/);
  assert.match(hub, /assistant\.pro === "buyer" \? state\.proBuyer : state\.proSeller/);
  assert.match(edge, /\["macy","ulyss"\]\.includes\(assistantPersona\)/);
  assert.match(edge, /assistantPersona === "photo_pro" && !isProSeller/);
  assert.ok(billing.includes("buyer_macy"));
  assert.ok(billing.includes("seller_ulyss"));
});
test("l’ancienne page Studio redirige vers le panneau intégré et n’expose plus d’iframe", () => {
  const worker = site("_worker.js");
  const index = site("index.html");
  const hub = site("ai-hub.js");
  assert.match(worker, /u\.pathname === "\/ai-studio"/);
  assert.match(worker, /searchParams\.set\("open-ai", "1"\)/);
  assert.doesNotMatch(worker, /VALEX_AI_STUDIO_HTML|studioCSP/);
  assert.doesNotMatch(index, /ai-studio-entry\.js/);
  assert.match(hub, /get\("open-ai"\) === "1"/);
});
test("Mobile chat compresses large photos before the private 5 MB storage upload", () => {
  const html = site("index.html");
  assert.ok(html.includes('accept="image/*,audio/*,.xlsx,.xls,.csv'));
  assert.ok(html.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
  assert.ok(html.includes("isMessageSpreadsheet"));
  assert.ok(html.includes("image/heic"));
  assert.ok(html.includes("MAX_MESSAGE_IMAGE_INPUT=20*1024*1024"));
  assert.ok(html.includes("MAX_MESSAGE_IMAGE_UPLOAD=5*1024*1024"));
  assert.ok(html.includes("uploadFile=(audio||spreadsheet)?file:await shrink(file,1600)"));
  assert.ok(html.includes("attachment_mime:uploadMime"));
  assert.ok(html.includes("attachment_size_bytes:uploadFile?uploadFile.size:null"));
  assert.ok(html.includes("Format non pris en charge."));
});


test("Buyer wallet canonical asset redirects remain embeddable inside the SPA", () => {
  const worker = site("_worker.js");
  assert.ok(worker.includes('u.pathname === "/buyer-wallet.html" || u.pathname === "/buyer-wallet" || u.pathname === "/buyer-wallet/"'));
  assert.ok(worker.includes('headers.set("x-frame-options", "SAMEORIGIN")'));
  assert.ok(worker.includes(`policy.replace("frame-ancestors 'none'", "frame-ancestors 'self'")`));
});


test("les conversations IA sont enregistrées dans Supabase sans stockage local des messages", () => {
  const agent = site("agent.js");
  const hub = site("ai-hub.js");
  const support = site("support.js");
  const staff = site("support-staff.js");
  assert.match(agent, /import ["']\.\/ai-hub\.js(?:\?[^"']*)?["']/);
  assert.match(hub, /from\("ai_conversations"\)/);
  assert.match(hub, /from\("ai_conversation_messages"\)/);
  assert.match(hub, /\.insert\(userRow\)/);
  assert.match(hub, /conversation_id: conversation\.id/);
  assert.match(hub, /assistant_mode: "auto"/);
  assert.match(hub, /enableAssistantSwitching/);
  assert.match(hub, /update\(\{ assistant_mode: "auto" \}\)/);
  assert.match(hub, /import_legacy_ai_history/);
  assert.match(hub, /rows\.slice\(i, i \+ 1\)/);
  assert.match(hub, /caps each JSON payload at 1 MB/);
  assert.match(hub, /rpc\("my_credits"\)/);
  assert.match(hub, /from\("credit_packs"\)/);
  assert.doesNotMatch(hub, /localStorage\.setItem|sessionStorage\.setItem/);
  assert.match(support, /rpc\("support_ai_open"/);
  assert.match(support, /rpc\("support_ai_save"/);
  assert.match(support, /export async function removeAttachment/);
  assert.ok(staff.includes('const THREAD_COLUMNS = COLUMNS + ",ai_transcript";'));
  assert.ok(staff.includes("head.data.ai_transcript"));
});
test("AI hub enforces persisted roles, trusted history, and QG MFA",()=>{
 const ai=repoFile("supabase/functions/valex-ai/index.ts");
 const guardMigration=repoFile("supabase/migrations/20261210011921_harden_ai_guard_events_admin_mfa.sql");
 assert.ok(ai.includes('"persona_status"'));
 assert.ok(ai.includes('ownedConversation.assistant_mode !== "auto" && ownedConversation.assistant_mode !== expectedMode'));
 assert.ok(!ai.includes('body.assistant_mode === "auto"'));
 assert.ok(ai.includes('h.role === "user"'));
 assert.ok(ai.includes('qgClient.rpc("is_admin")'));
 assert.ok(ai.includes('qgClient.rpc("current_aal")'));
 assert.ok(ai.includes("/\\s/.test(token)"));
 assert.ok(guardMigration.includes("USING (public.is_admin())"));
});


test("les demandes d'assistance permettent les pièces jointes et le transfert IA", () => {
  const html = site("index.html");
  const support = site("support.js");
  const staff = site("support-staff.js");
  assert.match(html, /id="spFile"/);
  assert.match(html, /MP\.uploadAttachment/);
  assert.match(html, /MP\.escalateToHuman/);
  assert.match(html, /data-staff-att/);
  assert.match(support, /export async function uploadAttachment/);
  assert.ok(staff.includes('clean.startsWith(id + "/")'));
  assert.match(staff, /createSignedUrl\(clean, 600\)/);
});


test("les personas VAlex sont déclarées dans le panneau IA intégré", () => {
  const hub = site("ai-hub.js");
  assert.match(hub, /name: "Maky"/);
  assert.match(hub, /name: "Vira"/);
  assert.match(hub, /name: "Macy"/);
  assert.match(hub, /name: "Ulyss"/);
  assert.match(hub, /name: "Luma"/);
  assert.match(hub, /name: "Luma Pro"/);
  assert.match(hub, /VAlex Pro/);
});
test("les préférences Analytics restent accessibles depuis la politique de confidentialité sans bouton flottant", () => {
  const analytics = site("firebase-analytics.js");
  assert.doesNotMatch(analytics, /id\s*=\s*['"]va-analytics-settings|#va-analytics-settings/);
  assert.match(analytics, /data-va-analytics-settings/);
  assert.match(analytics, /renderBanner\(true\)/);
});


test("les fonctions SQL imposent 18 ans pour ouvrir une boutique et passer commande", () => {
  const migration = repoFile("supabase/migrations/20261210182944_enforce_adult_age_for_shop_and_orders.sql");
  const html = site("index.html");
  assert.equal((migration.match(/age >= 18/g) || []).length, 2);
  assert.match(migration, /Vous devez confirmer que vous avez au moins 18 ans pour ouvrir une boutique/);
  assert.match(migration, /Vous devez confirmer que vous avez au moins 18 ans pour passer une commande/);
  assert.match(html, /id="googleFinishCard"/);
  assert.match(html, /id="googleFinishSave"/);
  assert.match(html, /id="gfAge"/);
  assert.match(html, /age<18/);
});

test("la CSP autorise les photos de profil Google sur les pages et le Worker", () => {
  const headers = repoFile("site/_headers");
  const worker = repoFile("site/_worker.js");
  assert.match(headers, /img-src[^;]*https:\/\/lh3\.googleusercontent\.com/);
  assert.match(worker, /img-src[^;]*https:\/\/lh3\.googleusercontent\.com/);
});

test("la récupération VAlex utilise un code alphanumérique et une fonction serveur dédiée", () => {
  const ui = site("index.html");
  const edge = repoFile("supabase/functions/valex-password-reset/index.ts");
  const migration = repoFile("supabase/migrations/20261210185257_valex_password_reset_alphanumeric_otp.sql");
  assert.match(ui, /valex-password-reset/);
  assert.match(ui, /pattern="\[A-Za-z0-9\]\{6\}"/);
  assert.match(ui, /action:'request'/);
  assert.match(ui, /action:'verify'/);
  assert.match(ui, /action:'set-password'/);
  assert.match(edge, /crypto\.getRandomValues/);
  assert.match(edge, /valex_password_reset_issue/);
  assert.match(edge, /valex_password_reset_verify/);
  assert.match(edge, /valex_password_reset_claim/);
  assert.match(edge, /valex_password_reset_finish/);
  assert.match(edge, /vault_get/);
  assert.match(edge, /BREVO_API/);
  assert.match(edge, /Veuillez attendre au moins 60 secondes/);
  assert.match(migration, /gen_salt\('bf', 12\)/);
  assert.match(migration, /interval '10 minutes'/);
  assert.match(migration, /attempts < 5/);
  assert.match(migration, /coalesce\(p_code, ''\)/);
  assert.match(migration, /delete from private\.password_reset_sessions/);
  assert.match(migration, /to service_role/);
  assert.doesNotMatch(migration, /grant execute[^;]+to anon/i);
});



test("les trois animations et le chargement global flouté sont intégrés", () => {
  const html = site("index.html");
  const animation = site("loading-animations.js");
  const styles = site("loading-animations.css");
  assert.match(html, /class="va-loading-mark va-loading-mark--draw"/);
  assert.doesNotMatch(html, /va-boot-login|va-boot-trace|va-boot-word/);
  assert.ok(html.includes("loading-animations.css?v=20261226-skeleton-flow1"));
  assert.ok(html.includes("loading-animations.js?v=20261226-skeleton-flow1"));
  assert.match(animation, /function replaceBootSplash\(\)/);
  assert.match(animation, /boot\.replaceChildren\(splash\)/);
  assert.match(animation, /function disconnectPageLoaderObserver\(\)/);
  assert.match(animation, /disconnectPageLoaderObserver\(\)/);
  const pageLoader = animation.slice(animation.indexOf("function showPageLoader()"), animation.indexOf("function isOverlayRoute(hash)"));
  assert.ok(pageLoader.includes("hidePageLoader(token), 520"));
  assert.ok(pageLoader.includes("hidePageLoader(token), 5000"));
  assert.doesNotMatch(pageLoader, /new MutationObserver/);
  assert.match(animation, /function isOverlayRoute\(hash\)/);
  assert.match(animation, /route === "assistant" \|\| route === "portefeuille"/);
  assert.match(animation, /window\.addEventListener\("hashchange", handleHashChange, true\)/);
  assert.match(animation, /window\.addEventListener\("focus", resetGoogleButtonOnReturn\)/);
  assert.match(animation, /document\.addEventListener\("visibilitychange", resetGoogleButtonOnReturn\)/);
  assert.match(animation, /explicitMode/);
  assert.match(animation, /const mode = isOrder \? "fill" : explicitMode \|\| \(isLogin \? "draw" : "swing"\)/);
  assert.match(styles, /va-loading-mark--swing/);
  assert.match(styles, /va-loading-mark--draw/);
  assert.match(styles, /va-loading-mark--fill/);
  assert.match(styles, /backdrop-filter:blur\(9px\)/);
});

test("la création de boutique explique clairement le conflit de numéro et respecte la langue choisie", () => {
  const html = site("index.html");
  const locale = site("locale.js");
  assert.match(html, /ce numéro est déjà associé à une autre boutique|shops_phone_normalized_uq/i);
  assert.match(html, /window\.VAlexLocale\.translate\(msg\)/);
  assert.match(html, /Chaque numéro de contact ne peut être associé qu’à une seule boutique VAlex/);
  assert.match(locale, /Yon nimewo kontak pa ka asosye ak plis pase yon sèl boutik VAlex/);
  assert.match(locale, /Nimewo sa a deja asosye ak yon lòt boutik/);
});

test("le service worker invalide le cache précédent et précache les animations (cache v112)", () => {
  const worker = site("sw.js");
  assert.match(worker, /const CACHE = "valex-static-v115"/);
  const embedded = site("_worker.js");
  assert.ok(embedded.includes("valex-static-v115"), "Worker must serve the current PWA cache version");
  const embeddedStart = embedded.indexOf("const VALEX_SW_SOURCE=");
  const embeddedEnd = embedded.indexOf(";\n\n/* R2 video pipeline", embeddedStart);
  assert.ok(embeddedStart >= 0 && embeddedEnd > embeddedStart, "Worker embeds its service worker source");
  const embeddedSource = embedded.slice(embeddedStart + "const VALEX_SW_SOURCE=".length, embeddedEnd);
  assert.equal(JSON.parse(embeddedSource), worker, "Worker serves the same service worker as site/sw.js");
  assert.ok(embedded.includes("PUBLIC_IMAGE_CACHE"), "Worker must serve the public image cache handler");
  assert.ok(embedded.includes("PUBLIC_MEDIA_PATH"), "Worker must serve the approved public media path guard");
  assert.ok(embedded.includes("/partner-dashboard.css?v=20261225-breathing1"));
  assert.ok(embedded.includes("/partner-dashboard.js?v=20261219-session-guard1"));
  assert.ok(embedded.includes("/account-messaging.css?v=20261224-chat-invite1"));
  assert.match(worker, /"\/loading-animations\.css\?v=20261226-skeleton-flow1"/);
  assert.match(worker, /"\/loading-animations\.js\?v=20261226-skeleton-flow1"/);
});

test("la route IA ouvre le panneau et conserve le composeur visible avec pièces jointes", () => {
  const hub = site("ai-hub.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  assert.ok(hub.includes('location.hash === "#/assistant"'));
  assert.match(hub, /window\.addEventListener\("hashchange"/);
  assert.match(hub, /vahub-composer\{display:flex!important;flex:0 0 auto/);
  assert.match(hub, /id="vahub-photo-btn" aria-label="Joindre une image"/);
  assert.match(hub, /body\.image = state\.photoData/);
  assert.match(edge, /let photoContext = ""/);
  assert.match(edge, /Image jointe : /);
});


test("les photos privées restent invisibles au public et prévisualisables par le vendeur", () => {
  const html = site("index.html");
  const migration = repoFile("supabase/migrations/20261211004000_public_catalog_only_approved_product_images.sql");
  const backfill = repoFile("supabase/migrations/20261211004500_backfill_staged_product_media_links.sql");
  const deletedGuard = repoFile("supabase/migrations/20261211005000_exclude_deleted_media_from_public_catalog.sql");
  assert.match(migration, /SECURITY DEFINER/);
  assert.match(migration, /catalog_media_path_is_public/);
  assert.match(migration, /GRANT EXECUTE[^;]+TO anon, authenticated/i);
  assert.match(migration, /security_invoker\s*=\s*true/i);
  assert.match(backfill, /m\.product_id IS NULL/);
  assert.match(backfill, /p\.shop_id = m\.shop_id/);
  assert.match(backfill, /count\(DISTINCT pi\.product_id\)/);
  assert.match(html, /STAGED_MEDIA_ASSETS\.set\(a\.storage_path,a\.id\)/);
  assert.match(html, /expectedStaged/);
  assert.match(html, /createSignedUrl\(a\.storage_path,300\)/);
  assert.match(html, /await hydrateStagedMediaPreviews\(storedImages\.map\(im=>im\.storage_path\)\)/);
  assert.match(html, /from\('catalog_products'\)\.select\('image_paths'\)/);
  assert.match(deletedGuard, /m\.deleted_at IS NULL/);
  assert.match(html, /list\.forEach\(path=>\{STAGED_MEDIA_URLS\.delete\(path\)/);
  assert.match(html, /if\(asset\.bucket!==\x27media-staging\x27\)continue/);
  assert.match(html, /const routeToken=location\.hash/);
});


test("la fiche produit active hydrate les médias staged du vendeur et filtre les médias publics", () => {
  const html = site("index.html");
  const productHeader = html.indexOf("/* ---------- FICHE PRODUIT ---------- */");
  const activeStart = html.indexOf("V.product=async function(id){", productHeader);
  assert.ok(productHeader >= 0 && activeStart > productHeader, "définition principale de V.product introuvable");
  const activeRoute = html.slice(activeStart);
  assert.ok(activeRoute.includes("await hydrateStagedMediaPreviews(storedImages.map(im=>im.storage_path))"));
  assert.ok(activeRoute.includes("from('catalog_products').select('image_paths')"));
  assert.ok(activeRoute.includes("const routeToken=location.hash"));
  assert.ok(html.includes("hydrateStagedMediaPreviews((data||[]).flatMap"));
});;;


test("l’espace partenaires est relié au backend seller_partner sans jeu de démonstration", () => {
  const dashboard = site("partner-dashboard.js");
  for (const rpc of ["seller_partner_dashboard_summary", "seller_partner_commission_history", "seller_partner_invite_create", "seller_partner_invitation_decide", "seller_partner_permissions_set", "seller_partner_revoke", "seller_partner_invitation_cancel"]) {
    assert.ok(dashboard.includes(rpc), "RPC manquante : " + rpc);
  }
  assert.ok(!dashboard.includes("const DEMO"));
  assert.ok(!dashboard.includes("window.ValexPartnersAPI"));
});

test("les espaces propriétaire et partenaire possèdent des rubriques séparées", () => {
  const dashboard = site("partner-dashboard.js");
  for (const label of ["Vue d’ensemble", "Collaborations", "Boutiques", "Invitations", "Commissions", "Règles & accès", "Mes contrats"]) {
    assert.ok(dashboard.includes(label), "rubrique manquante : " + label);
  }
  for (const view of ["renderOverview", "renderCollaborations", "renderInvitations", "renderShops", "renderContracts", "renderCommissions", "renderRules"]) {
    assert.ok(dashboard.includes("function " + view), "vue manquante : " + view);
  }
});

test("un e-mail d’invitation distingue l’acceptation du service e-mail de la livraison réelle", () => {
  const dashboard = site("partner-dashboard.js");
  const mailer = repoFile("supabase/functions/valex-influencer-mailer/index.ts");
  assert.ok(dashboard.includes('client.functions.invoke("valex-influencer-mailer"'));
  assert.ok(dashboard.includes("sent.data.ok !== true"));
  assert.ok(dashboard.includes("Le service e-mail a accepté le message"));
  assert.ok(dashboard.includes("check_partner_email_status"));
  assert.ok(mailer.includes("x-client-info"));
  assert.ok(mailer.includes("email_status: \"accepted_by_provider\""));
  assert.ok(mailer.includes("delivery_confirmed: false"));
  assert.ok(mailer.includes("email_status: \"failed\""));
});

test("les permissions et la révocation passent par les RPC du serveur", () => {
  const dashboard = site("partner-dashboard.js");
  assert.ok(dashboard.includes("seller_partner_permissions_set"));
  assert.ok(dashboard.includes("seller_partner_revoke"));
  for (const forbidden of ["Accéder aux paiements", "coordonnées bancaires", "Transférer la propriété", "S’accorder soi-même des autorisations"]) {
    assert.ok(dashboard.includes(forbidden), "limite de sécurité manquante : " + forbidden);
  }
});

test("les boutiques partenaires publiques doivent être approuvées et actives", () => {
  const dashboard = site("partner-dashboard.js");
  assert.ok(dashboard.includes('shop.status === "approved" && shop.is_active !== false'));
  assert.ok(dashboard.includes('"#/boutique/"'));
  assert.ok(dashboard.includes('"#/devenir-vendeur"'));
});

test("le design partenaires dispose d’une navigation responsive dédiée", () => {
  const styles = site("partner-dashboard.css");
  for (const selector of [".partner-shell", ".partner-desktop-nav", ".partner-side-nav", ".partner-drawer", ".partner-statgrid", ".partner-permission-grid"]) {
    assert.ok(styles.includes(selector), "style manquant : " + selector);
  }
  assert.doesNotMatch(styles, /\.partner-nav(?:__item)?\b/);
  assert.ok(styles.includes("@media(max-width:900px)"));
  assert.ok(styles.includes("@media(max-width:560px)"));
});

test("le portail partenaire utilise les opérations sécurisées de contexte, catalogue, commandes, contenu et statistiques", () => {
  const dashboard = site("partner-dashboard.js");
  for (const rpc of ["seller_partner_shop_context", "seller_partner_shop_orders", "seller_partner_shop_content_update", "influencer_shop_views"]) {
    assert.ok(dashboard.includes(rpc), "RPC manquante : " + rpc);
  }
  for (const page of ["renderCatalogue", "renderOrders", "renderContent", "renderMetrics", "renderRights"]) {
    assert.ok(dashboard.includes("function " + page), "page manquante : " + page);
  }
});

test("l’éditeur vendeur est limité au contexte partenaire et respecte les permissions", () => {
  const app = site("index.html");
  assert.ok(app.includes("window.VAlexPartnerBridge"));
  assert.ok(app.includes("seller_partner_shop_context"));
  assert.ok(app.includes("S.partnerContext && seg!=='produits'"));
  assert.ok(app.includes("partnerPerms.has('products.create')"));
  assert.ok(app.includes("partnerPerms.has('products.update')"));
  assert.ok(app.includes("partnerPerms.has('media.manage')"));
  assert.ok(app.includes("partnerPerms.has('products.delete')"));
  assert.ok(app.includes("status = p ? p.status : 'draft'"));
});

test("le module partenaire ne donne pas accès aux pages vendeur financières", () => {
  const app = site("index.html");
  assert.ok(app.includes("if(S.partnerContext && seg!=='produits')"));
  assert.ok(app.includes("if(S.partnerContext) $('#tabbar').classList.add('hidden')"));
  assert.ok(app.includes("S.shop = data.shop"));
  assert.ok(app.includes("S.shop=S.partnerContext.originalShop||null"));
});

test("le portail partenaire ne duplique pas la messagerie et sépare la gestion propriétaire", () => {
  const dashboard = site("partner-dashboard.js");
  const programs = site("account-programs.js");
  assert.ok(dashboard.includes('const OWNER_ROUTE = "#/espace-partenaires/gestion"'));
  assert.ok(dashboard.includes('const PARTNER_ROUTE = "#/espace-partenaires"'));
  assert.ok(!dashboard.includes('["messages", "Messages"]'));
  assert.ok(!dashboard.includes("function renderMessages"));
  assert.ok(dashboard.includes("Renvoyer l’e-mail") || dashboard.includes("Réessayer l’envoi"));
  assert.ok(dashboard.includes("seller_partner_invitation_cancel"));
  assert.ok(dashboard.includes("seller_partner_invite_create"));
  assert.match(programs, /#\/espace-partenaires\/api/);
  assert.doesNotMatch(programs, /#\/espace-partenaires(?!\/api)/);
});


test("les invitations suivent les étapes e-mail, acceptation et activation des droits", () => {
  const dashboard = site("partner-dashboard.js");
  const migration = repoFile("supabase/migrations/20261211135000_seller_partner_email_delivery_tracking.sql");
  for (const step of ["E-mail pris en charge", "E-mail livré", "Contrat accepté", "Droits attribués", "Accès activé"]) {
    assert.ok(dashboard.includes(step), "étape manquante : " + step);
  }
  for (const field of ["email_status", "email_message_id", "email_delivered_at", "email_error"]) {
    assert.ok(migration.includes(field), "champ de suivi manquant : " + field);
  }
});

test("les ressources partenaires sont versionnées et le cache PWA est invalidé", () => {
  const html = site("index.html");
  const sw = site("sw.js");
  assert.ok(html.includes("/partner-dashboard.js?v=20261219-session-guard1"));
  assert.ok(html.includes("/partner-dashboard.css?v=20261225-breathing1"));
  assert.ok(sw.includes('const CACHE = "valex-static-v115"'));
  assert.ok(sw.includes("/partner-dashboard.css?v=20261225-breathing1"));
});

test("les boutiques propriétaires renvoient vers la gestion boutique existante", () => {
  const dashboard = site("partner-dashboard.js");
  assert.ok(dashboard.includes('link("Gérer la boutique", "#/ma-boutique"'));
});

test("les statistiques de ventes publiques ne révèlent pas les boutiques privées", () => {
  const migration = repoFile("supabase/migrations/20261212050000_harden_public_shop_sales_visibility.sql");
  const aggregateMigration = repoFile("supabase/migrations/20261212060000_restrict_public_aggregate_helpers.sql");
  assert.match(migration, /sh\.status = 'approved'/);
  assert.match(migration, /sh\.is_active = true/);
  assert.match(migration, /sh\.is_demo = false/);
  assert.match(migration, /sh\.owner_id = v_uid/);
  assert.match(migration, /public\.is_admin\(\)/);
  assert.match(migration, /private\.take_limit\('shop_sales'/);
  assert.match(aggregateMigration, /public\.product_visible\(pid\)/);
  assert.match(aggregateMigration, /public\.product_visible\(p\)/);
  assert.match(aggregateMigration, /public\.shop_is_public\(s\)/);
  assert.match(aggregateMigration, /NOT v_can_view_internal/);
  assert.match(aggregateMigration, /sh\.status::text = 'approved'/);
  const profilePrivacy = repoFile("supabase/migrations/20261212070000_public_profile_hidden_shop_privacy.sql");
  assert.match(profilePrivacy, /sh\.id IS NULL OR NOT \(sh\.is_active AND sh\.status::text = 'approved'\)/);
});

test("les droits de création, suppression et photos exigent aussi le droit de modification", () => {
  const dashboard = site("partner-dashboard.js");
  const migration = repoFile("supabase/migrations/20261211120731_seller_partner_permission_dependencies.sql");
  assert.ok(dashboard.includes('inputMap["products.update"].checked = true'));
  assert.ok(dashboard.includes('if (key === "products.update" && !input.checked)'));
  assert.ok(migration.includes("La modification du catalogue est requise pour créer, supprimer ou gérer les photos des produits."));
});


test("la boutique rejetée peut être renvoyée à la modération sans être publiée automatiquement", () => {
  const dashboard = site("partner-dashboard.js");
  const migration = repoFile("supabase/migrations/20261211121220_seller_partner_shop_review_submission.sql");
  assert.ok(dashboard.includes("seller_partner_shop_submit_for_review"));
  assert.ok(dashboard.includes("Renvoyer en validation"));
  assert.ok(migration.includes("v_shop.status <> 'rejected'"));
  assert.ok(migration.includes("set status = 'pending'"));
  assert.ok(migration.includes("never approves") || migration.includes("never approves or directly publishes"));
});


test("Worker uses local MonCash/NatCash assets and never falls back to stale Pro prices", () => {
  const worker = repoFile("site/_worker.js");
  assert.ok(worker.includes("/moncash.svg"));
  assert.ok(worker.includes("/natcash.svg"));
  assert.doesNotMatch(worker, /play-lh\\.googleusercontent\\.com/);
  assert.doesNotMatch(worker, /PLAN_FALLBACK|price_gds:2000|price_gds:3500/);
  assert.match(worker, /Les tarifs VAlex Pro sont temporairement indisponibles/);
  assert.match(worker, /Acheteur partagé : 3 000 GDS\/30 jours/);
  assert.match(worker, /Vendeur partagé : 10 000 GDS\/30 jours/);
});


test("le tableau de bord partenaire s'ouvre en panneau coulissant depuis la droite", () => {
  const dashboard = site("partner-dashboard.js");
  const styles = site("partner-dashboard.css");
  assert.ok(dashboard.includes("partner-menu-trigger"));
  assert.ok(dashboard.includes("setDashboardDrawer(true)"));
  assert.ok(dashboard.includes("partner-drawer-layer"));
  assert.ok(dashboard.includes("partner-drawer__back"));
  assert.ok(dashboard.includes("aria-expanded"));
  assert.ok(styles.includes(".partner-drawer-layer.is-open .partner-drawer{transform:translateX(0)}"));
  assert.ok(styles.includes("right:10px"));
  assert.ok(styles.includes(".partner-desktop-nav"));
  assert.ok(styles.includes("grid-template-columns:236px minmax(0,1fr)"));
});

test("les indicateurs et le parcours partenaire proviennent des données réelles du compte", () => {
  const dashboard = site("partner-dashboard.js");
  for (const field of ["inv.sent", "inv.accepted", "inv.pending", "a.active_seller", "a.active_partner", "c.seller_orders", "c.partner_orders", "c.partner_pending_cents", "c.partner_credited_cents"]) {
    assert.ok(dashboard.includes(field), "indicateur réel manquant : " + field);
  }
  assert.ok(dashboard.includes("PARCOURS RÉEL"));
  assert.doesNotMatch(dashboard, /Commission contractuelle : 5 %|\["Commission partenaire", "5 %"\]|\["Durée initiale", "365 jours"\]/);
});

test("la recharge acheteur récupère une session Kobara avec la même clé avant toute nouvelle tentative", () => {
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  const wallet = site("buyer-wallet.js");
  const page = site("buyer-wallet.html");
  assert.ok(edge.includes("KOBARA_WALLET_TOPUP_REPLAY_RECOVERED"));
  assert.ok(edge.includes('"Idempotency-Key":"valex-buyer-wallet-"+active.id'));
  assert.ok(edge.includes('replayResponse.status===400||replayResponse.status===422'));
  assert.ok(edge.includes('idempotencyKey=crypto.randomUUID()'));
  assert.ok(wallet.includes("response.clone().json()"));
  assert.ok(wallet.includes("serverMessage||data?.error||error.message"));
  assert.ok(page.includes("buyer-wallet.js?v=20261227-card-topup1"));
});


test("les itérations DOM multiples utilisent querySelectorAll et jamais querySelector", () => {
  const html = site("index.html");
  assert.doesNotMatch(html, /(^|[^$])\$\(['"][^)]*?\)\.forEach\s*\(/m);
  assert.match(html, /\$\$\('#nav a\.item'\)\.forEach\(/);
  assert.match(html, /\$\$\('.pitem'\)\.forEach\(/);
  assert.match(html, /\$\$\('#vlist input'\)\.forEach\(/);
  assert.match(html, /\$\$\('#subs \.chip'\)\.forEach\(/);
  assert.match(html, /\$\$\('.lrow'\)\.forEach\(/);
  assert.match(html, /\$\$\('\[data-staff-att\]'\)\.forEach\(/);
});


test("les alertes du moniteur sont envoyées aux administrateurs par push avec déduplication", () => {
  const migration = repoFile("supabase/migrations/20261212002240_route_monitor_alerts_to_admin_web_push.sql");
  assert.match(migration, /INSERT INTO public\.notifications/);
  assert.match(migration, /JOIN public\.profiles p ON p\.role = 'admin'/);
  assert.match(migration, /ON CONFLICT \(dedupe_key\) DO NOTHING/);
  assert.match(migration, /'url', '\/#\/qg'/);
  assert.match(migration, /last_notified_at = COALESCE\(a\.last_notified_at, now\(\)\)/);
});


test("le moniteur alerte les recharges bloquées et les tickets sans première réponse", () => {
  const migration = repoFile("supabase/migrations/20261212002427_monitor_wallet_topups_and_unanswered_support.sql");
  assert.match(migration, /'wallet_topups_stale'/);
  assert.match(migration, /public\.buyer_wallet_topups/);
  assert.match(migration, /status in \('pending','review'\)/);
  assert.match(migration, /'support_unanswered'/);
  assert.match(migration, /public\.support_tickets/);
  assert.match(migration, /first_response_at is null/);
  assert.match(migration, /sla_due_at < now\(\)/);
});


test("le moniteur signale les avis faibles non traités", () => {
  const migration = repoFile("supabase/migrations/20261212002823_monitor_unanswered_low_rating_feedback.sql");
  assert.match(migration, /'feedback_unanswered'/);
  assert.match(migration, /public\.feedback/);
  assert.match(migration, /status = 'new'/);
  assert.match(migration, /rating <= 2/);
  assert.match(migration, /created_at < now\(\) - interval '24 hours'/);
});


test("les médias non approuvés restent privés dans le catalogue, la boutique et le panier", () => {
  const migration = repoFile("supabase/migrations/20261212003058_filter_unapproved_shop_media_from_public_catalog.sql");
  assert.match(migration, /m\.bucket IN \('product-images', 'shop-logos'\)/);
  assert.match(migration, /CASE\s+WHEN catalog_media_path_is_public\(s\.logo_url\)\s+THEN s\.logo_url\s+ELSE NULL::text\s+END AS shop_logo/);
  const html = site("index.html");
  assert.ok(html.includes("sb.rpc('catalog_media_path_is_public',{p_storage_path:s.logo_url})"));
  assert.ok(html.includes("sb.rpc('catalog_media_path_is_public',{p_storage_path:s.banner_url})"));
  assert.ok(html.includes("sb.from('catalog_products').select('id,image_paths').in('id',productIds)"));
  assert.ok(html.includes("publicPathsByProduct.get(v.products.id)?.has(image.storage_path)"));
});


test("le webhook Kobara suit le format documenté sans exiger des en-têtes non documentés", () => {
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  const start = edge.indexOf("async function webhook(req:Request)");
  const end = edge.indexOf("Deno.serve(async(req:Request)=>{", start);
  const webhook = edge.slice(start, end);
  assert.ok(start >= 0 && end > start);
  for (const marker of [
    "Kobara-Signature",
    'const message=ts+"."+raw;',
    "hmacCandidates(liveSecret,message)",
    "hmacCandidates(testSecret,message)",
    "if(testMatch)",
    'environment:"test"',
    'const env:Env="live"',
    "if(tsHeader&&tsHeader!==ts)",
    "if(evHeader&&evHeader!==eventType)",
    'envHeader&&envHeader!=="live"',
    "event?.event_type",
    "data.id??data.payment_id"
  ]) assert.ok(webhook.includes(marker), "Webhook implementation missing: " + marker);
  assert.doesNotMatch(webhook, /if\(!m\|\|!\["test","live"\]\.includes\(env\)\|\|!evHeader\|\|!tsHeader\)/);
});

test("les champs vidéo et les documents vendeur laissent choisir un fichier sur mobile", () => {
  const html = site("index.html");
  const videoInputs = [...html.matchAll(/<input[^>]*id="(?:vpFile|vpF)"[^>]*>/g)];
  assert.equal(videoInputs.length, 1);
  for (const match of videoInputs) {
    assert.match(match[0], /accept="video\/mp4,video\/webm,video\/quicktime"/);
    assert.doesNotMatch(match[0], /\bcapture\s*=/i);
  }
  assert.match(html, /id="vf_'\+k\+'"\s+accept="image\/\*"\s+class="sr"/);
  assert.doesNotMatch(html, /id="vf_'\+k\+'"\s+accept="image\/\*"\s+capture=/);
  assert.match(html, /id="pCam" accept="image\/\*" capture="environment"/);
});


test("le résumé complet du tableau de bord partenaire n’apparaît que sur Vue d’ensemble", () => {
  const dashboard = site("partner-dashboard.js");
  const html = site("index.html");
  const worker = site("sw.js");

  assert.match(dashboard, /function isOverviewTab\(tab\) \{ return tab === "overview"; \}/);
  assert.match(dashboard, /function pageFrame\([^)]*showIntro = true\)/);
  const frameStart = dashboard.indexOf("function pageFrame(");
  const frameEnd = dashboard.indexOf("\n  function setDashboardDrawer", frameStart);
  assert.ok(frameEnd > frameStart, "pageFrame est isolée");
  const frame = dashboard.slice(frameStart, frameEnd);
  assert.match(frame, /if \(showIntro\)/);

  const renderStart = dashboard.indexOf("renderCurrent = () =>");
  const renderEnd = dashboard.indexOf("\n      };", renderStart);
  assert.ok(renderEnd > renderStart, "fonction renderCurrent trouvée");
  const render = dashboard.slice(renderStart, renderEnd);
  const overviewCall = render.indexOf("renderTopDashboard(layout.content, S.data)");
  assert.ok(overviewCall > 0, "le résumé existe dans le rendu");
  assert.match(render.slice(Math.max(0, overviewCall - 70), overviewCall), /if \(isOverviewTab\(S\.tab\)\)\s*$/);
  assert.equal((render.match(/renderTopDashboard\(layout\.content, S\.data\)/g) || []).length, 1);

  assert.match(html, /src="\/partner-dashboard\.js\?v=20261219-session-guard1"/);
  assert.match(worker, /"\/partner-dashboard\.js\?v=20261219-session-guard1"/);
});

test("le test push utilise la vraie file Web Push et non le canal ntfy legacy", () => {
  const migration = repoFile("supabase/migrations/20261214164528_fix_push_test_to_use_web_push_dispatch.sql");
  assert.match(migration, /create or replace function public\.push_test\(\)/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /perform public\.notify_user\(/i);
  assert.match(migration, /p_kind\s*=>\s*'push_test'/i);
  assert.match(migration, /p_dedupe_key\s*=>/i);
  assert.doesNotMatch(migration, /public\.push_to\(/i);
});


test("l’ouverture d’une boutique pour un compte existant confirme l’âge manquant avant l’appel serveur", () => {
  const html = site("index.html");
  const migration = repoFile("supabase/migrations/20261216222500_confirm_age_for_existing_shop_owners.sql");
  assert.match(html, /ageNeedsConfirm:S\.profile\.age==null/);
  assert.match(html, /id="f_shop_age"/);
  assert.match(html, /id="f_shop_age_confirm"/);
  assert.ok(html.includes("ok=req('#f_shop_age',v=>/^\\d{1,3}$/.test(v)"), "age validation must match digits, not a literal backslash");
  assert.ok(html.includes("const age=Number(d.user.age);"));
  assert.ok(html.includes("const savedAge=Number(S.profile&&S.profile.age);"));
  assert.ok(html.includes("if(ageSaveError)throw ageSaveError;"));
  assert.ok(html.includes("else if(this.role!=='shop-only')"));
  assert.match(html, /ageSaveError/);
  assert.match(html, /L’âge de votre compte n’a pas pu être enregistré/);
  assert.match(html, /sb\.rpc\('confirm_shop_age',\{p_age:age\}\)/);
  assert.match(html, /Vous devez confirmer un âge compris entre 18 et 120 ans/);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.match(migration, /p_age < 18 OR p_age > 120/i);
  assert.match(migration, /WHERE id = me AND age IS NULL/i);
  assert.match(migration, /TO authenticated/i);
});


test("l'ouverture d'une boutique redirige un compte incomplet sans ajouter un second bouton de finalisation Google", () => {
  const html = site("index.html");
  assert.match(html, /function googleAccountNeedsFinish\(user,profile\)/);
  assert.match(html, /function shopAccountCompletionState\(\)/);
  assert.match(html, /valex_shop_account_gate/);
  assert.match(html, /kind==='google'/);
  assert.match(html, /kind==='profile'/);
  assert.match(html, /class="vx-shop-account-gate"/);
  assert.match(html, /role="alert" aria-live="assertive"/);
  assert.match(html, /@keyframes vxShopGateShake/);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /wrapper\.classList\.add\(\x27vx-shop-gate-field\x27\)/);
  assert.match(html, /field\.removeAttribute\(\x27aria-invalid\x27\)/);
  assert.match(html, /refreshShopAccountGateAfterCompletion\(\)/);
  assert.match(html, /if\(shopAccountCompletionState\(\)\)return false/);
  assert.match(html, /if\(!S\.user\|\|S\.shop\)return _b\.call\(this\)/);
  assert.match(html, /scrollIntoView\(\{behavior:'smooth',block:'start'\}\)/);
  assert.match(html, /scrollIntoView\(\{behavior:'smooth',block:'center'\}\)/);
  assert.match(html, /Créez ou connectez-vous à votre compte VAlex/);
  assert.match(html, /complétez votre prénom, votre nom, votre téléphone et votre département/);
  assert.match(html, /id="googleFinishCard"/);
  const gateStart = html.indexOf("function showShopAccountGateNotice()");
  const gateEnd = html.indexOf("function refreshShopAccountGateAfterCompletion()", gateStart);
  assert.ok(gateStart >= 0 && gateEnd > gateStart);
  const gate = html.slice(gateStart, gateEnd);
  assert.doesNotMatch(gate, /Finalisez d’abord votre compte|Finaliser mon compte/);
  assert.doesNotMatch(gate, /google:\{title:/);
  assert.match(html, /V\.account=async function\(\)[\s\S]*?showShopAccountGateNotice\(\)/);
  assert.match(html, /V\.accountInfos=async function\(\)[\s\S]*?showShopAccountGateNotice\(\)/);
});

test("le contrôle de finalisation avant boutique ne traite pas l'adresse ni l'âge manquant comme un profil standard incomplet", () => {
  const html = site("index.html");
  assert.match(html, /const missing=\[\];[\s\S]*?missing\.push\('first_name'\)[\s\S]*?missing\.push\('last_name'\)[\s\S]*?missing\.push\('phone'\)[\s\S]*?missing\.push\('department'\)/);
  assert.doesNotMatch(html, /missing\.push\('address'\)/);
  assert.match(html, /ageNeedsConfirm:S\.profile\.age==null/);
  assert.match(html, /confirm_shop_age/);
});


test("le gestionnaire du formulaire boutique définit son propre état de parcours avant le clic", () => {
  const html = site("index.html");
  assert.match(html, /b_boutique\(\)\{const s=this\.d\.shop,first=this\.role==='shop-only';[\s\S]*?\$\('#nx'\)\.onclick=\(\)=>\{let ok=true;[\s\S]*?if\(first&&this\.d\.user\.ageNeedsConfirm\)/);
  assert.match(html, /if\(this\.role==='shop-only'\|\|\(this\.role==='seller'&&S\.user\)\)this\.finish\(\);\s*else this\.go\(this\.step\+1\)/);
});



test("la creation de boutique bloque les champs invalides avec une alerte detaillee dans le formulaire", () => {
  const html = site("index.html");
  const validation = site("shop-create-validation.js");
  assert.match(html, /shop-create-validation\.js\?v=20261217-shop-errors1/);
  for (const field of ["#f_sn", "#f_ac", "#f_sd", "#f_sc", "#f_sp"]) {
    assert.ok(validation.includes(field), "validation absente pour " + field);
  }
  assert.match(validation, /role", "alert"/);
  assert.match(validation, /aria-live", "assertive"/);
  assert.match(validation, /stopImmediatePropagation/);
  assert.match(validation, /scrollIntoView/);
  assert.match(validation, /MutationObserver/);
  assert.match(validation, /Message de VAlex/);
});
 
test("les noms publics de boutiques peuvent se répéter sans partager la même adresse", () => {
  const migration = repoFile("supabase/migrations/20261217133000_allow_duplicate_shop_display_names_and_lock_slug_generation.sql");
  const guardStart = migration.indexOf("create or replace function public.guard_shop_identity_unique()");
  const guardEnd = migration.indexOf("$function$;", guardStart);
  assert.ok(guardStart >= 0 && guardEnd > guardStart, "garde d'identité boutique trouvée");
  const guard = migration.slice(guardStart, guardEnd);

  assert.match(migration, /drop index if exists public\.shops_name_normalized_uq/i);
  assert.doesNotMatch(guard, /Ce nom de boutique est déjà utilisé|lower\(regexp_replace\(btrim\(s\.name/i);
  assert.match(guard, /Ce numéro est déjà associé à une autre boutique/);
  assert.match(guard, /length\(v_phone\) <> 8/);
  assert.doesNotMatch(migration, /drop index if exists public\.shops_phone_normalized_uq/i);
  assert.match(migration, /shops_slug_key|unique slug index/i);

  assert.match(migration, /pg_advisory_xact_lock\(hashtextextended\('valex:shop-slug-allocation', 0\)\)/i);
  assert.match(migration, /loop\s+exit when not exists\s*\(select 1 from public\.shops where slug = v_slug\)/i);
  assert.match(migration, /left\(v_base, 55\) \|\| '-' \|\| v_n::text/i);
  assert.match(migration, /return jsonb_build_object\([\s\S]*?'shop_id'[\s\S]*?'slug'/i);
});


test("les sélecteurs de variantes vendeur et acheteur utilisent des listes compactes et recherchables", () => {
  const html = site("index.html");
  assert.match(html, /const MAX_PRODUCT_VARIANTS=500/);
  assert.match(html, /data-bgroup="color"/);
  assert.match(html, /data-bgroup="size"/);
  assert.match(html, /data-bsearch="color"/);
  assert.match(html, /data-bsearch="size"/);
  assert.match(html, /data-badd="color"/);
  assert.match(html, /data-badd="size"/);
  assert.match(html, /data-bselect-visible="color"/);
  assert.match(html, /data-bselect-visible="size"/);
  assert.match(html, /id="vColorSearch"/);
  assert.match(html, /id="vSizeSearch"/);
  assert.match(html, /vselect__list/);
  assert.ok(html.includes("#vlist{max-height:720px;overflow-y:auto"));
  assert.ok(html.includes("product_variants("));
  assert.ok(html.includes("variant_id:variantId"));
  assert.ok(html.includes('list="cll"'));
  assert.ok(html.includes('id="cll"'));
  assert.ok(html.includes("Number.isInteger(stock)"));
  assert.ok(html.includes("d.vars.length>MAX_PRODUCT_VARIANTS"));
  assert.ok(html.includes("stock:0,measures"));
  assert.ok(html.includes(".insert(newVariantRows.map(row=>row.payload)).select('id,size,color')"));
  assert.ok(html.indexOf('id="vColor"') < html.indexOf('id="vSize"'));
});


test("les réglages ne montrent plus la langue indisponible et le choix des variantes est compact", () => {
  const html = site("index.html");
  assert.doesNotMatch(html, /Français · Kreyòl bientôt|lgBtn/);
  assert.match(html, /class="variant-toggle"/);
  assert.match(html, /id="hv"/);
  assert.match(html, /class="variant-toggle__copy"/);
  assert.match(html, /\.variant-toggle input\{width:16px;height:16px/);
  assert.match(html, /\.variant-toggle:has\(input:checked\)/);
  assert.match(html, /d\.has_variants=\$\('#hv'\)\?\$\('#hv'\)\.checked:d\.has_variants/);
  assert.match(html, /if\(d\.has_variants\)bindBuilder\(d,paint,collect\)/);
  assert.match(html, /\.pick input\{margin:2px 0 0;accent-color:var\(--pine\);width:17px;height:17px/);
});


test("le formulaire vendeur utilise l’assistant VAlex de publication en trois étapes", () => {
  const html = site("index.html");
  const start = html.indexOf("async productForm(id){");
  const end = html.indexOf("/* ---------- PARRAINAGE ---------- */", start);
  assert.ok(start >= 0 && end > start);
  const form = html.slice(start, end);
  for (const token of [
    "Produit", "Variantes", "Vente",
    'id="productWizardStepper"', 'id="productWizardNext"',
    'id="vxPubPreviewBody"', 'id="pMinQty"',
    "function showWizardStep", "function renderWizardReview",
    "function bindVariantPhotoManager", "moveInjectedWizardSections"
  ]) assert.ok(form.includes(token), "élément de l’assistant manquant : " + token);
  assert.match(form, /sb\.from\('products'\)\.insert\(body\)/);
  assert.match(form, /variant_id:variantId/);
  assert.match(form, /audienceValidationError/);
  assert.match(form, /#vx-composition/);
  assert.match(form, /#vx-delivery-scope/);
  assert.match(form, /partnerPerms\.has\('media\.manage'\)/);
  assert.doesNotMatch(form, /data-t="info"/);
  assert.match(form, /publish\\.hidden=activeWizardStep!==2\\|\\|!!S\\.partnerContext/);
});

test("le Worker relie les outils de publication aux étapes et respecte les droits photo", () => {
  const worker = site("_worker.js");
  assert.match(worker, /productWizardCounter/);
  assert.ok(worker.includes("step===4?") && worker.includes("step===1?"));
  assert.match(worker, /canManageMedia=!S\.partnerContext\|\|partnerPerms\.has/);
  assert.match(worker, /data-vx-step=/);
  assert.match(worker, /vx-auto-category/);
  assert.doesNotMatch(worker, /vx-photo-ai/);
});

test("le service worker invalide le shell antérieur à l’assistant de publication", () => {
  const sw = site("sw.js");
  assert.match(sw, /valex-static-v115/);
});

test("le parcours vendeur présente Produit, Variantes puis Vente", () => {
  const worker = site("_worker.js");
  const html = site("index.html");
  assert.match(html, /title:'Produit'.*title:'Variantes'.*title:'Vente'/s);
  assert.match(html, /Étape 1 sur 3/);
  assert.match(html, /visiblePanes=activeWizardStep===0/);
  assert.ok(worker.includes("title:'Vente'") && worker.includes("?2:1"));
  const form = html.slice(html.indexOf("async productForm(id){"), html.indexOf("/* ---------- PARRAINAGE ---------- */"));
  assert.ok(form.indexOf("sb.from('product_variants').insert") < form.indexOf("sb.from('product_images').insert"));
  assert.match(worker, /vx-publishing-polish/);
  assert.match(worker, /vx-pub-progress__fill/);
});

test("les photos générales et les photos de variantes sont séparées dans deux galeries", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const css = site("app.css");
  assert.match(worker, /shot__media/);
  assert.match(html, /function bindVariantPhotoManager\(\)/);
  assert.match(html, /id="vxVariantPhotoTarget"/);
  assert.match(html, /id="vxVariantPhotoInput"/);
  assert.match(worker, /filter\(entry=>!entry\.im\.variant_id\)/);
  assert.match(css, /\.vx-variant-photo-manager__gallery/);
  assert.doesNotMatch(worker, /data-vx-variant-photo=/);
});

test("la galerie produit accepte plusieurs photos et conserve les téléversements réussis", () => {
  const html = site("index.html");
  const locale = site("locale.js");
  assert.ok(html.includes('id="chooseProductPhotos"'));
  assert.ok(html.includes('id="takeProductPhoto"'));
  assert.ok(html.includes('id="pPh" accept="image/*" multiple class="sr"'));
  assert.ok(html.includes("photoInput.multiple=true"));
  assert.ok(html.includes("Array.from((input&&input.files)||[])"));
  assert.ok(html.includes("setTimeout(()=>{input.value='';},0)"), "the file input is cleared after change events bubble to automatic classification");
  assert.ok(html.includes("productPhotoFailureMessage(error)"));
  assert.ok(html.includes("photoUploadBusy"));
  assert.ok(html.includes("d.imgs.push({id:null,path:path"));
  assert.ok(locale.includes('"Choisir plusieurs photos":"Chwazi plizyè foto"'));
});

test("les options de variantes changent selon la catégorie et acceptent des valeurs personnalisées", () => {
  const worker = site("_worker.js");
  for (const token of [
    "Pointure (EU)","Taille","Âge / taille","Capacité de stockage",
    "Configuration (RAM / stockage)","Contenance","Teinte / nuance","Longueur",
    "Dimensions / format","Édition / format","Taille / dimensions",
    "Type de soin / formule","Discipline / modèle","Matière / finition","variantMeta.sizeOptions",
    "variantMeta.colorOptions","Ajouter ces valeurs"
  ]) assert.ok(worker.includes(token), "configuration de variante manquante : " + token);
  assert.match(worker, /variantConfig/);
});

test("les départements autorisés sont exigés et la fonction de commande bloque une livraison hors zone", () => {
  const worker = site("_worker.js");
  assert.ok(worker.includes("s.departments.includes") && worker.includes("s.deliveryLimit&&(!s.departments.length"));
  assert.ok(worker.includes("host.hidden=!s.deliveryLimit"));
  assert.ok(worker.includes("DEPTS.every"));
  assert.ok(worker.includes("msg.indexOf") && worker.includes("?2:1"));
  const migration = repoFile("supabase/migrations/20261220004500_product_delivery_department_guard.sql");
  assert.match(migration, /pr\.delivery_scope, pr\.delivery_departments/);
  assert.match(migration, /if not p_pickup and coalesce\(v\.delivery_scope,'all'\) = 'limited'/);
  assert.match(migration, /dep = any\(coalesce\(v\.delivery_departments, ARRAY\[\]::text\[\]\)\)/);
  assert.match(migration, /ne peut pas être livré dans le département/);
  assert.match(migration, /not p_pickup/);
});


test("la classification automatique utilise les catégories actives et choisit un identifiant existant", () => {
  const worker = site("_worker.js");
  const edge = repoFile("supabase/functions/valex-ai/index.ts");
  assert.match(worker, /runAutoProductClassification/);
  assert.match(worker, /classify_product/);
  assert.match(worker, /applyAutoProductCategory/);
  assert.match(edge, /task === "classify_product"/);
  assert.match(edge, /\.from\("categories"\)/);
  assert.match(edge, /\.eq\("is_active", true\)/);
  assert.match(edge, /category_id_guess/);
  assert.match(edge, /autre-divers/);
});

test("les boutons de retouche photo et de rédaction IA sont retirés du runtime de publication", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const runtime = "), quote = worker.indexOf('"', start);
  const end = worker.indexOf(" + publicCatalogRuntime;", quote);
  const runtime = JSON.parse(worker.slice(quote, end));
  assert.doesNotMatch(runtime, /vx-photo-ai|runAIClassify|runAIReview|pDescAI|Atelier photo IA/);
});

test("le passage après les photos attend la classification automatique", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const runtime = "), quote = worker.indexOf('"', start);
  const end = worker.indexOf(" + publicCatalogRuntime;", quote);
  const runtime = JSON.parse(worker.slice(quote, end));
  assert.match(runtime, /Classement automatique en cours/);
  assert.match(runtime, /Ajoutez une photo pour classer ce produit automatiquement/);
  assert.match(runtime, /state!=="ready"&&state!=="fallback"/);
});


test("les anciens boutons IA du formulaire produit ne sont plus injectés", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const appReplacements = ");
  const end = worker.indexOf("\n  for (let i=0;i<appReplacements.length;i++)", start);
  assert.ok(start >= 0 && end > start, "table d'injections introuvable");
  const rows = JSON.parse(worker.slice(start + "const appReplacements = ".length, end));
  assert.ok(rows.some(([from, to]) => from === "function aiForProduct(){" && to === "function aiForProduct(){return;"));
  assert.ok(rows.some(([from, to]) => from === "function aiPhotoAdvice(){" && to === "function aiPhotoAdvice(){return;"));
  assert.ok(rows.some(([from, to]) => from.includes('id="productWizardTitle"') && from.includes("Produit") && from === to));
  assert.ok(rows.some(([from, to]) => from.includes('id="pDescAI"') && to === "''+"));
});

test("le Service Worker public est invalidé en version 90", () => {
  const worker = site("_worker.js");
  const sw = site("sw.js");
  assert.match(worker, /valex-static-v115/);
  assert.match(sw, /valex-static-v115/);
  assert.doesNotMatch(worker, /valex-static-v70/);
  assert.doesNotMatch(sw, /valex-static-v70/);
});


test("la progression de publication reste en haut et devient lisible sur mobile", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const runtime = "), quote = worker.indexOf('"', start);
  const end = worker.indexOf(" + publicCatalogRuntime;", quote);
  const runtime = JSON.parse(worker.slice(quote, end));
  assert.match(runtime, /\.vx-pub-progress\{display:flex;flex-direction:column/);
  assert.match(runtime, /\.vx-pub-progress__track\{order:-1/);
  assert.match(runtime, /\.vx-pub-steps\{order:1;display:grid;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
  assert.match(runtime, /@media\(max-width:600px\).*vx-pub-step__label\{display:none!important\}/);
  assert.match(runtime, /\.vx-pub-actions\{position:static/);
});



test("les deux tarifs de livraison sont configurables par département et préservés", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const appReplacements = ");
  const end = worker.indexOf("\n  for (let i=0;i<appReplacements.length;i++)", start);
  assert.ok(start >= 0 && end > start);
  const rows = JSON.parse(worker.slice(start + "const appReplacements = ".length, end));
  const delivery = rows.find(([from]) => from.startsWith("  async delivery(){"));
  assert.ok(delivery);
  assert.match(delivery[1], /Dans votre département/);
  assert.match(delivery[1], /Dans les autres départements/);
  assert.match(delivery[1], /dept_fees:deptFees/);
  assert.match(delivery[1], /fees_may_vary:useDifferent/);
  const upsertStart = delivery[1].indexOf(".upsert({");
  const upsertEnd = delivery[1].indexOf("});", upsertStart);
  const upsert = delivery[1].slice(upsertStart, upsertEnd);
  assert.match(upsert, /dept_fees:deptFees/);
  assert.doesNotMatch(upsert, /dept_fees:\{\}/);
});

test("le calcul des frais utilise le département réel et le supplément produit", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const appReplacements = ");
  const end = worker.indexOf("\n  for (let i=0;i<appReplacements.length;i++)", start);
  const rows = JSON.parse(worker.slice(start + "const appReplacements = ".length, end));
  const ship = rows.find(([from]) => from.startsWith("function shipFor(items,d,dep)"));
  assert.ok(ship);
  assert.match(ship[1], /d\.dept_fees/);
  assert.match(ship[1], /d\.fee_cents/);
  assert.match(ship[1], /ship_fee_cents/);
  assert.match(ship[1], /separate.*zones/);
});

test("le panier et les fiches publiques affichent les frais appliqués à l'acheteur", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("const appReplacements = ");
  const end = worker.indexOf("\n  for (let i=0;i<appReplacements.length;i++)", start);
  const rows = JSON.parse(worker.slice(start + "const appReplacements = ".length, end));
  assert.ok(rows.some(([from,to]) => from.includes("function totals(){let sub=0,ship=0,n=0") && to.includes("shipFor(on,delivery,departmentForEstimate(g))")));
  assert.equal(rows.filter(([from,to]) => from.includes("const dText=del?") && to.includes("Autres départements :")).length, 3);
  assert.ok(rows.some(([from,to]) => from.includes("dfee!=null") && to.includes("shipFor([{products:pr}],dl")));
});

test("les paramètres de livraison sont mis à jour avec le cache public v90", () => {
  const worker = site("_worker.js"), sw = site("sw.js");
  assert.match(worker, /valex-static-v115/);
  assert.match(sw, /valex-static-v115/);
  assert.doesNotMatch(worker, /valex-static-v72/);
  assert.doesNotMatch(sw, /valex-static-v72/);
});


test("le Worker transforme réellement le checkout actuel et échoue sans revenir au paiement vendeur", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const supabase = html.indexOf("supabase.js");
  const scriptStart = html.indexOf("<script>", supabase);
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(supabase >= 0 && scriptStart >= 0 && scriptEnd > scriptStart, "script principal trouvé");
  const inline = html.slice(scriptStart + 8, scriptEnd);

  const checkoutStart = worker.indexOf("const checkoutHandler=");
  const cleanStart = worker.indexOf("function cleanLegacySkeletonAppSource", checkoutStart);
  const patchStart = worker.indexOf("function patchMainInlineScript(source){", cleanStart);
  const productPatchStart = worker.indexOf("function patchProductPublishingUX(source)", patchStart);
  assert.ok(checkoutStart >= 0 && cleanStart > checkoutStart && patchStart > cleanStart && productPatchStart > patchStart,
    "fonctions de transformation du checkout présentes");

  const definitions = worker.slice(checkoutStart, cleanStart) +
    worker.slice(cleanStart, patchStart) +
    worker.slice(patchStart, productPatchStart);
  const transform = new Function("source", definitions + "; return patchMainInlineScript(source);");
  const transformed = transform(inline);

  assert.match(transformed, /checkout_place_order_group/);
  const transformedCheckoutStart = transformed.indexOf("$('#placeIt').onclick=async");
  const transformedCheckoutEnd = transformed.indexOf("\n      };", transformedCheckoutStart);
  const transformedCheckout = transformed.slice(transformedCheckoutStart, transformedCheckoutEnd + 2);
  assert.match(transformedCheckout, /const provider="kobara"/);
  assert.ok(transformedCheckout.includes("rpcParams.p_provider") && transformedCheckout.includes("kobara"));
  assert.match(transformedCheckout, /method!=='moncash'/);
  assert.doesNotMatch(transformedCheckout, /tranzak/);
  assert.ok(worker.includes("provider==='tranzak'?'valex-tranzak':'valex-kobara'"));
  assert.match(transformed, /!ONLINE_PAY\?' disabled':''/);
  assert.doesNotMatch(transformed, /Envoi direct au numéro/);
  assert.match(worker, /console\.error\('\[VALEX checkout patch\]'/);
  assert.match(worker, /throw error;\}try\{value=patchProductPublishingUX/);
});

test("les aperçus de boutiques n'annoncent pas le paiement à la livraison et utilisent le bon type Open Graph", () => {
  const worker = site("_worker.js");
  assert.match(worker, /jsonld && jsonld\["@type"\] === "Product" \? "product" : "website"/);
  assert.doesNotMatch(worker, /paiement à la livraison possible/i);
  assert.match(worker, /productCount = prods\.length === 30/);
  assert.match(worker, /fallback.*no-store/s);
});

test("le bandeau d'installation mémorise le refus pendant quatorze jours", () => {
  const pwa = site("pwa.js");
  assert.match(pwa, /localStorage\.getItem\(DISMISS_KEY\)/);
  assert.match(pwa, /localStorage\.setItem\(DISMISS_KEY, String\(Date\.now\(\)\)\)/);
  assert.match(pwa, /14 \* 24 \* 60 \* 60 \* 1000/);
  assert.doesNotMatch(pwa, /sessionStorage\.(?:getItem|setItem)\(DISMISS_KEY/);
});


test("les boutiques sans article publié ne sont pas listées dans la découverte publique", () => {
  const html = site("index.html");
  const start = html.indexOf("async shopsList(){");
  const end = html.indexOf("/* ---------- FIL VIDÉO", start);
  assert.ok(start >= 0 && end > start, "liste publique des boutiques trouvée");
  const list = html.slice(start, end);
  assert.match(list, /from\('catalog_products'\)/);
  assert.match(list, /select\('shop_id,is_demo'\)/);
  assert.match(list, /shopIdsWithProducts/);
  assert.match(list, /au moins un article publié/);
  assert.doesNotMatch(list, /style="margin-top:4px"Chaque boutique/);

  const home = html.slice(html.indexOf("async home(){"), html.indexOf("async shopsList(){"));
  assert.match(home, /from\('catalog_products'\)/);
  assert.match(home, /shopIdsWithProducts/);

  const worker = site("_worker.js");
  assert.match(worker, /select=id,published_at,shop_id/);
  assert.match(worker, /shops = \(shops \|\| \[\]\)\.filter\(\(shop\) => shopIdsWithProducts\.has\(shop\.id\)\)/);
});


test("le Worker transforme le formulaire vendeur en trois étapes et conserve les tarifs de lots", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const supabase = html.indexOf("supabase.js");
  const scriptStart = html.indexOf("<script>", supabase);
  const scriptEnd = html.indexOf("</script>", scriptStart);
  assert.ok(supabase >= 0 && scriptStart >= 0 && scriptEnd > scriptStart, "script principal trouvé");
  const inline = html.slice(scriptStart + 8, scriptEnd);
  const start = worker.indexOf("function patchProductPublishingUX(source)");
  const end = worker.indexOf("function checkoutScriptHandler()", start);
  assert.ok(start >= 0 && end > start, "transformation du formulaire vendeur trouvée");
  const implementation = worker.slice(start, end);
  const transform = new Function("source", implementation + "; return patchProductPublishingUX(source);");
  const transformed = transform(inline);
  assert.match(transformed, /window\.__VALEX_PRODUCT_PUBLISHING_UX=true;/);
  assert.match(transformed, /title:'Produit'.*title:'Variantes'.*title:'Vente'/s);
  assert.match(transformed, /id="vxVariantPhotoTarget"/);
  assert.doesNotMatch(transformed, /data-vx-variant-photo=/);
  assert.doesNotMatch(transformed, /shotvariant/);
  assert.match(transformed, /vrow__bulk-prices/);
  assert.match(transformed, /Prix total pour 3 pièces/);
  assert.match(transformed, /Prix total pour 12 pièces/);
});

test("les nouveaux parcours de paiement restent verrouillés sur Kobara et MonCash", () => {
  const worker = site("_worker.js");
  const wallet = site("buyer-wallet.js");
  const tranzak = repoFile("supabase/functions/valex-tranzak/index.ts");
  const kobara = repoFile("supabase/functions/valex-kobara/index.ts");
  const start = worker.indexOf("const checkoutHandler=");
  const end = worker.indexOf("const paymentBlock=", start);
  const handler = worker.slice(start, end);
  assert.ok(handler.includes("kobara"));
  assert.ok(handler.includes("rpcParams.p_provider") && handler.includes("kobara"));
  assert.match(handler, /method!=='moncash'/);
  assert.doesNotMatch(handler, /tranzak/);
  assert.match(worker, /const functionName='valex-kobara'/);
  assert.ok(worker.includes("const methods=ONLINE_PAY?['moncash']:[];"));
  assert.ok(wallet.includes('functions.invoke("valex-kobara"'));
  assert.match(wallet, /kobaraAvailable/);
  assert.match(kobara, /method!==["']moncash["']/);
  assert.match(kobara, /amountCents<7500/);
  assert.match(tranzak, /Ce prestataire est en pause/);
  assert.match(wallet, /provider===["']tranzak["']/);
});


test("les tarifs Publisite sont présentés dans des accordéons accessibles", () => {
  const html = site("index.html");
  const css = site("app.css");
  const start = html.indexOf("function adPriceTable()");
  const end = html.indexOf("function adDurationOptions()", start);
  const priceTable = html.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(priceTable, /<div class="ad-price-accordion"/);
  assert.match(priceTable, /<details class="ad-rate"/);
  assert.match(priceTable, /<summary/);
  assert.match(priceTable, /AD_RATES\.map/);
  assert.match(priceTable, /Standard/);
  assert.match(priceTable, /Premium/);
  assert.match(css, /\.ad-price-accordion\{/);
  assert.match(css, /\.ad-rate>summary\{/);
  assert.match(css, /\.ad-rate\[open\]/);
});

test("Publisite affiche le nom du fichier choisi, un aperçu et l'aide du lien interne", () => {
  const html = site("index.html");
  const css = site("app.css");
  const start = html.indexOf("async ads(){");
  const end = html.indexOf("\n  async support(", start);
  const route = html.slice(start, end);

  assert.ok(start >= 0 && end > start);
  assert.match(route, /id="adFileName"/);
  assert.match(route, /id="adFilePreview"/);
  assert.match(route, /id="adFileClear"/);
  assert.match(route, /file\.name/);
  assert.match(route, /URL\.createObjectURL/);
  assert.match(route, /URL\.revokeObjectURL/);
  assert.match(route, /Saisissez un chemin du site VAlex/);
  assert.match(route, /chemin du site VAlex/);
  assert.match(route, /\/boutique\/ma-boutique/);
  assert.match(css, /\.ad-file-preview\{/);
  assert.match(css, /\.ad-file-choice\{/);
});
test("les nouvelles campagnes publicitaires utilisent le portefeuille VAlex; les anciennes gardent seulement leur statut", () => {
  const ads = site("ads.js");
  const createStart = ads.indexOf("export async function createPayment");
  const createEnd = ads.indexOf("export async function paymentStatus", createStart);
  const create = ads.slice(createStart, createEnd);
  const statusStart = createEnd;
  const statusEnd = ads.indexOf("// Alias conservé", statusStart);
  const status = ads.slice(statusStart, statusEnd);

  assert.ok(create.includes('rpc("ad_purchase"'), "les nouvelles pubs se paient depuis le portefeuille");
  assert.doesNotMatch(create, /valex-tranzak|valex-kobara|rememberPendingPayment|clearPendingPayment/);
  assert.ok(status.includes("pendingPaymentProvider(key)"));
  assert.ok(status.includes('provider === "tranzak" ? "valex-tranzak" : "valex-kobara"'));
  assert.match(ads, /function pendingPaymentProvider\(idempotencyKey\)/);
});


test("Kobara advertising attempts use the provider-generated reference and lock ambiguous responses", () => {
  const edge = repoFile("supabase/functions/valex-kobara/index.ts");
  const createStart = edge.indexOf("async function adPaymentCreate");
  const createEnd = edge.indexOf("async function adPaymentStatus", createStart);
  const create = edge.slice(createStart, createEnd);
  const webhookStart = edge.indexOf("async function webhook");
  const webhookEnd = edge.indexOf("Deno.serve(", webhookStart);
  const webhook = edge.slice(webhookStart, webhookEnd);
  assert.match(create, /Idempotency-Key.*valex-ad-/);
  assert.match(create, /payment\.reference\?\?payment\.reference_id/);
  assert.doesNotMatch(create, /VALEX-AD-/);
  assert.doesNotMatch(create, /responseReference!==reference/);
  assert.match(create, /status:"review"/);
  assert.match(webhook, /eventReference\|\|savedReference\|\|paymentId/);
  assert.match(webhook, /valex_ad_payment_attempt_id/);
});


test("password recovery smoke waits for the asynchronous account and category render before filling", () => {
  const smoke = repoFile("scripts/smoke-production.mjs");
  assert.ok(smoke.includes("**/rest/v1/categories**"));
  assert.ok(smoke.includes("__vaLoginViewState"));
  assert.ok(smoke.includes("performance.now() - state.changedAt >= 1000"));
  assert.ok(smoke.includes("login email should persist after startup rendering"));
  assert.ok(smoke.includes("login email should remain after the login intro animation"));
});


test("l'accueil expose les sous-catégories actives qui ont des produits publiés",()=>{
  const html=site("index.html");
  assert.match(html,/S\.rayons\.flatMap\(parent=>\[/);
  assert.match(html,/subsOf\(parent\.id\)\.filter\(child=>real\.some\(p=>p\.category_slug===child\.slug\)\)/);
  assert.match(html,/data-category-level=/);
  assert.match(html,/scroll-snap-type:x proximity/);
  assert.ok(html.includes('.catgrid{grid-auto-flow:row;grid-template-rows:none;grid-template-columns:repeat(auto-fit,minmax(108px,1fr))'));
});

test("le bandeau de confiance reste balayable sur mobile et se repartit sur ordinateur",()=>{
  const html=site("index.html");
  assert.match(html,/\.promise\{[^}]*overflow-x:auto/);
  assert.ok(html.includes('.promise{justify-content:space-between;gap:24px;overflow:hidden'));
  assert.match(html,/\.promise span\{[^}]*white-space:nowrap/);
});


test("le formulaire vendeur regroupe le produit, ses variantes et la vente en trois étapes",()=>{
  const html=site("index.html");
  const worker=site("_worker.js");
  const css=site("app.css");
  assert.match(html,/let tab='info', activeWizardStep=0/);
  assert.match(html,/id="productWizardCounter">Étape 1 sur 3/);
  assert.match(html,/title:'Produit'.*title:'Variantes'.*title:'Vente'/s);
  assert.match(html,/ÉTAPE '\+\(activeWizardStep\+1\)\+' SUR 3/);
  assert.match(html,/visiblePanes=activeWizardStep===0\?\['1','2'\]:activeWizardStep===2\?\['3'\]/);
  assert.match(html,/vx-pub-general-photos/);
  assert.match(html,/id="pMinQty"/);
  assert.match(html,/window\.requestAnimationFrame\(\(\)=>\{[\s\S]*?main\.scrollTo\(\{top:Math\.max\(0,main\.scrollTop\+rect\.top-mainRect\.top-14\),behavior:'smooth'\}\)/);
  assert.match(worker,/title:'Vente',copy:'Prix, livraison et minimum de pièces.'/);
  assert.ok(worker.includes("?2:1"), "le contrôle de livraison pointe vers les étapes Variantes/Vente");
  assert.match(css,/\.vx-variant-photo-manager/);
  assert.match(html,/Ajoutez au moins une photo avant de publier/);
});

test("le formulaire n'affiche plus le supplément par couleur et replie les options de lots",()=>{
  const html=site("index.html");
  const worker=site("_worker.js");
  assert.doesNotMatch(html,/Une couleur coûte plus cher/);
  assert.doesNotMatch(html,/data-pco/);
  assert.match(worker,/vrow__bulk-prices/);
});


test("le compte affiche un squelette dédié avant les requêtes et ignore les réponses d'une ancienne navigation",()=>{
  const html=site("index.html");
  const skeletonStart=html.indexOf("if(kind==='account')");
  const skeletonEnd=html.indexOf("if(kind==='shop')",skeletonStart);
  assert.ok(skeletonStart>=0&&skeletonEnd>skeletonStart);
  const overrideStart=html.indexOf("async account()",html.indexOf("const _origAccount=V.account"));
  const overrideEnd=html.indexOf("async accountInfos(){",overrideStart);
  const account=html.slice(overrideStart,overrideEnd);
  assert.ok(account.indexOf("this.set(skeleton(4,'account'))")>=0);
  assert.ok(account.indexOf("this.set(skeleton(4,'account'))")<account.indexOf("Promise.all"));
  assert.ok(account.includes("window.__VALEX_ROUTE_RENDER_TOKEN__"));
  assert.ok(account.includes("V._accountRenderToken"));
  assert.ok(account.includes("location.hash.split('?')[0]!=='#/compte'"));
  assert.ok(account.includes("S.user.id!==userId"));
  assert.ok(account.includes("(S.shop?.id||null)!==shopId"));
});

 
test("le formulaire de connexion valide les deux champs, expose les erreurs et retourne au QG sur son sous-domaine", () => {
  const html = site("index.html");
  assert.match(html, /\.vlogin__field \.err\{display:none/);
  assert.match(html, /\.vlogin__field\.is-bad \.err\{display:block/);
  assert.match(html, /aria-describedby="liEmError"/);
  assert.match(html, /aria-describedby="liPwError"/);
  assert.match(html, /closest\('\.field,\.vlogin__field'\)/);

  const start = html.indexOf("$('#liGo').onclick=async");
  const end = html.indexOf("$('#forgot').onclick=", start);
  assert.ok(start >= 0 && end > start, "gestionnaire de connexion trouvé");
  const login = html.slice(start, end);
  assert.match(login, /req\('#liEm',validLoginEmail\)/);
  assert.match(login, /req\('#liPw',value=>String\(value\|\|''\)\.length>0\)/);
  assert.ok(login.includes("go(/^qg\\./i.test(location.hostname)?'#/qg':'#/profil/me')"));
});
test("les déconnexions ordinaires ne révoquent pas les autres appareils", () => {
  const html = site("index.html");
  const localLogouts = html.split("sb.auth.signOut({ scope: 'local' })").length - 1;
  const globalLogouts = html.split("sb.auth.signOut({ scope: 'global' })").length - 1;
  assert.equal(localLogouts, 6, "les boutons de déconnexion et le repli local de réinitialisation ferment uniquement la session locale");
  assert.equal(globalLogouts, 1, "la réinitialisation du mot de passe doit conserver la révocation globale");
  assert.equal(html.includes("sb.auth.signOut()"), false, "aucune déconnexion ne doit dépendre de la portée globale implicite");
});
test("l'accueil ne montre que les publications vidéo dont la modération est terminée",()=>{
  const html=site("index.html");
  const queryStart=html.indexOf("sb.from('video_posts').select('id,title,category,created_at')");
  const queryEnd=html.indexOf(".limit(10)",queryStart);
  assert.ok(queryStart>=0&&queryEnd>queryStart,"requête des vignettes vidéo de l'accueil trouvée");
  const query=html.slice(queryStart,queryEnd);
  assert.match(query,/\.eq\('moderation_status','published'\)/);
});
test("le fil vidéo affiche son contenu avant toute reprise IA, quel que soit le mode",()=>{
  const html=site("index.html");
  const start=html.indexOf("async feed(startId)");
  const end=html.indexOf("\n  async ",start+20);
  assert.ok(start>=0&&end>start);
  const feed=html.slice(start,end);
  const recoveryStart=feed.indexOf("const recoverablePosts");
  const renderAt=feed.indexOf("feedL.innerHTML=list.map");
  assert.ok(recoveryStart>=0&&renderAt>recoveryStart);
  assert.ok(!feed.slice(recoveryStart,renderAt).includes("await moderateVideoRequestWithRetry("),
    "le premier rendu ne doit pas attendre le contrôle IA");
  assert.ok(feed.includes("scheduleVideoPostModerationRecovery(recoverablePosts,feedIsCurrent,"));
  assert.ok(feed.includes("const recoveryQuery=S.user"));
  assert.ok(feed.includes("recoveryPosts=recoveryResult.data||[]"));
  assert.ok(feed.lastIndexOf("scheduleVideoPostModerationRecovery")>renderAt);
  const helperStart=html.indexOf("const VIDEO_POST_RECOVERY_COOLDOWN_MS");
  const helperEnd=html.indexOf("let autoModerationSweepShopId",helperStart);
  const helper=html.slice(helperStart,helperEnd);
  for(const required of ["requestAnimationFrame","10*60*1000","videoPostRecoveryInFlight","sessionStorage.getItem","moderateVideoRequestWithRetry({postId:id})"]){
    assert.ok(helper.includes(required),"protection de reprise manquante : "+required);
  }
  assert.ok(html.includes("Ouvrez de nouveau l’onglet Vidéos pour relancer le contrôle en arrière-plan"));
  assert.ok(html.includes("Ouvrez l’onglet Vidéos pour relancer le contrôle en arrière-plan"));
});
test("la reprise vidéo en arrière-plan ne double pas une demande et respecte le cooldown de dix minutes",async()=>{
  const html=site("index.html");
  const start=html.indexOf("const VIDEO_POST_RECOVERY_COOLDOWN_MS");
  const end=html.indexOf("let autoModerationSweepShopId",start);
  assert.ok(start>=0&&end>start);
  const source=html.slice(start,end)+"\nglobalThis.__scheduleVideoPostModerationRecovery=scheduleVideoPostModerationRecovery;";
  const frames=[],timers=[],calls=[],storage=new Map();
  let refreshes=0;
  const sandbox={
    S:{user:{id:"owner-a"}},
    window:{requestAnimationFrame:fn=>frames.push(fn),setTimeout:fn=>{timers.push(fn);return timers.length;}},
    sessionStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
    moderateVideoRequestWithRetry:async({postId})=>{calls.push(postId);return {published:true};},
    console,Date,Number,Set,String,Array
  };
  vm.runInNewContext(source,sandbox,{timeout:1000});
  const posts=[
    {id:"mine-pending",user_id:"owner-a",moderation_status:"pending"},
    {id:"mine-technical",user_id:"owner-a",moderation_status:"quarantined",moderation_categories:["technical_review"]},
    {id:"mine-other-quarantine",user_id:"owner-a",moderation_status:"quarantined",moderation_categories:["policy"]},
    {id:"other-user",user_id:"owner-b",moderation_status:"pending"}
  ];
  sandbox.__scheduleVideoPostModerationRecovery(posts,()=>true,()=>refreshes++);
  assert.equal(calls.length,0,"la reprise ne démarre pas dans le chemin synchrone du rendu");
  assert.equal(frames.length,1,"la reprise attend le prochain frame");
  frames.shift()();
  assert.equal(timers.length,1,"la reprise démarre ensuite dans une tâche différée");
  await timers.shift()();
  assert.deepEqual(calls,["mine-pending","mine-technical"]);
  assert.equal(refreshes,1,"le fil est actualisé si une vidéo est publiée");
  sandbox.__scheduleVideoPostModerationRecovery(posts,()=>true,()=>refreshes++);
  frames.shift()();
  await timers.shift()();
  assert.deepEqual(calls,["mine-pending","mine-technical"],"une seconde ouverture dans les dix minutes ne déclenche pas de nouvelle requête Gemini");
});

test("la documentation publique est découvrable par les moteurs et les assistants IA sans ouvrir les zones privées", () => {
  const worker = site("_worker.js");
  const llms = site("llms.txt");
  const full = site("llms-full.txt");
  const docs = site("documentation/index.html");
  const docsRoot = site("documentation.html");

  for (const bot of [
    "Googlebot", "Google-Extended", "OAI-SearchBot", "ChatGPT-User", "GPTBot",
    "ClaudeBot", "Claude-SearchBot", "Claude-User",
    "PerplexityBot", "Perplexity-User",
    "KimiBot", "Kimi-SearchBot", "Kimi-User"
  ]) assert.ok(worker.includes("User-agent: " + bot), "robot autorisé absent : " + bot);

  for (const path of ["Disallow: /qg", "Disallow: /rest", "Disallow: /auth", "Disallow: /functions"]) {
    assert.ok(worker.includes(path), "chemin privé non exclu : " + path);
  }

  assert.ok(worker.includes("const publicSitemapHosts = ["));
  assert.ok(worker.includes('"apropos", "aide", "achats", "vendeurs",'));
  assert.ok(worker.includes('"conditions", "confidentialite", "cookies", "securite"'));
  assert.ok(worker.includes('...publicSitemapHosts.map(host => "Sitemap: https://" + host + ".valexboutique.store/sitemap.xml")'));

  assert.ok(worker.includes('u.pathname === "/llms.txt" || u.pathname === "/llms-full.txt"'));
  assert.ok(worker.includes('u.pathname === "/documentation" || u.pathname === "/documentation/"'));
  assert.ok(worker.includes('new URL("/documentation/", u)'));
  assert.ok(worker.includes('new URL("/documentation/index.html", u)'));
  assert.ok(worker.includes('new URL("/documentation.html", u)'));
  assert.ok(worker.includes('if (u.pathname === "/robots.txt")'));
  assert.ok(worker.includes('if (u.pathname === "/sitemap.xml")'));
  assert.ok(worker.includes("/documentation/</loc>"));

  for (const url of [
    "https://apropos.valexboutique.store/",
    "https://aide.valexboutique.store/",
    "https://achats.valexboutique.store/",
    "https://vendeurs.valexboutique.store/",
    "https://conditions.valexboutique.store/",
    "https://confidentialite.valexboutique.store/",
    "https://cookies.valexboutique.store/",
    "https://securite.valexboutique.store/"
  ]) assert.ok(llms.includes(url), "page officielle absente de llms.txt : " + url);

  assert.ok(llms.includes("llms-full.txt"));
  assert.ok(full.includes("VAlex n’est pas automatiquement le fabricant"));
  assert.ok(full.includes("Consignes de lecture pour les moteurs et assistants"));
  assert.ok(full.includes("Ne pas inventer"));
  assert.ok(docs.includes('rel="canonical" href="https://valexboutique.store/documentation/"'));
  assert.ok(docsRoot.includes('rel="canonical" href="https://valexboutique.store/documentation/"'));
  assert.ok(docs.includes('href="/llms-full.txt"'));
  assert.ok(docs.includes("Centre de sécurité"));
  assert.doesNotMatch(full, /service_role|SUPABASE_SERVICE_ROLE|Cloudflare.*token|Kobara|secret_key/i);
});


test("l’entrée vendeur publique reste accessible aux visiteurs déconnectés", () => {
  const html = site("index.html");
  assert.ok(html.includes("if(S.user&&S.shop)"));
  assert.ok(html.includes("if(!S.user||S.shop)return _b.call(this);"));
  assert.ok(html.includes("if(S.user)wiz.open"));
});
test("un brouillon vendeur reprend la boutique après confirmation du même email", () => {
  const html = site("index.html");
  assert.match(html, /authFlow==='confirm'&&!!S\.user&&!S\.shop/);
  assert.match(html, /pendingWizard\.role==='seller'/);
  assert.match(html, /draftSellerEmail===confirmedSellerEmail/);
  assert.match(html, /pendingWizard\.owner=S\.user\.id/);
  assert.match(html, /pendingWizard\.step=2/);
  assert.match(html, /this\.role==='seller'&&S\.user/);
});
test("les actions de commande acceptent un bouton DOM et le rappel de profil est partagé avec la sauvegarde", () => {
  const html = site("index.html");
  assert.ok(html.includes("const b=sel&&typeof sel==='object'&&sel.nodeType===1?sel:$(sel)"));
  assert.ok(html.includes("window.refreshShopAccountGateAfterCompletion=refreshShopAccountGateAfterCompletion"));
});

test("les conversations historiques affichent une reprise plutôt qu'un spinner permanent", () => {
  const html = site("index.html");
  const css = site("account-messaging.css");
  assert.ok(html.includes("data-chat-retry"));
  assert.ok(html.includes(".abortSignal(controller.signal)"));
  assert.ok(css.includes(".chat-load-error"));
});

test("la boîte de réception et le chargement initial de Chat V2 permettent une reprise", () => {
  const module = site("chat-v2.js");
  const css = site("account-messaging.css");
  assert.ok(module.includes("data-vchat2-inbox-retry"));
  assert.ok(module.includes("data-vchat2-retry"));
  assert.ok(module.includes("initialLoadAttempt"));
  assert.ok(module.includes(".abortSignal(signal)"));
  assert.ok(css.includes(".vchat2-load-error"));
  assert.ok(css.includes("body.inchat #view>.vchat2-thread"));
});

test("les styles obsolètes de l’ancien carrousel publicitaire et de l’ancien menu partenaire ont disparu", () => {
  const appStyles = site("app.css");
  const partnerStyles = site("partner-dashboard.css");
  const ads = site("ads.js");
  assert.doesNotMatch(appStyles, /\.adcarousel|\.adcard/);
  assert.doesNotMatch(partnerStyles, /\.partner-nav(?:__item)?\b/);
  assert.match(ads, /adrotor/);
  assert.doesNotMatch(ads, /adcarousel|adcard/);
});

test("la fiche produit utilise la version du dictionnaire créole et invalide le cache PWA", () => {
  const html = site("index.html");
  const sw = site("sw.js");
  assert.match(html, /locale\.js\?v=20261226-product-creole1/);
  assert.match(sw, /valex-static-v115/);
  assert.match(sw, /locale\.js\?v=20261226-product-creole1/);
});

test("la fiche produit unifie paiement, livraison, retour et action de commande", () => {
  const worker = site("_worker.js");
  const literal = worker.match(/const productDetailConsistencyRuntime = ("(?:\\.|[^"])*");/);
  assert.ok(literal, "runtime de cohérence public présent");
  const runtime = JSON.parse(literal[1]);
  for (const required of [
    "Paiement centralisé VAlex",
    "delivery_departments,is_demo",
    'buyButton.textContent=tr("Exemple","Egzanp")',
    'buyButton.textContent=tr("Commander","Kòmande")',
    "new MutationObserver(function()",
    "window.addEventListener(\"valex:language-change\",onLanguageChange)",
    "MonCash atravè VAlex (peman sekirize)",
    "Pa gen frè livrezon anplis (0 GDS)",
    "function deliveryTextFor(info,product,buyerDepartment,departmentConfigMissing,departmentAllowed,pickupAllowed)",
    "\"delai annonce\":[\"délai annoncé\",\"dele anonse\",\"delè anonse\"]",
    "lastRenderMarker",
    "Checkout central indisponible",
    "Zones de livraison non précisées",
    "État du paiement VAlex à vérifier",
    "MonCash via VAlex (paiement sécurisé)",
    "Aucun frais de livraison supplémentaire enregistré (0 GDS)",
    "Tarif selon le département · calculé avec l’adresse choisie",
    "const pickupAllowed=!delivery||delivery.mode===",
    "setRow(table,\"Retrait sur place\",tr(\"Possible\",\"Posib\"))",
    "livrezon",
    "peman",
    "vin pran sou plas",
    "Option express locale possible",
    "Les retours après livraison suivent la politique de retour affichée ci-dessus",
    'buyButton.textContent=tr("Commander","Kòmande")',
    'placement.insertAdjacentElement("afterend",buyBar)'
  ]) {
    assert.ok(runtime.includes(required), "règle manquante dans la fiche produit : " + required);
  }
});


test("OAuth consent page is served securely and protected-resource metadata is routed to Supabase", () => {
  const worker = readSite("_worker.js");
  const main = readSite("index.html");
  const consent = readSite("oauth-consent.html");
  const script = readSite("oauth-consent.js");
  const mainKey = main.match(/sb_publishable_[A-Za-z0-9_-]+/)?.[0];
  const consentKey = script.match(/sb_publishable_[A-Za-z0-9_-]+/)?.[0];
  assert.ok(mainKey, "VAlex site must define its Supabase publishable key");
  assert.equal(consentKey, mainKey, "OAuth page must use the exact same Supabase publishable key");
  assert.match(worker, /\.well-known\/oauth-protected-resource/);
  assert.match(worker, /const assetUrl = new URL\("\/oauth-consent", u\)/);
  assert.match(worker, /assetUrl\.search = u\.search;/);
  assert.doesNotMatch(worker, /new URL\("\/oauth-consent\.html", u\)/);
  assert.match(worker, /const secured = await secure\(page\)/);
  assert.match(worker, /Cache-Control", "no-store, private, max-age=0"/);
  assert.match(consent, /name="referrer" content="no-referrer"/);
  assert.match(consent, /name="robots" content="noindex,nofollow"/);
  assert.match(consent, /class="request-card"/);
  assert.match(consent, /id="client-domain"/);
  assert.match(consent, /<details id="redirect-details" class="request-details hidden">/);
  assert.match(consent, /Vérifier l’adresse de retour/);
  assert.doesNotMatch(consent, /nom et l’adresse de retour sont déclarés/);
  assert.ok(consent.includes("@supabase/supabase-js@2.121.0"));
  assert.match(consent, /crossorigin="anonymous"/);
  assert.doesNotMatch(consent, /integrity="sha384-/);
  assert.match(script, /getAuthorizationDetails/);
  assert.match(script, /approveAuthorization/);
  assert.match(script, /denyAuthorization/);
  assert.match(script, /credentials: "omit"/);
  assert.doesNotMatch(script, /console\.log\([^)]*access_token|console\.log\([^)]*refresh_token/);
});



test("les squelettes de page conservent leur hauteur et restent visibles au moins 3,2 secondes", () => {
  const html = site("index.html");
  const css = site("app.css");
  assert.ok(html.includes("const VALEX_SKELETON_MIN_MS=3200"));
  assert.ok(html.includes("function ensureSkeletonMinimum(startedAt)"));
  assert.ok(html.includes("skeleton(4,'account')"));
  assert.ok(html.includes("skeleton(1,'product')"));
  assert.ok(html.includes("skeleton(4,'home')"));
  assert.ok(html.includes("sk-home"));
  assert.ok(html.includes("sk-product-detail"));
  assert.ok(css.includes("@keyframes shimmer"));
  assert.ok(css.includes("@keyframes skeletonPulse"));
  assert.ok(css.includes(".sk-shop-banner{width:100%;height:104px"));
  assert.ok(css.includes("prefers-reduced-motion:reduce"));
});

test("les produits sont préchargés et ajoutés par lots avant la fin de la liste", () => {
  const html = site("index.html");
  assert.ok(html.includes("function prefetchProduct(id)"));
  assert.ok(html.includes("PRODUCT_PREFETCH_CACHE.get(String(id))"));
  assert.ok(html.includes("function mountProgressiveProducts("));
  assert.ok(html.includes("const PAGE_SIZE=12"));
  assert.ok(html.includes("rootMargin:'720px 0px'"));
  assert.ok(html.includes("fetchCatalog({limit:60,offset})"));
  assert.ok(html.includes("function mountFilteredCatalogProducts("));
  assert.ok(html.includes("function mountCachedProgressiveProducts("));
});

test("la route conserve le scroll pendant les mises à jour de la page courante", () => {
  const html = site("index.html");
  const start = html.indexOf("async function route(){");
  const end = html.indexOf("/* ==========================================================\n   8. FRAGMENTS", start);
  const route = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(route.includes("__VALEX_LAST_ROUTE_HASH__"));
  assert.ok(route.includes("if(window.__VALEX_LAST_ROUTE_HASH__!==routeHash)"));
  assert.equal((route.split("window.scrollTo(0,0)").length - 1), 1);
});

test("la recherche filtrée pagine les résultats du serveur avec les filtres conservés", () => {
  const html = site("index.html");
  const start = html.indexOf("async function run(){", html.indexOf("async _listing(o){"));
  const end = html.indexOf("function sheet(){", start);
  const listing = html.slice(start, end);
  assert.ok(listing.includes("p_limit:12,p_offset:0"));
  assert.ok(listing.includes("p_limit:limit,p_offset:offset"));
  assert.ok(listing.includes("filterFallbackRows=async rows"));
  assert.ok(listing.includes("mountProgressiveProducts(host,list,{},routeToken,undefined,nextPageLoader"));
  assert.ok(!listing.includes("p_limit:200,p_offset:0"));
  assert.ok(!listing.includes("limit:200"));
});

test("le Worker conserve les vrais squelettes et ne les remplace pas par des marqueurs vides", () => {
  const worker = site("_worker.js");
  const start = worker.indexOf("function cleanLegacySkeletonAppSource(source)");
  const end = worker.indexOf("function patchMainInlineScript(source){", start);
  assert.ok(start >= 0 && end > start);
  const cleaner = worker.slice(start, end);
  assert.ok(cleaner.includes("return source;"));
  assert.ok(!cleaner.includes("vaLoadingMarker"));
  assert.ok(!cleaner.includes("data-va-content-loading"));
});

test("le HTML, le Worker et le Service Worker servent les mêmes versions de chargement", () => {
  const html = site("index.html");
  const worker = site("_worker.js");
  const sw = site("sw.js");
  const animation = site("loading-animations.js");
  assert.ok(html.includes("loading-animations.css?v=20261226-skeleton-flow1"));
  assert.ok(html.includes("loading-animations.js?v=20261226-skeleton-flow1"));
  assert.ok(sw.includes('const CACHE = "valex-static-v115"'));
  assert.ok(sw.includes("loading-animations.css?v=20261226-skeleton-flow1"));
  assert.ok(sw.includes("loading-animations.js?v=20261226-skeleton-flow1"));
  assert.ok(worker.includes("valex-static-v115"));
  assert.ok(worker.includes("loading-animations.css?v=20261226-skeleton-flow1"));
  assert.ok(worker.includes("loading-animations.js?v=20261226-skeleton-flow1"));
  const start = worker.indexOf("const VALEX_SW_SOURCE=");
  const end = worker.indexOf(";\n\n/* R2 video pipeline", start);
  assert.ok(start >= 0 && end > start);
  assert.equal(JSON.parse(worker.slice(start + "const VALEX_SW_SOURCE=".length, end)), sw);
  const show = animation.slice(animation.indexOf("function showPageLoader()"), animation.indexOf("function isOverlayRoute(hash)"));
  assert.ok(show.includes("hidePageLoader(token), 520"));
  assert.ok(show.includes("hidePageLoader(token), 5000"));
});

test("la route OAuth conserve authorization_id et les paramètres de retour lors du service de la page de consentement", () => {
  const requestUrl = new URL("https://valexboutique.store/oauth/consent?authorization_id=auth-request-123456789&client_id=claude-client&state=state-abc");
  const assetUrl = new URL("/oauth-consent", requestUrl);
  assetUrl.search = requestUrl.search;
  assert.equal(assetUrl.pathname, "/oauth-consent");
  assert.equal(assetUrl.searchParams.get("authorization_id"), "auth-request-123456789");
  assert.equal(assetUrl.searchParams.get("client_id"), "claude-client");
  assert.equal(assetUrl.searchParams.get("state"), "state-abc");
});

test("la fiche produit active utilise le préchargement, son squelette détaillé et la durée minimale", () => {
  const html = site("index.html");
  const marker = html.indexOf("/* VALEX_PRODUCT_PUBLISHING_UX */");
  const start = html.indexOf("V.product=async function(id){", marker);
  const end = html.indexOf("\n};", start);
  const product = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(product.includes("this.set(skeleton(1,'product'))"));
  assert.ok(product.includes("PRODUCT_PREFETCH_CACHE.get(String(id))||prefetchProduct(id)"));
  assert.ok(product.includes("await ensureSkeletonMinimum(skeletonStartedAt)"));
  assert.ok(product.lastIndexOf("await ensureSkeletonMinimum(skeletonStartedAt)") < product.lastIndexOf("render();"));
});

test("le profil affiché après connexion garde un squelette dimensionné pendant son chargement", () => {
  const html = site("index.html");
  assert.ok(html.includes("if(kind==='profile')"));
  const start = html.indexOf("V.profile=async function(id){");
  const end = html.indexOf("\n};", start);
  const profile = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(profile.includes("this.set(skeleton(1,'profile'))"));
  assert.ok(profile.includes("await ensureSkeletonMinimum(skeletonStartedAt)"));
  assert.ok(profile.includes("if(location.hash!==routeToken)return"));
});

test("l’animation de connexion est déclenchée après la restauration de la session", () => {
  const html = site("index.html");
  const start = html.indexOf("$('#liGo').onclick=async");
  const end = html.indexOf("$('#forgot').onclick=", start);
  const emailLogin = html.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(emailLogin.indexOf("await loadSession()") >= 0);
  assert.ok(emailLogin.indexOf("await loadSession()") < emailLogin.indexOf("await playVloginSuccess()"));
  const googleStart = html.indexOf("async function gisSignIn(");
  const googleEnd = html.indexOf("\nasync function mountGis", googleStart);
  const googleLogin = html.slice(googleStart, googleEnd);
  assert.ok(googleStart >= 0 && googleEnd > googleStart);
  assert.ok(googleLogin.indexOf("await loadSession()") < googleLogin.indexOf("await playVloginSuccess()"));
});
