// Publication d'une vidéo demandée par le connecteur VAlex.
// Appelée seulement par valex-product-api, avec la clé de service.
// Téléchargement, rangement privé, contrôle automatique, puis publication si la vidéo est acceptée.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const ORIGIN = "https://valexboutique.store";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const UUID = /^[0-9a-f-]{36}$/i;
const admin = createClient(SUPABASE_URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

type Answer = { status: number; body: Record<string, unknown> };
const json = (a: Answer) => new Response(JSON.stringify(a.body), {
  status: a.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const fail = (message: string, code: string, status = 400): Answer => ({ status, body: { error: { message, code } } });

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function newTicket(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "vvt_" + btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// Lien public en https seulement : ni adresse IP, ni nom interne.
function publicUrl(value: string, base?: URL): URL | null {
  try {
    const u = new URL(value, base), h = u.hostname.toLowerCase();
    if (u.protocol !== "https:" || u.username || u.password || u.port || !/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(h) ||
      /(?:^|\.)(?:localhost|local|internal|intranet|lan|home|arpa)$/.test(h)) return null;
    return u;
  } catch { return null; }
}
function videoType(b: Uint8Array): { mime: string; ext: string } | null {
  if (b.length < 16) return null;
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: "video/webm", ext: "webm" };
  if (String.fromCharCode(...b.subarray(4, 8)) !== "ftyp") return null;
  const brand = String.fromCharCode(...b.subarray(8, 12));
  if (/^(?:avif|avis|heic|heix|hevc|mif1|msf1|M4A |M4B )$/.test(brand)) return null;
  return brand === "qt  " ? { mime: "video/quicktime", ext: "mov" } : { mime: "video/mp4", ext: "mp4" };
}
async function download(value: string): Promise<Uint8Array | Answer> {
  let target = publicUrl(value);
  if (!target) return fail("Lien de vidéo invalide. Utilisez un lien public en https.", "invalid_video_url");
  try {
    for (let hop = 0; hop < 5; hop++) {
      const response: Response = await fetch(target, {
        redirect: "manual", signal: AbortSignal.timeout(60000), headers: { "Accept": "video/mp4,video/webm,video/quicktime" },
      });
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel();
        target = publicUrl(response.headers.get("location") || "", target);
        if (!target) return fail("Le lien de la vidéo redirige vers une adresse refusée.", "invalid_video_url");
        continue;
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        return fail("La vidéo n’a pas pu être téléchargée.", "video_download_failed", 502);
      }
      const tooBig = fail("La vidéo dépasse 30 Mo.", "video_size_invalid", 413);
      if (Number(response.headers.get("content-length") || 0) > MAX_VIDEO_BYTES) { await response.body.cancel(); return tooBig; }
      const chunks: Uint8Array[] = [];
      let total = 0;
      const reader = response.body.getReader();
      for (;;) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        total += chunk.byteLength;
        if (total > MAX_VIDEO_BYTES) { await reader.cancel(); return tooBig; }
        chunks.push(chunk);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return bytes;
    }
  } catch { return fail("La vidéo n’a pas pu être téléchargée.", "video_download_failed", 502); }
  return fail("Trop de redirections pour cette vidéo.", "video_download_failed", 502);
}
function rpcFailure(error: { code?: string; message?: string }): Answer {
  const message = String(error.message || "Action refusée.").slice(0, 220);
  if (error.code === "42501") return fail(message, "video_forbidden", 403);
  if (String(error.code || "").startsWith("PT4")) return fail("Trop de vidéos envoyées pour le moment. Réessayez plus tard.", "video_quota_exceeded", 429);
  return fail(message, "video_refused", 400);
}
async function current(keyId: string, postId: string): Promise<Record<string, unknown>> {
  const { data } = await admin.rpc("valex_product_api_video_list", { p_api_key_id: keyId, p_post_id: postId });
  return { object: "valex.video", ...(data?.data?.[0] || { post_id: postId }) };
}
async function moderate(keyId: string, postId: string, ticket: string): Promise<Answer> {
  try {
    const response = await fetch(SUPABASE_URL + "/functions/v1/valex-auto-moderate", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + SERVICE, "apikey": SERVICE, "Content-Type": "application/json",
        "x-valex-api-key-id": keyId, "x-valex-video-ticket": ticket,
      },
      body: JSON.stringify({ postId }),
    });
    await response.body?.cancel();
    if (!response.ok) console.warn("[VALEX_CONNECTOR_VIDEO]", postId, "moderation", response.status);
  } catch (error) { console.warn("[VALEX_CONNECTOR_VIDEO]", postId, String((error as Error).message || error)); }
  const body = await current(keyId, postId);
  return { status: body.status === "published" ? 201 : 202, body };
}
async function post(input: any): Promise<Answer> {
  const bytes = await download(String(input.video_url || ""));
  if (!(bytes instanceof Uint8Array)) return bytes;
  const type = videoType(bytes);
  if (!type) return fail("Ce lien ne donne pas un fichier vidéo MP4, WebM ou MOV. Utilisez le lien direct du fichier.", "unsupported_video_type", 415);
  const ticket = newTicket();
  const { data, error } = await admin.rpc("valex_product_api_video_create", {
    p_api_key_id: input.key_id, p_shop_id: input.shop_id || null, p_product_id: input.product_id || null,
    p_title: input.title || null, p_caption: input.caption || null, p_extension: type.ext,
    p_idempotency_key: String(input.idempotency_key || ""), p_ticket_hash: await sha256(ticket),
  });
  if (error || !data?.post_id) return rpcFailure(error || {});
  if (data.replayed) return { status: 200, body: { ...(await current(input.key_id, data.post_id)), replayed: true } };
  let stored = false;
  try {
    const response = await fetch(ORIGIN + "/api/media/video/upload", {
      method: "POST",
      headers: {
        "x-valex-video-ticket": ticket, "Content-Type": type.mime, "X-File-Size": String(bytes.length),
        "X-Media-Kind": "post", "X-Media-Id": data.post_id,
      },
      body: bytes,
    });
    stored = response.ok;
    if (!stored) console.warn("[VALEX_CONNECTOR_VIDEO]", data.post_id, "upload", response.status, (await response.text()).slice(0, 120));
  } catch (e) { console.warn("[VALEX_CONNECTOR_VIDEO]", data.post_id, "upload", String((e as Error).message || e)); }
  if (!stored) {
    // Pas de fiche vide : la personne peut recommencer avec le même identifiant d'envoi.
    await admin.from("video_posts").delete().eq("id", data.post_id).eq("moderation_status", "pending");
    return fail("La vidéo n’a pas pu être enregistrée. Réessayez dans quelques minutes.", "video_upload_failed", 503);
  }
  return await moderate(input.key_id, data.post_id, ticket);
}
async function retry(input: any): Promise<Answer> {
  const ticket = newTicket();
  const { data, error } = await admin.rpc("valex_product_api_video_retry", {
    p_api_key_id: input.key_id, p_post_id: input.post_id, p_ticket_hash: await sha256(ticket),
  });
  if (error || !data?.post_id) return rpcFailure(error || {});
  return await moderate(input.key_id, data.post_id, ticket);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(fail("Méthode non autorisée.", "method_not_allowed", 405));
  const given = await sha256(req.headers.get("Authorization") || "");
  if (!SERVICE || given !== await sha256("Bearer " + SERVICE)) return json(fail("Accès refusé.", "unauthorized", 401));
  let input: any;
  try { input = await req.json(); } catch { return json(fail("JSON invalide.", "invalid_json")); }
  const ids = [input?.shop_id, input?.product_id].filter(Boolean);
  if (!UUID.test(String(input?.key_id || "")) || ids.some((x) => !UUID.test(String(x)))) return json(fail("Identifiant invalide.", "invalid_identifier"));
  let work: Promise<Answer>;
  if (input.action === "post") work = post(input);
  else if (input.action === "retry" && UUID.test(String(input.post_id || ""))) work = retry(input);
  else if (input.action === "moderate" && UUID.test(String(input.post_id || "")) && /^vvt_[A-Za-z0-9_-]{43}$/.test(String(input.ticket || ""))) {
    // Fichier déjà envoyé depuis la page du lien privé.
    work = moderate(input.key_id, input.post_id, input.ticket);
  } else return json(fail("Action inconnue.", "invalid_action"));
  const safe = work.catch((error) => {
    console.error("[VALEX_CONNECTOR_VIDEO]", String((error as Error).message || error));
    return fail("La publication de la vidéo a échoué.", "video_failed", 503);
  });
  // Le travail continue même si l'assistant n'attend plus la réponse.
  (globalThis as any).EdgeRuntime?.waitUntil?.(safe);
  return json(await safe);
});
