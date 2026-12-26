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

