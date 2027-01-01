// Suivi VAlex côté Cloudflare. Les données de parcours/appareil sont collectées
// uniquement après consentement ; l'IP sert à la sécurité et à une localisation approximative.
const BOTS = [
  ["ai", /GPTBot|ChatGPT-User|OAI-SearchBot/i, "ChatGPT (OpenAI)"],
  ["ai", /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i, "Claude (Anthropic)"],
  ["ai", /PerplexityBot|Perplexity-User/i, "Perplexity"],
  ["ai", /Bytespider/i, "Bytespider (ByteDance)"],
  ["ai", /CCBot/i, "Common Crawl"],
  ["ai", /meta-externalagent|meta-externalfetcher/i, "Meta AI"],
  ["ai", /Google-Agent\b/i, "Agent Google (navigation à la demande)"],
  ["bot", /GoogleOther-Image(?:\/|\b)/i, "GoogleOther Image"],
  ["bot", /GoogleOther-Video(?:\/|\b)/i, "GoogleOther Video"],
  ["bot", /GoogleOther(?:\/|\b)/i, "GoogleOther (crawler Google générique)"],
  ["ai", /Amazonbot/i, "Amazonbot"],
  ["search_bot", /Googlebot|Google-InspectionTool|AdsBot-Google/i, "Google"],
  ["search_bot", /bingbot/i, "Bing"],
  ["search_bot", /Applebot|DuckDuckBot|YandexBot|Baiduspider/i, "Autre moteur"],
  ["preview", /facebookexternalhit|Facebot/i, "Aperçu Facebook"],
  // Les navigateurs intégrés aux applications ne sont pas automatiquement des robots.
  ["preview", /^WhatsApp\/|TelegramBot|Twitterbot|LinkedInBot|Slackbot|Discordbot/i, "Aperçu de lien"],
  ["bot", /^(?:curl|wget|python(?:-|\/)|aiohttp|Go-http-client|node(?:-fetch)?(?:\/|$)|undici|axios|PostmanRuntime|HTTPie|Java\/|Ruby|libwww-perl|scrapy)/i, "Terminal ou script"],
  ["bot", /bot\b|crawl|spider|curl\/|wget|python-|Go-http-client|HeadlessChrome|scrapy/i, "Robot non identifié"],
];

export function classify(ua) {
  const value = String(ua || "");
  for (const [actor, re, name] of BOTS) {
    if (re.test(value)) return { actor, actor_name: name };
  }
  if (value.length < 20) return { actor: "suspect", actor_name: "Signature vide ou anormale" };
  return { actor: "human", actor_name: null };
}

const safeText = (value, max) => {
  const result = String(value || "").trim().slice(0, max);
  return result && !/@|\d[\d .()-]{6,}\d/.test(result) ? result : null;
};
const safeVersion = (value) => {
  const result = String(value || "").trim().slice(0, 24);
  return /^[0-9A-Za-z._+-]+$/.test(result) ? result : null;
};
const int = (value, max) => Number.isFinite(value) && value >= 0
  ? Math.min(Math.round(value), max)
  : null;

export function device(ua = "", hintModel = "") {
  const value = String(ua || "");
  const model = String(hintModel || (value.match(/Android [\d.]+; ([^;)]+?)(?: Build|\)|;)/) || [])[1] || "").trim();
  const clean = model === "K" ? "" : model.slice(0, 60);
  let brand = null;
  if (/iPhone|iPad|iPod/.test(value)) brand = "Apple";
  else if (/^(SM-|GT-|Galaxy)/i.test(clean)) brand = "Samsung";
  else if (/redmi|poco|^mi |^M2\d|^2[1-5]\d{5}/i.test(clean)) brand = "Xiaomi";
  else if (/tecno/i.test(clean)) brand = "Tecno";
  else if (/infinix/i.test(clean)) brand = "Infinix";
  else if (/itel/i.test(clean)) brand = "Itel";
  else if (/pixel/i.test(clean)) brand = "Google";
  else if (/moto/i.test(clean)) brand = "Motorola";
  else if (/huawei/i.test(clean)) brand = "Huawei";
  else if (/nokia/i.test(clean)) brand = "Nokia";
  else if (/^CPH/i.test(clean)) brand = "Oppo";
  else if (/^RMX/i.test(clean)) brand = "Realme";
  else if (/vivo/i.test(clean)) brand = "Vivo";

  const os = /Android/i.test(value) ? "Android" :
    /iPhone|iPad|iPod/i.test(value) ? "iOS" :
    /Windows/i.test(value) ? "Windows" :
    /Mac OS X|Macintosh/i.test(value) ? "macOS" :
    /Linux/i.test(value) ? "Linux" : null;

  const browser = /FBAN|FBAV/.test(value) ? "Facebook" :
    /Instagram/.test(value) ? "Instagram" :
    /TikTok|musical_ly|BytedanceWebview/i.test(value) ? "TikTok" :
    /WhatsApp/.test(value) ? "WhatsApp" :
    /SamsungBrowser/.test(value) ? "Samsung Internet" :
    /Edg\//.test(value) ? "Edge" :
    /OPR\/|Opera/.test(value) ? "Opera" :
    /Firefox|FxiOS/.test(value) ? "Firefox" :
    /Chrome|CriOS/.test(value) ? "Chrome" :
    /Safari/.test(value) ? "Safari" : null;
  const versionMatch = value.match(/(?:Chrome|CriOS|Edg|Firefox|Version|SamsungBrowser|OPR)\/([0-9.]+)/);
  const tablet = /iPad|Tablet|SM-T|Tab\b/i.test(value + " " + clean);
  const mobile = !tablet && /Mobile|iPhone|Android/i.test(value);
  return {
    brand,
    model: clean || null,
    device_type: tablet ? "tablet" : mobile ? "mobile" : "desktop",
    os,
    browser,
    browser_version: versionMatch ? versionMatch[1].slice(0, 24) : null,
  };
};

const EVENTS = ["page", "leave", "click", "dead", "rage", "error", "api_error", "notfound", "blank"];
// Une panne garde le nom générique de la page, même sans accord : sinon on ne peut pas la réparer.
const FAILURES = ["error", "api_error", "blank"];
// Libellés techniques : aucun email, numéro, paramètre d'URL ou jeton n'est conservé.
export const scrub = (value) => String(value || "")
  .replace(/\S+@\S+/g, "[email]")
  .replace(/\d[\d .()-]{6,}\d/g, "[num]")
  .replace(/\?\S*/g, "")
  .replace(/eyJ[\w.-]+/g, "[jeton]")
  .trim().slice(0, 120) || null;

const route = (value) => /^[a-z0-9_-]{1,60}$/.test(String(value || ""))
  ? String(value)
  : null;
const host = (value) => {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw || raw.length > 120 || !/^[a-z0-9.-]+$/.test(raw) || !raw.includes(".")) return null;
  if (raw === "valexboutique.store" || raw.endsWith(".valexboutique.store")) return null;
  return raw;
};
const utm = (value, max = 120) => {
  const raw = String(value || "").trim();
  if (!raw || raw.length > max || /[@:/?#]/.test(raw) ||
      /^[+0-9 ().-]{8,}$/.test(raw) || /\d{8,}/.test(raw)) return null;
  return raw.replace(/[^A-Za-z0-9_. -]/g, "").slice(0, max) || null;
};

export function buildTrace(req, body = {}) {
  const ua = req.headers.get("user-agent") || "";
  const cf = req.cf || {};
  const consent = body.consent === true;
  const classification = classify(ua);
  const details = device(ua, consent ? body.model : "");
  const deviceAllowed = consent || classification.actor !== "human";
  const referrerHost = host(body.referrer_host);
  const source = utm(body.source, 100) || utm(body.utm_source, 100) || referrerHost || "direct";
  const event = EVENTS.includes(body.event) ? body.event : "page";
  return {
    ...classification,
    ...(deviceAllowed ? details : {
      brand: null, model: null, device_type: null, os: null,
      browser: null, browser_version: null
    }),
    consent,
    ip: req.headers.get("cf-connecting-ip"),
    country: safeText(cf.country, 2),
    region: consent ? safeText(cf.region, 80) : null,
    city: consent ? safeText(cf.city, 80) : null,
    region_code: consent ? safeText(cf.regionCode, 16) : null,
    postal_code: consent ? safeText(cf.postalCode, 20) : null,
    timezone: consent ? safeText(cf.timezone, 80) : null,
    operator: deviceAllowed ? safeText(cf.asOrganization, 80) : null,
    visitor: consent && /^s_[A-Za-z0-9-]{1,62}$/.test(body.visitor || "") ? body.visitor : null,
    route: consent || FAILURES.includes(event) ? route(body.route) : null,
    item: consent && /^[A-Za-z0-9_-]{1,80}$/.test(body.item || "") ? body.item : null,
    event,
    detail: scrub(body.detail),
    duration_ms: consent ? int(body.duration_ms, 1800000) : null,
    scroll: consent ? int(body.scroll, 100) : null,
    load_ms: consent ? int(body.load_ms, 120000) : null,
    screen: consent && /^\d{2,5}x\d{2,5}$/.test(body.screen || "") ? body.screen : null,
    lang: consent && /^[A-Za-z-]{2,12}$/.test(body.lang || "") ? body.lang : null,
    net: consent && /^[a-z0-9-]{2,8}$/.test(body.net || "") ? body.net : null,
    mode: consent && ["installee", "navigateur"].includes(body.mode) ? body.mode : null,
    returning: consent && typeof body.returning === "boolean" ? body.returning : null,
    search: consent ? safeText(body.search, 80) : null,
    source: consent ? source : null,
    campaign: consent ? utm(body.campaign, 120) : null,
    referrer_host: consent ? referrerHost : null,
    utm_source: consent ? utm(body.utm_source, 100) : null,
    utm_medium: consent ? utm(body.utm_medium, 100) : null,
    utm_content: consent ? utm(body.utm_content, 120) : null,
    utm_term: consent ? utm(body.utm_term, 120) : null,
    browser_version: consent ? safeVersion(body.browser_version || details.browser_version) : null,
    platform_version: consent ? safeVersion(body.platform_version) : null,
  };
}

async function save(env, sb, key, trace, auth) {
  const call = (bearer) => fetch(sb + "/rest/v1/rpc/record_trace", {
    method: "POST",
    headers: {
      apikey: key,
      authorization: "Bearer " + bearer,
      "content-type": "application/json",
      ...(trace.ip ? { "cf-connecting-ip": trace.ip } : {}),
    },
    body: JSON.stringify({ p_token: env.TRACK_SECRET, p: trace }),
  });
  let response = await call(auth || key);
  if (response.status === 401 && auth) response = await call(key);
  if (!response.ok) {
    console.warn("VAlex trace write failed", response.status);
    return false;
  }
  return true;
}

// Les requêtes d'API, ressources, scanners et aperçus de liens ne sont pas des pages vues.
const NON_PAGE_PREFIX = /^\/(?:api|auth|rest|storage|functions|rpc|media|v1)(?:\/|$)|^\/v[0-9]+\/api-docs(?:\/|$)|^\/\.well-known(?:\/|$)/i;
const SCANNER_PATH = /^\/(?:erreur\/404(?:\/|$)|(?:config|env|settings|appsettings|openapi|swagger|actuator|metrics|graphql|phpmyadmin)(?:[./]|$)|wp-(?:admin|login|json)(?:\/|$)|\.git(?:\/|$)|\.env[^/]*(?:\/|$))/i;
// Documents écrits pour les robots : on veut savoir lesquels les lisent.
const ROBOT_DOCUMENT = /^\/(?:llms|llms-full|robots)\.txt$|^\/sitemap\.xml$/i;
const NON_PAGE_EXTENSION = /\.(?:js|mjs|cjs|css|map|json|xml|txt|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp[34]|webm|pdf|zip|yml|yaml|toml|lock|wasm)$/i;

function isDocumentRequest(req) {
  const accept = req.headers.get("accept") || "";
  const destination = (req.headers.get("sec-fetch-dest") || "").toLowerCase();
  const mode = (req.headers.get("sec-fetch-mode") || "").toLowerCase();
  return destination === "document" || mode === "navigate" ||
    /(?:^|,)\s*(?:text\/html|application\/xhtml\+xml)(?:\s*;|\s*,|$)/i.test(accept);
}

export function shouldTraceNotFound(req, res) {
  try {
    if (!req || !res || req.method !== "GET" || res.status !== 404) return false;
    const url = new URL(req.url);
    const path = url.pathname;
    if (!path || path.length > 250 || /%7b[^/]+%7d/i.test(path) ||
        NON_PAGE_PREFIX.test(path) || SCANNER_PATH.test(path) || NON_PAGE_EXTENSION.test(path)) return false;
    if (!isDocumentRequest(req)) return false;
    const ua = req.headers.get("user-agent") || "";
    const actor = classify(ua).actor;
    return actor === "human" && Boolean(device(ua).browser);
  } catch (_) {
    return false;
  }
}

export function shouldTraceBotPage(req) {
  try {
    if (!req || req.method !== "GET") return false;
    const url = new URL(req.url);
    const path = url.pathname;
    if (!path || path.length > 250 || /%7b[^/]+%7d/i.test(path) || NON_PAGE_PREFIX.test(path) ||
        SCANNER_PATH.test(path) ||
        NON_PAGE_EXTENSION.test(path) && !ROBOT_DOCUMENT.test(path)) return false;
    const actor = classify(req.headers.get("user-agent") || "").actor;
    return actor === "ai" || actor === "search_bot" || actor === "bot";
  } catch (_) {
    return false;
  }
}

export function sameOriginTelemetry(req, origin) {
  const requestOrigin = req.headers.get("origin");
  if (requestOrigin) return requestOrigin === origin;
  const fetchSite = (req.headers.get("sec-fetch-site") || "").toLowerCase();
  if (fetchSite === "same-origin") return true;
  try {
    return new URL(req.headers.get("referer") || "").origin === origin;
  } catch (_) {
    return false;
  }
}

// Retourne une réponse pour /api/t, sinon null. Le suivi ne bloque pas la navigation.
export function handleTrace(req, env, ctx, sb, key) {
  const url = new URL(req.url);
  if (url.pathname !== "/api/t") {
    traceBotPage(req, env, ctx, sb, key);
    return null;
  }
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  if (!env.TRACK_SECRET || !ctx) return new Response(null, { status: 503 });
  if (!sameOriginTelemetry(req, url.origin)) return new Response(null, { status: 403 });
  return receiveTrace(req, env, ctx, sb, key);
}

// Le corps doit être lu AVANT la réponse : Cloudflare ferme la requête dès que la
// réponse part. Seule l'écriture en base continue ensuite en arrière-plan.
async function receiveTrace(req, env, ctx, sb, key) {
  try {
    const raw = await req.text();
    if (raw.length <= 4000) {
      const auth = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
      const trace = buildTrace(req, JSON.parse(raw));
      ctx.waitUntil(save(env, sb, key, trace, auth || undefined).catch(() => {}));
    }
  } catch (_) {
    console.warn("VAlex trace payload rejected");
  }
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

// robots connus, quel que soit le format demandé (beaucoup d'IA envoient */*) ; les UA vides/suspects
// ne doivent plus gonfler artificiellement le compteur des robots.
export function traceBotPage(req, env, ctx, sb, key) {
  if (!env.TRACK_SECRET || !ctx || !shouldTraceBotPage(req)) return;
  const url = new URL(req.url);
  const pathname = url.pathname;
  const pathHead = pathname.split("/").filter(Boolean)[0] || "home";
  const normalizedHead = pathHead === "p" ? "product" : pathHead === "b" ? "shop" : pathHead;
  const trace = {
    ...buildTrace(req),
    route: ROBOT_DOCUMENT.test(pathname) ? "robot_docs" : route(normalizedHead) || "home",
    event: "page",
    detail: scrub(pathname),
  };
  ctx.waitUntil(save(env, sb, key, trace).catch(() => {}));
}

// Navigation HTML humaine qui reçoit réellement une 404.
export function traceNotFound(req, res, env, ctx, sb, key) {
  if (!env.TRACK_SECRET || !ctx || !shouldTraceNotFound(req, res)) return;
  const url = new URL(req.url);
  const trace = {
    ...buildTrace(req),
    event: "notfound",
    route: "page_404",
    detail: scrub(url.pathname),
  };
  ctx.waitUntil(save(env, sb, key, trace).catch(() => {}));
}
