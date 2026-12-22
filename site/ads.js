// VAlex - affichage publicitaire cote navigateur.
//
// Combine quatre promotions fixes VAlex avec les campagnes boutique de
// `ad_home()`. Un emplacement payant vide reste invisible et aucune campagne
// boutique n'est inventee. Les textes distants sont inseres via textContent.

import {
  adPriceCents,
  buildAdDisplay,
  buildPurchaseParams,
  formatCents,
  newIdempotencyKey,
  validateCampaignInput,
  VALEX_HOUSE_ADS,
} from "./ads-core.mjs";

const AD_PENDING_KEY = "valex_ad_payment_pending_v1";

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

function scrollToSlide(track, slide, doc) {
  const trackLeft = track.getBoundingClientRect().left;
  const slideLeft = slide.getBoundingClientRect().left;
  const left = Math.max(0, track.scrollLeft + slideLeft - trackLeft);
  const reduceMotion = Boolean(doc.defaultView?.matchMedia?.(
    "(prefers-reduced-motion: reduce)"
  )?.matches);
  if (typeof track.scrollTo === "function") {
    track.scrollTo({ left, behavior: reduceMotion ? "auto" : "smooth" });
  } else {
    track.scrollLeft = left;
  }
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

  const section = node(doc, "section", "adzone");
  section.setAttribute("role", "region");
  section.setAttribute("aria-label", "Publicités VAlex et publicités des boutiques");
  section.setAttribute("aria-roledescription", "carrousel");

  const carousel = node(doc, "div", "adcarousel");
  const track = node(doc, "div", "adcarousel__track");
  track.setAttribute("role", "group");
  track.setAttribute("aria-label", "Photos publicitaires");
  track.setAttribute("tabindex", "0");

  const dots = node(doc, "div", "adcarousel__dots");
  dots.setAttribute("role", "group");
  dots.setAttribute("aria-label", "Choisir une publicité");

  const slides = ads.map((ad, index) => {
    const slide = adSlide(doc, ad, index, ads.length);
    track.appendChild(slide);
    return slide;
  });

  // Dix indicateurs maximum, répartis sur toute la longueur si le flux contient
  // davantage de campagnes. Chaque point rejoint sa diapositive représentative.
  const dotCount = Math.min(slides.length, 10);
  const dotTargets = Array.from({ length: dotCount }, (_, index) =>
    dotCount <= 1 ? 0 : Math.round(index * (slides.length - 1) / (dotCount - 1))
  );
  dotTargets.forEach((slideIndex, index) => {
    const dot = node(doc, "button", "adcarousel__dot");
    dot.type = "button";
    dot.setAttribute("aria-label", "Afficher la publicité " +
      (slideIndex + 1) + " sur " + ads.length);
    dot.setAttribute("aria-current", index === 0 ? "true" : "false");
    dot.addEventListener("click", () => scrollToSlide(track, slides[slideIndex], doc));
    dots.appendChild(dot);
  });

  let activeIndex = 0;
  const setActive = (index) => {
    activeIndex = Math.max(0, Math.min(slides.length - 1, index));
    let activeDot = 0, activeDistance = Number.POSITIVE_INFINITY;
    dotTargets.forEach((target, index) => {
      const distance = Math.abs(target - activeIndex);
      if (distance < activeDistance) { activeDistance = distance; activeDot = index; }
    });
    Array.from(dots.children).forEach((dot, index) => {
      dot.setAttribute("aria-current", index === activeDot ? "true" : "false");
    });
  };
  const updateActive = () => {
    const trackLeft = track.getBoundingClientRect().left;
    let nearest = 0;
    let distance = Number.POSITIVE_INFINITY;
    slides.forEach((slide, index) => {
      const offset = Math.abs(slide.getBoundingClientRect().left - trackLeft);
      if (offset < distance) {
        distance = offset;
        nearest = index;
      }
    });
    setActive(nearest);
  };

  let scrollFrame = 0;
  track.addEventListener("scroll", () => {
    if (scrollFrame) return;
    const raf = doc.defaultView?.requestAnimationFrame ||
      ((callback) => setTimeout(callback, 16));
    scrollFrame = raf(() => {
      scrollFrame = 0;
      updateActive();
    });
  }, { passive: true });
  track.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = Math.max(0, Math.min(slides.length - 1,
      activeIndex + (event.key === "ArrowRight" ? 1 : -1)));
    setActive(next);
    scrollToSlide(track, slides[next], doc);
  });

  carousel.appendChild(track);
  carousel.appendChild(dots);
  section.appendChild(carousel);
  host.appendChild(section);
  updateActive();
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
  // Achat direct depuis le portefeuille VAlex : aucun paiement externe en attente.
  const { data, error } = await client().rpc("ad_purchase", params);
  if (error) throw new Error(error.message || "paiement_publicite_indisponible");
  if (!data) throw new Error("paiement_publicite_indisponible");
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
