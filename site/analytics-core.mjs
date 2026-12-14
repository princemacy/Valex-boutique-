// Analytics helpers shared by the browser and the Cloudflare Worker.
// Keep these values coarse: never return full URLs, queries, IPs, or hardware models.

const ROUTE_LABELS = Object.freeze({
  "": "home",
  accueil: "home",
  catalogue: "catalogue",
  recherche: "search",
  boutique: "shop",
  produit: "product",
  compte: "account",
  panier: "cart",
  commandes: "orders",
  portefeuille: "wallet",
  abonnement: "subscription",
  partenaire: "partner",
  assistant: "assistant",
  favoris: "favorites"
});

const AI_AGENT_PATTERNS = Object.freeze([
  { agent: "openai_gptbot", accessMode: "training_crawl", pattern: /\bGPTBot(?:\/[0-9.]+)?\b/i },
  { agent: "openai_oai_searchbot", accessMode: "ai_search_crawl", pattern: /\bOAI-SearchBot(?:\/[0-9.]+)?\b/i },
  { agent: "openai_chatgpt_user", accessMode: "user_triggered_fetch", pattern: /\bChatGPT-User(?:\/[0-9.]+)?\b/i },
  { agent: "anthropic_claudebot", accessMode: "training_crawl", pattern: /\bClaudeBot(?:\/[0-9.]+)?\b/i },
  { agent: "anthropic_claude_searchbot", accessMode: "ai_search_crawl", pattern: /\bClaude-SearchBot(?:\/[0-9.]+)?\b/i },
  { agent: "anthropic_claude_user", accessMode: "user_triggered_fetch", pattern: /\bClaude-User(?:\/[0-9.]+)?\b/i },
  { agent: "perplexity_bot", accessMode: "search_crawl", pattern: /\bPerplexityBot(?:\/[0-9.]+)?\b/i },
  { agent: "perplexity_user", accessMode: "user_triggered_fetch", pattern: /\bPerplexity-User(?:\/[0-9.]+)?\b/i }
]);

const LEGAL_HOSTS = new Set([
  "confidentialite.valexboutique.store",
  "cookies.valexboutique.store",
  "conditions.valexboutique.store",
  "achats.valexboutique.store",
  "vendeurs.valexboutique.store",
  "securite.valexboutique.store",
  "aide.valexboutique.store",
  "apropos.valexboutique.store"
]);

function cleanString(value, maxLength = 80) {
  return String(value == null ? "" : value).trim().slice(0, maxLength);
}

export function routeNameFromHash(hash) {
  const raw = cleanString(hash || "#/", 200)
    .replace(/^#\/?/, "")
    .split(/[/?]/, 1)[0]
    .toLowerCase();
  return ROUTE_LABELS[raw] || "other";
}

export function routeNameFromHref(href) {
  const value = cleanString(href, 500);
  if (!value) return "other";
  if (value.startsWith("#")) return routeNameFromHash(value);
  try {
    return routeNameFromHash(new URL(value, "https://valexboutique.store/").hash);
  } catch (_) {
    return "other";
  }
}

export function buildClientAnalyticsContext({
  userAgent = "",
  platform = "",
  mobile = null,
  width = 0,
  language = ""
} = {}) {
  const ua = String(userAgent || "");
  const os = String(platform || "") + " " + ua;
  const platformFamily = /Android/i.test(os) ? "android"
    : /iPhone|iPad|iPod|iOS/i.test(os) ? "ios"
    : /Windows/i.test(os) ? "windows"
    : /Macintosh|Mac OS/i.test(os) ? "macos"
    : /Linux/i.test(os) ? "linux"
    : "other";

  const deviceClass = mobile === true || /iPhone|iPod|Android.*Mobile|\bMobile\b/i.test(ua)
    ? "phone"
    : /iPad|Tablet|Android(?!.*Mobile)/i.test(ua) ? "tablet"
    : "desktop";

  const browserFamily = /SamsungBrowser/i.test(ua) ? "samsung_internet"
    : /EdgA|EdgiOS|Edg\//i.test(ua) ? "edge"
    : /OPR\//i.test(ua) ? "opera"
    : /Firefox|FxiOS/i.test(ua) ? "firefox"
    : /CriOS|Chrome/i.test(ua) ? "chrome"
    : /Safari/i.test(ua) ? "safari"
    : "other";

  const viewportWidth = Math.max(0, Number(width) || 0);
  const viewportClass = viewportWidth < 600 ? "small"
    : viewportWidth < 1024 ? "medium"
    : "large";
  const locale = cleanString(language, 24).split(/[-_]/, 1)[0].toLowerCase() || "und";

  return {
    device_class: deviceClass,
    platform_family: platformFamily,
    browser_family: browserFamily,
    viewport_class: viewportClass,
    language: locale
  };
}

const MULTI_LABEL_PUBLIC_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk",
  "com.au", "net.au", "org.au",
  "co.nz", "com.br", "com.mx", "co.jp", "co.in",
  "com.sg", "com.hk", "com.tr", "com.tw", "com.cn"
]);

function registrableDomain(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^www\./, "");
  if (!host || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return "external";
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  return MULTI_LABEL_PUBLIC_SUFFIXES.has(lastTwo)
    ? parts.slice(-3).join(".")
    : lastTwo;
}

export function referrerHost(referrer, currentHost = "") {
  const value = cleanString(referrer, 2048);
  if (!value) return "direct";
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "other";
    const sourceDomain = registrableDomain(parsed.hostname);
    const currentDomain = registrableDomain(currentHost);
    return sourceDomain === currentDomain ? "internal" : sourceDomain;
  } catch (_) {
    return "other";
  }
}

export function classifyAIAgent(userAgent = "", cfMetadata = null) {
  const cf = cfMetadata && typeof cfMetadata === "object" ? cfMetadata : {};
  const bot = cf.botManagement && typeof cf.botManagement === "object" ? cf.botManagement : {};
  const cloudflareCategory = cleanString(cf.verifiedBotCategory || bot.verifiedBotCategory, 60);
  const cloudflareVerified = bot.verifiedBot === true || bot.signedAgent === true || Boolean(cloudflareCategory);
  const normalizedCategory = cloudflareCategory.toLowerCase();

  if (cloudflareVerified && ["ai assistant", "ai crawler", "ai search"].includes(normalizedCategory)) {
    const accessMode = normalizedCategory === "ai assistant" ? "user_triggered_assistant"
      : normalizedCategory === "ai search" ? "ai_search_crawl"
      : "ai_crawler";
    return {
      agent: "cloudflare_verified_ai_agent",
      accessMode,
      evidence: "cloudflare_verified",
      cloudflareCategory
    };
  }

  const ua = String(userAgent || "").slice(0, 1000);
  const match = AI_AGENT_PATTERNS.find((item) => item.pattern.test(ua));
  if (!match) return null;

  return {
    agent: match.agent,
    accessMode: match.accessMode,
    evidence: cloudflareVerified ? "cloudflare_verified" : "user_agent_claim",
    cloudflareCategory: cloudflareCategory || null
  };
}

export function isAIDocumentRequest(method) {
  return /^(GET|HEAD)$/i.test(String(method || ""));
}

export function publicPageCategory(hostname, pathname) {
  const host = String(hostname || "").toLowerCase();
  const path = String(pathname || "/").split("?", 1)[0].toLowerCase();

  if (path === "/robots.txt") return "robots";
  if (path === "/llms.txt") return "llms";
  if (path === "/sitemap.xml") return "sitemap";
  if (path === "/" && LEGAL_HOSTS.has(host)) return "legal";
  if (path === "/" || path === "/index.html") return "home";
  if (/^\/p\/[0-9a-f-]{36}\/?$/.test(path)) return "product";
  if (/^\/b\/[a-z0-9-]{2,60}\/?$/.test(path)) return "shop";
  if (path === "/faq" || path === "/faq/") return "faq";
  if (path === "/a-propos" || path === "/a-propos/") return "about";
  if (/^\/infos\/[a-z0-9-]+\/?$/.test(path)) return "legal";
  return null;
}
