import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { Image } from "npm:imagescript@4.0.1";
import {
  buildProductImageQueries,
  normalizeProductTerm,
  scoreImageCandidate,
} from "./core/product-image-discovery.mjs";

const PROJECT_URL = Deno.env.get("SUPABASE_URL") || "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const admin = createClient(PROJECT_URL, SERVICE_KEY, { auth: { persistSession: false } });
const ORIGINS = new Set(["https://valexboutique.store", "https://www.valexboutique.store"]);
const CACHE_MS = 24 * 60 * 60 * 1000;
const MAX_B64 = 900000;
const MAX_DAILY = 12;
const MAX_BYTES = 3 * 1024 * 1024;

function cors(req: Request) {
  const origin = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.has(origin) ? origin : "https://valexboutique.store",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}
function respond(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
class RequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "invalid_request") {
    super(message); this.status = status; this.code = code;
  }
}
function cleanText(value: unknown, max = 180) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
function unique(values: unknown[], max = 12) {
  const seen = new Set<string>(), result: string[] = [];
  for (const item of values || []) {
    const label = cleanText(item, 120), key = normalizeProductTerm(label);
    if (!key || seen.has(key)) continue;
    seen.add(key); result.push(label);
    if (result.length >= max) break;
  }
  return result;
}
function cleanImage(value: unknown) {
  if (typeof value !== "string") throw new RequestError("Joignez une photo du produit.", 400, "image_required");
  const raw = value.replace(/^data:image\/(?:jpeg|png|webp);base64,/i, "");
  if (!raw || raw.length > MAX_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    throw new RequestError("La photo est trop volumineuse ou invalide. Réduisez-la puis réessayez.", 413, "invalid_image");
  }
  return raw;
}
function encode64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  return btoa(binary);
}
async function sha(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function parseJson(value: string) {
  const clean = String(value || "").trim().replace(/^\s*json\s*/i, "");
  try { return JSON.parse(clean); } catch {
    const match = clean.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try { return JSON.parse(match[0]); } catch { return null; }
  }
}
let keyCache: Record<string, string> = {};
let keyCacheAt = 0;
async function secrets() {
  if (Object.keys(keyCache).length && Date.now() - keyCacheAt < 300000) return keyCache;
  const result = await admin.rpc("vault_get", { p_names: ["pixabay", "serper", "gemini", "gemini_old"] });
  if (result.error || !result.data) throw new Error("Le coffre VAlex des fournisseurs est indisponible.");
  keyCache = result.data as Record<string, string>;
  keyCacheAt = Date.now();
  return keyCache;
}

let modelCache: string[] = [];
let modelCacheAt = 0;
async function models(key: string) {
  if (modelCache.length && Date.now() - modelCacheAt < 300000) return modelCache;
  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(12000),
    });
    const payload = await response.json().catch(() => ({}));
    if (response.ok) {
      const ids = (payload.models || [])
        .filter((model: any) => (model.supportedGenerationMethods || []).includes("generateContent"))
        .map((model: any) => String(model.name || "").replace(/^models\//, ""))
        .filter((id: string) => /flash/i.test(id) && !/audio|tts|live|embed|thinking|image-generation/i.test(id));
      const preferred = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash"];
      modelCache = [...preferred.filter((id) => ids.includes(id)), ...ids.filter((id) => !preferred.includes(id))].slice(0, 3);
    }
  } catch (_) { /* fallback below */ }
  if (!modelCache.length) modelCache = ["gemini-2.5-flash", "gemini-2.0-flash"];
  modelCacheAt = Date.now();
  return modelCache;
}
async function vision(key: string, parts: unknown[], jsonMode = true) {
  let last = "Gemini n’a pas renvoyé de réponse exploitable.";
  for (const model of await models(key)) {
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0.15, maxOutputTokens: 1800, ...(jsonMode ? { responseMimeType: "application/json" } : {}) },
        }),
        signal: AbortSignal.timeout(35000),
      });
      const payload = await response.json().catch(() => ({}));
      const answer = (payload.candidates?.[0]?.content?.parts || []).map((part: any) => String(part.text || "")).join("");
      if (response.ok && answer.trim()) return answer;
      last = "Gemini HTTP " + response.status + ": " + cleanText(payload.error?.message || "réponse vide", 160);
      if (response.status === 401 || response.status === 403) break;
    } catch (error) { last = cleanText((error as Error).message || error, 160); }
  }
  throw new Error(last);
}

async function identifyProduct(image: string, description: string, key: string) {
  const mime = image.startsWith("iVBORw0KGgo") ? "image/png" : "image/jpeg";
  const prompt = [
    "Tu es le moteur de reconnaissance des produits d’une marketplace haïtienne.",
    "Identifie l’objet principal réellement vendu, quel que soit son rayon : vêtements, chaussures, alimentation, agriculture, pièces détachées, outils, électronique, téléphonie, maison, artisanat, beauté non réglementée, fournitures, jouets, objets rares ou produits locaux.",
    "Le créole haïtien peut avoir plusieurs appellations. Propose des noms naturels en créole haïtien, français et anglais courant.",
    "N’invente jamais une marque, un modèle, une matière, une taille, une fonction, une compatibilité ni une certification. Les champs incertains doivent être null et signalés.",
    "Ignore les personnes, mannequins, décorations et accessoires qui ne sont pas vendus.",
    "Si plusieurs objets apparaissent, indique l’objet principal seulement si tu peux le déterminer. Sinon utilise confidence low.",
    "Réponds uniquement en JSON : {product_type,canonical_name,brand,model,visible_features,uncertain_fields,confidence,search_terms:{ht:[],fr:[],en:[]}}.",
    "Description facultative du vendeur (indice, pas preuve) : " + (description || "aucune"),
  ].join(" ");
  const answer = await vision(key, [
    { text: prompt },
    { inline_data: { mime_type: mime, data: image } },
  ]);
  const parsed = parseJson(answer);
  const productType = cleanText(parsed?.product_type, 100);
  const canonical = cleanText(parsed?.canonical_name, 120);
  if (!productType || !canonical) {
    throw new RequestError("Je n’arrive pas encore à identifier cet objet avec suffisamment de certitude. Ajoutez son nom ou une photo plus nette.", 422, "product_not_identified");
  }
  const terms = parsed.search_terms || {};
  return {
    product_type: productType,
    canonical_name: canonical,
    brand: cleanText(parsed.brand, 80) || null,
    model: cleanText(parsed.model, 100) || null,
    visible_features: unique(Array.isArray(parsed.visible_features) ? parsed.visible_features : [], 10),
    uncertain_fields: unique(Array.isArray(parsed.uncertain_fields) ? parsed.uncertain_fields : [], 8),
    confidence: ["high", "medium", "low"].includes(String(parsed.confidence)) ? parsed.confidence : "low",
    search_terms: {
      ht: unique(Array.isArray(terms.ht) ? terms.ht : [], 8),
      fr: unique(Array.isArray(terms.fr) ? terms.fr : [], 8),
      en: unique(Array.isArray(terms.en) ? terms.en : [], 8),
    },
  };
}

async function resolveShop(userId: string) {
  const owned = await admin.from("shops").select("id,name,owner_id,is_demo")
    .eq("owner_id", userId).eq("is_demo", false).limit(1).maybeSingle();
  if (owned.data) return owned.data;
  const [influencer, partner] = await Promise.all([
    admin.from("influencer_shop_access").select("shop_id,permissions").eq("influencer_id", userId).eq("status", "active").limit(20),
    admin.from("seller_partner_agreements").select("shop_id,permissions,accepted_terms,starts_at,ends_at")
      .eq("partner_id", userId).eq("status", "active").eq("accepted_terms", true).limit(20),
  ]);
  const now = Date.now();
  const iShop = (influencer.data || []).find((row: any) =>
    Array.isArray(row.permissions) && row.permissions.includes("media.manage") && row.permissions.includes("products.read"))?.shop_id;
  const pShop = (partner.data || []).find((row: any) =>
    Array.isArray(row.permissions) && row.permissions.includes("media.manage") && row.permissions.includes("products.read") &&
    new Date(row.starts_at).getTime() <= now && new Date(row.ends_at).getTime() > now)?.shop_id;
  const shopId = iShop || pShop;
  if (!shopId) return null;
  const result = await admin.from("shops").select("id,name,owner_id,is_demo").eq("id", shopId).eq("is_demo", false).maybeSingle();
  return result.data || null;
}

async function findConcept(product: any) {
  const identity = [product.product_type, product.brand || "", product.model || "", product.canonical_name]
    .map(normalizeProductTerm).join("|");
  const conceptKey = await sha(identity);
  const columns = "id,concept_key,product_type,brand,model,canonical_term,aliases,status,votes_count,shops_count";
  const existing = await admin.from("product_image_concepts").select(columns).eq("concept_key", conceptKey).maybeSingle();
  if (existing.error) throw new Error("Le dictionnaire des noms est indisponible.");
  if (existing.data) return existing.data;
  const inserted = await admin.from("product_image_concepts").insert({
    concept_key: conceptKey,
    product_type: product.product_type,
    brand: product.brand,
    model: product.model,
    canonical_term: product.canonical_name,
    canonical_normalized: normalizeProductTerm(product.canonical_name),
    status: "provisional",
    visual_confidence: product.confidence,
  }).select(columns).single();
  if (!inserted.error && inserted.data) return inserted.data;
  const raced = await admin.from("product_image_concepts").select(columns).eq("concept_key", conceptKey).maybeSingle();
  if (raced.data) return raced.data;
  throw new Error("Impossible d’enregistrer ce nouveau produit dans le dictionnaire.");
}

async function loadVotes(conceptId: string) {
  const result = await admin.from("product_image_term_votes")
    .select("user_id,shop_id,selected_term,other_names")
    .eq("concept_id", conceptId).limit(500);
  if (result.error) throw new Error("Impossible de lire les noms confirmés.");
  return result.data || [];
}
function summarizeVotes(votes: any[]) {
  const byUser = new Map<string, any>();
  for (const vote of votes) if (vote.user_id && !byUser.has(vote.user_id)) byUser.set(vote.user_id, vote);
  const rows = [...byUser.values()];
  const groups = new Map<string, any>();
  for (const vote of rows) {
    const label = cleanText(vote.selected_term, 120);
    const normalized = normalizeProductTerm(label);
    if (!normalized) continue;
    const item = groups.get(normalized) || { label, count: 0, shops: new Set<string>() };
    item.count += 1;
    item.shops.add(vote.shop_id);
    groups.set(normalized, item);
  }
  const ranked = [...groups.entries()].sort((a, b) => b[1].count - a[1].count);
  const winner = ranked[0]?.[1] || null;
  const total = rows.length;
  const share = total && winner ? winner.count / total : 0;
  const winningShops = winner ? winner.shops.size : 0;
  const verified = Boolean(winner && total >= 5 && winningShops >= 3 && share >= 0.7);
  return {
    verified,
    canonical_term: verified ? winner.label : null,
    total_votes: total,
    distinct_shops: new Set(rows.map((row) => row.shop_id)).size,
    winning_votes: winner ? winner.count : 0,
    winning_shops: winningShops,
    winning_share: Number(share.toFixed(4)),
    aliases: unique(rows.flatMap((row) => [row.selected_term, ...(Array.isArray(row.other_names) ? row.other_names : [])]), 40),
  };
}

async function saveVote(userId: string, shopId: string, conceptId: string, selected: string, otherNames: string[]) {
  const existing = await admin.from("product_image_term_votes").select("selected_term,other_names")
    .eq("concept_id", conceptId).eq("user_id", userId).maybeSingle();
  if (existing.data) {
    return { already_answered: true, selected_term: existing.data.selected_term, summary: summarizeVotes(await loadVotes(conceptId)) };
  }
  const inserted = await admin.from("product_image_term_votes").insert({
    concept_id: conceptId, user_id: userId, shop_id: shopId,
    selected_term: selected, normalized_term: normalizeProductTerm(selected), other_names: otherNames,
  });
  if (inserted.error && inserted.error.code !== "23505") throw new Error("La réponse n’a pas pu être enregistrée.");
  const votes = await loadVotes(conceptId);
  const summary = summarizeVotes(votes);
  await admin.from("product_image_concepts").update({
    canonical_term: summary.canonical_term || selected,
    canonical_normalized: normalizeProductTerm(summary.canonical_term || selected),
    aliases: summary.aliases,
    status: summary.verified ? "verified" : "provisional",
    votes_count: summary.total_votes,
    shops_count: summary.distinct_shops,
    updated_at: new Date().toISOString(),
  }).eq("id", conceptId);
  return { already_answered: false, selected_term: selected, summary };
}

async function loadCache(cacheKey: string) {
  const result = await admin.from("product_image_search_cache")
    .select("response,expires_at").eq("cache_key", cacheKey).maybeSingle();
  if (!result.data || new Date(result.data.expires_at).getTime() <= Date.now()) return null;
  return result.data.response;
}
async function saveCache(cacheKey: string, provider: string, response: unknown) {
  await admin.from("product_image_search_cache").upsert({
    cache_key: cacheKey,
    provider,
    response,
    expires_at: new Date(Date.now() + CACHE_MS).toISOString(),
  }, { onConflict: "cache_key" });
}

function queryLanguage(query: string) {
  const normalized = normalizeProductTerm(query);
  if (/\b(phone|shirt|shoe|sneaker|bag|watch|laptop|charger|battery|headphones|camera|chair|table|toy|bottle|makeup|tool|drill|speaker|tablet)\b/i.test(normalized)) return "en";
  // Pixabay does not accept ht; Haitian Creole queries are retained with fr as lang.
  return "fr";
}
async function searchPixabay(key: string, query: string) {
  const url = new URL("https://pixabay.com/api/");
  url.searchParams.set("key", key);
  url.searchParams.set("q", query.slice(0, 100));
  url.searchParams.set("lang", queryLanguage(query));
  url.searchParams.set("image_type", "photo");
  url.searchParams.set("orientation", "all");
  url.searchParams.set("safesearch", "true");
  url.searchParams.set("per_page", "30");
  url.searchParams.set("order", "popular");
  const response = await fetch(url, { signal: AbortSignal.timeout(18000) });
  if (response.status === 429) return [];
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Pixabay HTTP " + response.status);
  return (Array.isArray(payload.hits) ? payload.hits : []).map((hit: any) => ({
    provider: "pixabay",
    image_id: Number(hit.id) || null,
    title: cleanText(hit.tags || query, 180),
    tags: unique(String(hit.tags || "").split(","), 20),
    creator: cleanText(hit.user, 100),
    preview_url: cleanText(hit.webformatURL || hit.previewURL, 1000),
    thumbnail_url: cleanText(hit.previewURL, 1000),
    page_url: cleanText(hit.pageURL, 1000),
    image_url: cleanText(hit.largeImageURL || hit.webformatURL, 1000),
    width: Number(hit.imageWidth) || null,
    height: Number(hit.imageHeight) || null,
    license: "Pixabay Content License",
    rights_state: "pixabay_license_review_required",
  }));
}
async function searchGoogleImages(key: string, query: string) {
  const response = await fetch("https://google.serper.dev/images", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-KEY": key },
    body: JSON.stringify({ q: query.slice(0, 180), gl: "ht", hl: "fr", num: 20 }),
    signal: AbortSignal.timeout(18000),
  });
  if (!response.ok) throw new Error("Google Images HTTP " + response.status);
  const payload = await response.json().catch(() => ({}));
  return (Array.isArray(payload.images) ? payload.images : []).map((item: any) => ({
    provider: "google_images",
    title: cleanText(item.title || item.source, 180),
    creator: cleanText(item.source || item.domain, 100),
    preview_url: cleanText(item.thumbnailUrl || item.imageUrl, 1000),
    thumbnail_url: cleanText(item.thumbnailUrl || "", 1000),
    page_url: cleanText(item.link || "", 1000),
    image_url: cleanText(item.imageUrl || "", 1000),
    width: Number(item.imageWidth) || null,
    height: Number(item.imageHeight) || null,
    license: "Non vérifiée",
    rights_state: "unknown_rights",
    match_level: "unverified_reference",
  }));
}

async function catalogueMatches(product: any) {
  const values = unique([product.brand, product.model, product.canonical_name, product.product_type], 6);
  const words = unique(values.flatMap((value) => normalizeProductTerm(value).split(" ").filter((word) => word.length >= 3)), 6);
  if (!words.length) return [];
  const filter = words.map((word) => "title.ilike.%" + word.replace(/[%,()]/g, "") + "%").join(",");
  const result = await admin.from("catalog_products")
    .select("id,title,category_label,shop_name,shop_city,shop_department,shop_verified")
    .eq("is_demo", false).or(filter).limit(40);
  if (result.error) return [];
  return (result.data || []).map((item: any) => {
    const title = normalizeProductTerm(item.title || "");
    const hits = words.filter((word) => title.includes(word)).length;
    return { item, score: Math.round(100 * hits / words.length) };
  }).filter((row) => row.score >= 25)
    .sort((a, b) => b.score - a.score).slice(0, 5)
    .map(({ item, score }) => ({
      id: item.id, title: cleanText(item.title, 140), category: cleanText(item.category_label, 100),
      shop_name: cleanText(item.shop_name, 100), city: cleanText(item.shop_city, 80),
      department: cleanText(item.shop_department, 80), shop_verified: item.shop_verified === true,
      match_score: score,
    }));
}

