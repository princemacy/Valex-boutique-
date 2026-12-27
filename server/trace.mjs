// Suivi VAlex côté Cloudflare : ajoute IP, lieu et type de visiteur, puis écrit dans la base.
const BOTS = [
  ["ai", /GPTBot|ChatGPT-User|OAI-SearchBot/i, "ChatGPT (OpenAI)"],
  ["ai", /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i, "Claude (Anthropic)"],
  ["ai", /PerplexityBot|Perplexity-User/i, "Perplexity"],
  ["ai", /Bytespider/i, "Bytespider (ByteDance)"],
  ["ai", /CCBot/i, "Common Crawl"],
  ["ai", /meta-externalagent|meta-externalfetcher/i, "Meta AI"],
  ["ai", /Amazonbot/i, "Amazonbot"],
  ["search_bot", /Googlebot|Google-InspectionTool|AdsBot-Google/i, "Google"],
  ["search_bot", /bingbot/i, "Bing"],
  ["search_bot", /Applebot|DuckDuckBot|YandexBot|Baiduspider/i, "Autre moteur"],
  ["preview", /facebookexternalhit|Facebot/i, "Aperçu Facebook"],
  // Les navigateurs intégrés aux applications ne sont pas des robots.
  ["preview", /^WhatsApp\/|TelegramBot|Twitterbot|LinkedInBot|Slackbot|Discordbot/i, "Aperçu de lien"],
  ["bot", /bot\b|crawl|spider|curl\/|wget|python-|Go-http-client|HeadlessChrome|scrapy/i, "Robot non identifié"],
];
export function classify(ua) {
  if (!ua || ua.length < 20 && !/^WhatsApp\//i.test(ua)) return { actor: "suspect", actor_name: "Signature vide ou anormale" };
  for (const [actor, re, name] of BOTS) if (re.test(ua)) return { actor, actor_name: name };
  return { actor: "human", actor_name: null };
}
export function device(ua = "", hintModel = "") {
  const model = String(hintModel || (ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\)|;)/) || [])[1] || "").trim();
  const clean = model === "K" ? "" : model.slice(0, 60);
  let brand = null;
  if (/iPhone/.test(ua)) brand = "Apple iPhone";
  else if (/iPad/.test(ua)) brand = "Apple iPad";
  else for (const [re, b] of [[/^(SM-|GT-|Galaxy)/i, "Samsung"], [/redmi|poco|^mi |^M2\d|^2[1-5]\d{5}/i, "Xiaomi"],
    [/tecno/i, "Tecno"], [/infinix/i, "Infinix"], [/itel/i, "Itel"], [/pixel/i, "Google"], [/moto/i, "Motorola"],
    [/huawei/i, "Huawei"], [/nokia/i, "Nokia"], [/^CPH/i, "Oppo"], [/^RMX/i, "Realme"], [/vivo/i, "Vivo"]])
    if (re.test(clean)) { brand = b; break; }
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" :
    /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /FBAN|FBAV/.test(ua) ? "Facebook" : /Instagram/.test(ua) ? "Instagram" : /TikTok|musical_ly|BytedanceWebview/i.test(ua) ? "TikTok" :
    /WhatsApp/.test(ua) ? "WhatsApp" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Edg\//.test(ua) ? "Edge" :
    /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : null;
  return { brand, model: clean || null, os, browser };
}
const text = (v, n) => { const s = String(v || "").trim().slice(0, n); return s && !/@|\d[\d .()-]{6,}\d/.test(s) ? s : null; };
export function buildTrace(req, body = {}) {
  const ua = req.headers.get("user-agent") || "", cf = req.cf || {};
  return {
    ...classify(ua), ...device(ua, body.model), consent: body.consent === true,
    ip: req.headers.get("cf-connecting-ip"), country: cf.country || null, region: cf.region || null, city: cf.city || null,
    visitor: /^s_[A-Za-z0-9-]{1,62}$/.test(body.visitor || "") ? body.visitor : null,
    route: /^[a-z_]{1,40}$/.test(body.route || "") ? body.route : null,
    item: /^[A-Za-z0-9_-]{1,80}$/.test(body.item || "") ? body.item : null,
    search: text(body.search, 80), source: text(body.source, 100), campaign: text(body.campaign, 120),
  };
}
async function save(env, sb, key, trace, auth) {
  const call = (bearer) => fetch(sb + "/rest/v1/rpc/record_trace", { method: "POST",
    headers: { apikey: key, authorization: "Bearer " + bearer, "content-type": "application/json", "cf-connecting-ip": trace.ip || "" },
    body: JSON.stringify({ p_token: env.TRACK_SECRET, p: trace }) });
  let res = await call(auth || key);
  if (res.status === 401 && auth) res = await call(key); // session expirée : on garde la visite, sans le compte
  if (!res.ok) console.warn("trace", res.status);
}
// Retourne une réponse pour /api/t, sinon null. Ne bloque jamais le site.
export function handleTrace(req, env, ctx, sb, key) {
  const url = new URL(req.url);
  if (url.pathname === "/api/t") {
    if (req.method !== "POST" || req.headers.get("origin") !== url.origin) return new Response(null, { status: 403 });
    if (env.TRACK_SECRET) ctx.waitUntil((async () => {
      const raw = await req.text(); if (raw.length > 2000) return;
      const auth = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
      await save(env, sb, key, buildTrace(req, JSON.parse(raw)), auth);
    })().catch(() => {}));
    return new Response(null, { status: 204 });
  }
  // Les robots n'exécutent souvent pas le JavaScript : on les note à la demande de la page.
  const isPage = req.method === "GET" && !/\.(?!html$)[a-z0-9]{2,5}$/i.test(url.pathname) && !url.pathname.startsWith("/api/");
  if (env.TRACK_SECRET && isPage && classify(req.headers.get("user-agent") || "").actor !== "human") {
    const t = buildTrace(req);
    t.route = url.pathname.split("/")[1].replace(/[^a-z_]/gi, "_").toLowerCase().slice(0, 40) || "home";
    ctx.waitUntil(save(env, sb, key, t).catch(() => {}));
  }
  return null;
}
