// VAlex - service worker PWA.
//
// Deux responsabilites distinctes :
//   1. cache offline du shell et des assets statiques uniquement ;
//   2. affichage des notifications push recues du serveur.
//
// Aucune reponse utilisateur (auth, REST, profil, commande, paiement, wallet,
// message, notification privee, KYC) n'entre dans le cache. Aucun contenu de
// notification n'est invente : sans charge utile, un texte neutre s'affiche.

// Invalidation du shell : photos des produits servies par le site (Cloudflare R2).
const CACHE = "valex-static-v136";
const PUBLIC_IMAGE_CACHE = "valex-public-images-v1";
const PUBLIC_IMAGE_CACHE_LIMIT = 50;
const PUBLIC_IMAGE_MAX_BYTES = 1000000;
const PUBLIC_MEDIA_ORIGIN = "https://amigpgmtbyfobbcjlave.supabase.co";
const PUBLIC_MEDIA_PATH = /^\/storage\/v1\/(?:object|render\/image)\/public\/(?:product-images|shop-logos)\//;
const SITE_PHOTO_PATH = /^\/media\/public\/product-images\//;
const OFFLINE_SHELL = "/";

const PRECACHE = [
  "/",
  "/android-app-entry.js?v=20261229-route-restore1",
  "/publication-2-etapes.js?v=20270101-frais1",
  "/bulk-product-import.js?v=20270101-frais1",
  "/app.css?v=20261227-catalog-sort-filter1",
  "/img/b_fond.webp?v=20261222-maincss1",
  "/img/basket.webp?v=20261222-maincss1",
  "/img/r_chaussures.webp?v=20261222-maincss1",
  "/img/r_sacs.webp?v=20261222-maincss1",
  "/img/r_tech.webp?v=20261222-maincss1",
  "/img/r_beaute.webp?v=20261222-maincss1",
  "/img/r_maison.webp?v=20261222-maincss1",
  "/img/r_bebe.webp?v=20261222-maincss1",
  "/img/r_autre.webp?v=20261222-maincss1",
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/favicon-32.png",
  "/modules-tardifs.js?v=20270101-1",
  "/ads-core.mjs?v=20270101-bandeau1",
  "/ads.js?v=20270102-photos1",
  "/pwa.js?v=20261220-install-dismiss1",
  "/app-install.css?v=20261229-pwa-suite1",
  "/app-install.js?v=20261229-pwa-suite1",
  "/push-core.mjs",
  "/device-id.mjs",
  "/push.js?v=20261214-subscription-recovery1",
  "/notification-prefs.js?v=20261219-email-preferences1",
  "/notification-prefs-core.mjs?v=20261219-email-preferences1",
  "/push-core.mjs?v=20261219-email-preferences1",
  "/locale.js?v=20270101-visibilite1",
  "/account-programs.js?v=20261226-access-manager1",
  "/ambassador-192.svg",
  "/ambassador-512.svg",
  "/ambassador-192.png",
  "/ambassador-512.png",
  "/ambassador-icon.svg",
  "/ambassador.webmanifest",
  "/ambassadeur-install.html",
  "/applications-install.html",
  "/installer-valex-boutique.html",
  "/installer-valex-commandes.html",
  "/installer-valex-gestion.html",
  "/valex-commandes.webmanifest",
  "/valex-gestion.webmanifest",
  "/valex-commandes-icon.svg",
  "/valex-gestion-icon.svg",
  "/valex-commandes-192.png",
  "/valex-commandes-512.png",
  "/valex-gestion-192.png",
  "/valex-gestion-512.png",
  "/gestion-acces-install.html",
  "/gestion-acces.html",
  "/gestion-acces.webmanifest",
  "/gestion-acces-install.js?v=20261226-access-manager1",
  "/gestion-acces.js?v=20261226-access-manager1",
  "/influencer-challenges.js?v=20270101-accueil1",
  "/account-security.js",
  "/partner-dashboard.js?v=20270102-videos1",
  "/partner-dashboard.css?v=20261225-breathing1",
  "/loading-animations.css?v=20261226-skeleton-flow1",
  "/loading-animations.js?v=20261226-skeleton-flow1",
  "/navigation-haitienne.css?v=20261211-1",
  "/navigation-haitienne.js?v=20261211-1",
  "/account-messaging.css?v=20261229-auth-send1",
  "/chat-v2.js?v=20261230-video-share-draft1",
  "/chat-viewport.js?v=20261224-chat-keyboard2",
  "/video-upload.js?v=20261228-upload-recovery1",
  "/video-upload.css?v=20261222-upload-mobile-sticky1",
  "/video-experience.js?v=20270102-photos1",
  "/video-experience.css?v=20261231-reference1",
  "/payment-receipt.js?v=20261231-receipt1",
  "/moncash.svg",
  "/natcash.svg",
];

const STATIC_EXT = /\.(?:js|mjs|css|png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|json|webmanifest)$/i;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // « no-cache » vérifie chaque fichier sans le retélécharger s'il vient d'arriver ;
    // trois à la fois, pour laisser le réseau à la page ouverte.
    for (let i = 0; i < PRECACHE.length; i += 3) {
      await Promise.allSettled(
        PRECACHE.slice(i, i + 3).map((path) => cache.add(new Request(path, { cache: "no-cache" }))),
      );
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith("valex-") && key !== CACHE && key !== PUBLIC_IMAGE_CACHE)
        .map((key) => caches.delete(key)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return;
  }
  // Public approved photos only: keep a small offline cache for weak mobile connections.
  // Private staging, signed URLs, API responses and user data are never cached here.
  if (
    ((url.origin === PUBLIC_MEDIA_ORIGIN && PUBLIC_MEDIA_PATH.test(url.pathname)) ||
      (url.origin === self.location.origin && SITE_PHOTO_PATH.test(url.pathname))) &&
    !url.searchParams.has("token") &&
    !request.headers.has("authorization")
  ) {
    event.respondWith((async () => {
      const cache = await caches.open(PUBLIC_IMAGE_CACHE);
      const cached = await cache.match(request);
      const refresh = fetch(request).then(async (response) => {
        const type = response.headers.get("content-type") || "";
        const control = response.headers.get("cache-control") || "";
        const size = Number(response.headers.get("content-length") || 0) ||
          (response.ok && /^image\//i.test(type) ? (await response.clone().blob()).size : 0);
        if (
          response.ok &&
          /^image\/(?:jpeg|png|webp|gif|avif)(?:;|$)/i.test(type) &&
          size > 0 &&
          size <= PUBLIC_IMAGE_MAX_BYTES &&
          !/no-store|private/i.test(control)
        ) {
          try {
            await cache.put(request, response.clone());
            const keys = await cache.keys();
            if (keys.length > PUBLIC_IMAGE_CACHE_LIMIT) await cache.delete(keys[0]);
          } catch (_) {
            // A storage quota failure must never prevent the online image from displaying.
          }
        }
        return response;
      });
      if (cached) {
        event.waitUntil(refresh.catch(() => {}));
        return cached;
      }
      try {
        return await refresh;
      } catch (_) {
        return new Response("", { status: 504 });
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/sw.js") return;

  // Always fetch the live AI hub modules; conversation UI and auth rules must not be stale.
  if (url.pathname === "/agent.js" || url.pathname === "/agent-hub.js" || url.pathname === "/ai-hub.js") {
    event.respondWith(fetch(new Request(request, { cache: "no-store" })));
    return;
  }

  // Navigation : reseau d'abord, shell en cache seulement hors ligne.
  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        return await fetch(request);
      } catch (_) {
        const cache = await caches.open(CACHE);
        const shell = await cache.match(OFFLINE_SHELL);
        if (shell) return shell;
        return new Response("Hors ligne", {
          status: 503,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
    })());
    return;
  }

  // Assets statiques : cache d'abord, mise a jour en arriere-plan.
  if (!STATIC_EXT.test(url.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    const network = fetch(request)
      .then((response) => {
        const control = response.headers.get("cache-control") || "";
        if (
          response.ok &&
          response.type === "basic" &&
          !/no-store|private/i.test(control)
        ) {
          cache.put(request, response.clone());
        }
        return response;
      })
      .catch(() => null);
    event.waitUntil(network.catch(() => {}));
    if (hit) return hit;
    const response = await network;
    return response || new Response("", { status: 504 });
  })());
});

// --- Notifications push ------------------------------------------------
const FALLBACK_TITLE = "VAlex Boutique";
const FALLBACK_BODY = "Nouvelle notification.";
const MAX_TITLE = 120;
const MAX_BODY = 500;
const MAX_TAG = 64;

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function sameSiteUrl(value) {
  try {
    const url = new URL(String(value || "/"), self.location.origin);
    if (url.origin !== self.location.origin) return "/";
    return url.pathname + url.search + url.hash;
  } catch (_) {
    return "/";
  }
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = {};
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    payload = {};
  }

  const data = payload.data && typeof payload.data === "object" ? payload.data : {};
  const title = cleanText(payload.title, MAX_TITLE) || FALLBACK_TITLE;
  const body = cleanText(payload.body, MAX_BODY) || FALLBACK_BODY;
  const tag = cleanText(data.tag || payload.tag, MAX_TAG) || "valex";
  const target = sameSiteUrl(data.url || payload.url || "/");

  event.waitUntil(self.registration.showNotification(title, {
    body,
    tag,
    icon: "/icon-192.png",
    badge: "/favicon-32.png",
    data: { url: target },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = sameSiteUrl(event.notification.data && event.notification.data.url);

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const client of windows) {
      try {
        const url = new URL(client.url);
        if (url.origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      } catch (_) {
        // Fenetre disparue : on continue avec les autres.
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
