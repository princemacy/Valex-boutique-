// VAlex - affichage publicitaire cote navigateur.
//
// Combine quatre promotions fixes VAlex avec les campagnes boutique de
// `ad_home()`. Un emplacement payant vide reste invisible et aucune campagne
// boutique n'est inventee. Les textes distants sont inseres via textContent.

import {
  adPriceCents,
  buildAdDisplay,
  buildIdempotencyKey,
  buildPurchaseParams,
  formatCents,
  newIdempotencyKey,
  validateCampaignInput,
  VALEX_HOUSE_ADS,
} from "./ads-core.mjs";

const AD_PENDING_KEY = "valex_ad_payment_pending_v1";
const AD_WALLET_PENDING_KEY = "valex_ad_wallet_pending_v1";
let walletPendingMemory = null;

function walletPurchaseFingerprint(input) {
  if (typeof input?.idempotencyScope === "string" && input.idempotencyScope) {
    return input.idempotencyScope;
  }
  return JSON.stringify([
    String(input?.shopId || ""),
    String(input?.tier || ""),
    Number(input?.hours),
    String(input?.title || "").trim(),
    String(input?.targetUrl || "").trim(),
    String(input?.imagePath || "").trim(),
  ]);
}

function walletPurchaseIdempotencyKey(input) {
  const shopId = String(input?.shopId || "");
  const fingerprint = walletPurchaseFingerprint(input);
  let previous = walletPendingMemory;
  try {
    const saved = JSON.parse(localStorage.getItem(AD_WALLET_PENDING_KEY) || "null");
    if (saved) previous = saved;
  } catch (_) {}
  if (previous && previous.shopId === shopId &&
      previous.fingerprint === fingerprint &&
      typeof previous.idempotencyKey === "string") {
    walletPendingMemory = previous;
    return previous.idempotencyKey;
  }

  const idempotencyKey = input?.idempotencyKey || newIdempotencyKey();
  const next = { shopId, fingerprint, idempotencyKey };
  walletPendingMemory = next;
  try {
    localStorage.setItem(AD_WALLET_PENDING_KEY, JSON.stringify(next));
  } catch (_) {}
  return idempotencyKey;
}

function clearWalletPurchaseIdempotencyKey(idempotencyKey) {
  if (walletPendingMemory?.idempotencyKey === String(idempotencyKey || "")) {
    walletPendingMemory = null;
  }
  try {
    const saved = JSON.parse(localStorage.getItem(AD_WALLET_PENDING_KEY) || "null");
    if (saved && saved.idempotencyKey === String(idempotencyKey || "")) {
      localStorage.removeItem(AD_WALLET_PENDING_KEY);
    }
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
  for (const ad of display.house || []) ad.imageUrl = ad.imagePath;
  for (const ad of display.paid) ad.imageUrl = forPath(ad.imagePath);
  return display;
}

function node(doc, tag, className, text) {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

function adSlide(doc, ad, index, total) {
  const hasTarget = Boolean(ad.targetUrl && ad.targetUrl !== "/");
  const card = node(doc, hasTarget ? "a" : "div", "adslide");
  if (hasTarget) {
    card.href = ad.targetUrl;
    card.setAttribute("rel", "noopener");
  }
  const attribution = ad.shopName ? " — " + ad.shopName : "";
  const label = "Publicité " + (index + 1) + " sur " + total + ": " +
    String(ad.title || "Publicité VAlex") + attribution;
  card.setAttribute("aria-label", label);
  card.setAttribute("data-ad-slide", String(index));
  if (ad.slotNo != null) card.setAttribute("data-slot", String(ad.slotNo));

  const image = doc.createElement("img");
  image.className = "adslide__img";
  image.src = ad.imageUrl || ad.imagePath;
  image.alt = String(ad.title || "Publicité VAlex") + attribution;
  image.decoding = "async";
  image.loading = index === 0 ? "eager" : "lazy";
  if ("fetchPriority" in image) image.fetchPriority = index === 0 ? "high" : "auto";
  card.appendChild(image);
  return card;
}

const AD_DELAY = 6000;

const AD_CSS = `
.adzone{margin:12px 0 0}
.adrotor{display:grid;overflow:hidden;background:#FFFCF7;touch-action:pan-y}
.adrotor:focus-visible{outline:2px solid var(--pine);outline-offset:-2px}
.adrotor>.adslide{grid-area:1/1;width:100%;flex:none;border:0;border-radius:0;box-shadow:none;opacity:0;visibility:hidden;transform:translateX(5%) scale(1.02);transition:opacity .6s ease,transform .6s ease,visibility 0s .6s}
.adrotor>.adslide.is-on{opacity:1;visibility:visible;transform:none;transition:opacity .6s ease,transform .6s ease}
.adrotor>.adslide.is-off{transform:translateX(-5%)}
.cathead{margin:22px 0 0}
.cathead+.catgrid{margin-top:12px}
@media(max-width:899px){
  #view:has(.adzone),.page:has(.adzone){overflow-x:visible}
  .adzone{margin-left:-14px;margin-right:-14px;width:calc(100% + 28px)}
}
@media(min-width:900px){.adrotor{border-radius:16px}}
@media(prefers-reduced-motion:reduce){.adrotor>.adslide{transition:none!important;transform:none!important}}
`;

function addStyle(doc) {
  if (!doc.head || doc.getElementById?.("valex-ad-style")) return;
  const style = node(doc, "style", "", AD_CSS);
  style.id = "valex-ad-style";
  doc.head.appendChild(style);
}

// Titre « Catégories » placé entre la publicité et la grille des catégories.
function addCategoryTitle(host, doc) {
  const grid = host.parentNode?.querySelector?.(".catgrid");
  if (!grid || host.parentNode.querySelector(".cathead")) return;
  const head = node(doc, "div", "sechead cathead");
  head.appendChild(node(doc, "h2", "", "Catégories"));
  const more = node(doc, "a", "more", "Voir tout");
  more.href = "#/categories";
  head.appendChild(more);
  grid.parentNode.insertBefore(head, grid);
}

function startRotor(rotor, slides, doc) {
  const win = doc.defaultView;
  let active = 0, timer = 0, startX = null, swiped = false;

  const show = (next) => {
    const index = (next + slides.length) % slides.length;
    slides.forEach((slide, i) => {
      const on = i === index;
      slide.classList.toggle("is-on", on);
      slide.classList.toggle("is-off", i === active && !on);
      slide.setAttribute("aria-hidden", on ? "false" : "true");
      slide.setAttribute("tabindex", on ? "0" : "-1");
    });
    active = index;
  };
  const stop = () => clearTimeout(timer);
  const play = () => {
    stop();
    if (slides.length < 2 || !win) return;
    timer = setTimeout(() => {
      if (!rotor.isConnected) return; // page quittée : on arrête
      if (!doc.hidden) show(active + 1);
      play();
    }, AD_DELAY);
  };

  rotor.addEventListener("pointerdown", (e) => { startX = e.clientX; swiped = false; stop(); });
  rotor.addEventListener("pointerup", (e) => {
    const dx = startX == null ? 0 : e.clientX - startX;
    startX = null;
    if (Math.abs(dx) > 40) { swiped = true; show(active + (dx < 0 ? 1 : -1)); }
    play();
  });
  rotor.addEventListener("pointercancel", () => { startX = null; play(); });
  // Un glissement ne doit pas ouvrir le lien de la publicité.
  rotor.addEventListener("click", (e) => { if (swiped) { e.preventDefault(); swiped = false; } }, true);
  rotor.addEventListener("dragstart", (e) => e.preventDefault());
  rotor.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    show(active + (e.key === "ArrowRight" ? 1 : -1));
    play();
  });

  show(0);
  play();
}

export function render(display, host, doc = document) {
  host.replaceChildren();
  const house = Array.isArray(display?.house) ? display.house : [];
  const paid = Array.isArray(display?.paid) ? display.paid : [];
  // Une diapositive publicitaire doit toujours présenter une vraie photo.
  const ads = [...house, ...paid].filter((ad) => ad &&
    (ad.imageUrl || ad.imagePath));
  if (!ads.length) {
    host.hidden = true;
    return host;
  }
  host.hidden = false;
  addStyle(doc);

  const section = node(doc, "section", "adzone");
  section.setAttribute("role", "region");
  section.setAttribute("aria-label", "Publicités VAlex et publicités des boutiques");
  section.setAttribute("aria-roledescription", "carrousel");

  const rotor = node(doc, "div", "adrotor");
  rotor.setAttribute("tabindex", "0");

  const slides = ads.map((ad, index) => {
    const slide = adSlide(doc, ad, index, ads.length);
    rotor.appendChild(slide);
    return slide;
  });

  section.appendChild(rotor);
  host.appendChild(section);
  startRotor(rotor, slides, doc);
  return host;
}

export async function mount(selector, doc = document) {
  const host = typeof selector === "string"
    ? doc.querySelector(selector)
    : selector;
  if (!host) return null;
  addStyle(doc);
  addCategoryTitle(host, doc);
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
  // Une même tentative conserve sa clé après une coupure réseau ou un rechargement.
  // Le RPC serveur renvoie alors la campagne existante sans débiter une seconde fois.
  const idempotencyKey = walletPurchaseIdempotencyKey(input);
  const params = buildPurchaseParams({ ...input, idempotencyKey });
  // Achat direct depuis le portefeuille VAlex : aucun paiement externe en attente.
  const { data, error } = await client().rpc("ad_purchase", params);
  if (error) throw new Error(error.message || "paiement_publicite_indisponible");
  if (!data) throw new Error("paiement_publicite_indisponible");
  clearWalletPurchaseIdempotencyKey(params.p_idempotency_key);
  return { status: "paid", campaign_id: data, idempotencyKey: params.p_idempotency_key };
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

const api = { load, mount, render, resolveImages, quote, purchase, createPayment, paymentStatus, pendingPaymentKey, pendingPaymentProvider, newIdempotencyKey, formatCents, validateCampaignInput, buildPurchaseParams, houseAds: VALEX_HOUSE_ADS };

if (typeof window !== "undefined") {
  window.VAlexAds = api;
}

export default api;
