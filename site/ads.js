// VAlex - affichage publicitaire cote navigateur.
//
// Lit uniquement `ad_home()` (p48). Aucune annonce n'est inventee : un
// emplacement payant vide reste invisible. Le contenu vient de la base et
// est insere via `textContent`, jamais via `innerHTML`.

import {
  adPriceCents,
  buildAdDisplay,
  buildPurchaseParams,
  formatCents,
  newIdempotencyKey,
  validateCampaignInput,
} from "./ads-core.mjs";

const AD_PENDING_KEY = "valex_ad_payment_pending_v1";

function rememberPendingPayment(shopId, idempotencyKey) {
  try {
    localStorage.setItem(AD_PENDING_KEY, JSON.stringify({
      shopId: String(shopId || ""),
      idempotencyKey: String(idempotencyKey || ""),
      provider: "kobara",
      savedAt: Date.now(),
    }));
  } catch (_) {}
}

function pendingPaymentKey(shopId) {
  try {
    const value = JSON.parse(localStorage.getItem(AD_PENDING_KEY) || "null");
    if (!value || value.shopId !== String(shopId || "") ||
        typeof value.idempotencyKey !== "string") return null;
    return value.idempotencyKey;
  } catch (_) {
    return null;
  }
}

function pendingPaymentProvider(idempotencyKey) {
  try {
    const value = JSON.parse(localStorage.getItem(AD_PENDING_KEY) || "null");
    if (!value || value.idempotencyKey !== String(idempotencyKey || "")) return "kobara";
    // Previously saved attempts have no provider marker; keep them status-only via Tranzak.
    return value.provider === "kobara" ? "kobara" : "tranzak";
  } catch (_) {
    return "kobara";
  }
}

function clearPendingPayment(idempotencyKey) {
  try {
    const value = JSON.parse(localStorage.getItem(AD_PENDING_KEY) || "null");
    if (value && value.idempotencyKey === String(idempotencyKey || "")) {
      localStorage.removeItem(AD_PENDING_KEY);
    }
  } catch (_) {}
}

function client() {
  if (typeof window === "undefined" || !window.sb) {
    throw new Error("client_indisponible");
  }
  return window.sb;
}

export async function load() {
  const { data, error } = await client().rpc("ad_home");
  if (error) throw new Error(error.message);
  const display = buildAdDisplay(data);
  resolveImages(display);
  return display;
}

// Traduit les chemins de stockage en URL publiques. Les buckets autorises
// sont ceux qui existent deja ; une URL https est acceptee telle quelle.
export function resolveImages(display) {
  let cache = null;
  const forPath = (path) => {
    if (!path) return null;
    if (/^https:\/\//i.test(path)) return path;
    const [bucket, ...rest] = String(path).split("/");
    if (!["product-images", "shop-logos"].includes(bucket) || !rest.length) {
      return null;
    }
    try {
      cache ??= client();
      return cache.storage.from(bucket).getPublicUrl(rest.join("/")).data
        .publicUrl;
    } catch (_) {
      return null;
    }
  };
  for (const ad of display.paid) ad.imageUrl = forPath(ad.imagePath);
  return display;
}

function node(doc, tag, className, text) {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function adCard(doc, ad) {
  const isLink = ad.targetUrl && ad.targetUrl !== "/";
  const card = node(doc, isLink ? "a" : "div", "adcard");
  if (isLink) {
    card.href = ad.targetUrl;
    card.setAttribute("rel", "noopener");
  }
  card.setAttribute("data-slot", String(ad.slotNo));

  if (ad.imageUrl) {
    const image = doc.createElement("img");
    image.className = "adcard__img";
    image.src = ad.imageUrl;
    image.alt = "";
    image.loading = "lazy";
    card.appendChild(image);
  }
  card.appendChild(node(doc, "strong", "adcard__title", ad.title));
  // Seule attribution autorisee : le nom reel de la boutique.
  card.appendChild(node(doc, "span", "adcard__note", "de " + ad.shopName));
  return card;
}

export function render(display, host, doc = document) {
  host.replaceChildren();
  if (!display || !display.paid || !display.paid.length) {
    host.hidden = true;
    return host;
  }
  host.hidden = false;

  const section = node(doc, "section", "adzone");
  section.setAttribute("aria-label", "Annonces des boutiques");
  const row = node(doc, "div", "adrow adrow--paid");
  for (const ad of display.paid) row.appendChild(adCard(doc, ad));
  section.appendChild(row);

  host.appendChild(section);
  return host;
}

export async function mount(selector, doc = document) {
  const host = typeof selector === "string"
    ? doc.querySelector(selector)
    : selector;
  if (!host) return null;
  try {
    const display = await load();
    return render(display, host, doc);
  } catch (_) {
    host.replaceChildren();
    host.hidden = true;
    return host;
  }
}

export function quote(tier, hours) {
  return adPriceCents(tier, Number(hours));
}

// Paiement d'une campagne par le checkout sécurisé VAlex.
export async function createPayment(input) {
  const idempotencyKey = input?.idempotencyKey || newIdempotencyKey();
  const params = buildPurchaseParams({ ...input, idempotencyKey });
  rememberPendingPayment(params.p_shop, params.p_idempotency_key);
  const { data, error } = await client().functions.invoke("valex-kobara", {
    body: {
      action: "ad_payment_create",
      method: "moncash",
      shop_id: params.p_shop,
      tier: params.p_tier,
      duration_hours: params.p_duration_hours,
      title: params.p_title,
      image_path: params.p_image_path,
      target_url: params.p_target_url,
      idempotency_key: params.p_idempotency_key,
    },
  });
  if (error) throw new Error(error.message || "paiement_publicite_indisponible");
  if (!data || data.error) throw new Error(data?.error || "paiement_publicite_indisponible");
  return { ...data, idempotencyKey: params.p_idempotency_key };
}

export async function paymentStatus(idempotencyKey) {
  const key = buildIdempotencyKey(idempotencyKey);
  const provider = pendingPaymentProvider(key);
  const functionName = provider === "tranzak" ? "valex-tranzak" : "valex-kobara";
  const { data, error } = await client().functions.invoke(functionName, {
    body: { action: "ad_payment_status", idempotency_key: key },
  });
  if (error) throw new Error(error.message || "statut_paiement_publicite_indisponible");
  if (!data || data.error) throw new Error(data?.error || "statut_paiement_publicite_indisponible");
  if (["paid", "failed", "expired", "refunded_to_wallet"].includes(data.status)) {
    clearPendingPayment(key);
  }
  return data;
}

// Alias conservé pour les anciens appelants : ne débite plus le portefeuille.
export async function purchase(input) {
  return createPayment(input);
}

export { formatCents, validateCampaignInput, buildPurchaseParams, newIdempotencyKey };

const api = { load, mount, render, resolveImages, quote, purchase, createPayment, paymentStatus, pendingPaymentKey, pendingPaymentProvider, newIdempotencyKey, formatCents, validateCampaignInput, buildPurchaseParams };

if (typeof window !== "undefined") {
  window.VAlexAds = api;
}

export default api;
