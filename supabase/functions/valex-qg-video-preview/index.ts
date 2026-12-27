import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const QG_ORIGIN = "https://qg.valexboutique.store";
const MAIN_ORIGIN = "https://valexboutique.store";
const MAX_VIDEO_BYTES = 30 * 1024 * 1024;
const cors = {
  "Access-Control-Allow-Origin": QG_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "private, no-store, max-age=0" },
  });
const validUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function isPrivateR2VideoPath(path: string, ownerId: string): boolean {
  const parts = String(path || "").split("/");
  return parts.length === 2 &&
    parts[0] === ownerId &&
    /^r2-[0-9a-f-]{36}\.(?:mp4|webm|mov)$/i.test(parts[1]);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const origin = req.headers.get("origin");
  if (origin && origin !== QG_ORIGIN) return json({ error: "origin_not_allowed" }, 403);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!url || !serviceKey || !token) return json({ error: "unauthorized" }, 401);

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const user = createClient(url, anonKey || serviceKey, {
    global: { headers: { Authorization: "Bearer " + token } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return json({ error: "invalid_session" }, 401);

  const { data: authorized, error: adminError } = await user.rpc("is_admin");
  if (adminError || authorized !== true) return json({ error: "admin_aal2_required" }, 403);

  let body: { postId?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const postId = body?.postId;
  if (!validUuid(postId)) return json({ error: "invalid_video_id" }, 400);

  const { data: post, error: postError } = await admin
    .from("video_posts")
    .select("id,user_id,storage_path,moderation_status,moderation_categories")
    .eq("id", postId)
    .maybeSingle();

  if (postError) return json({ error: "video_lookup_failed" }, 500);
  if (!post) return json({ error: "video_not_found" }, 404);
  if (!isPrivateR2VideoPath(post.storage_path, post.user_id)) {
    return json({ error: "unsupported_video_storage" }, 409);
  }

  const isTechnicalReview = Array.isArray(post.moderation_categories) &&
    post.moderation_categories.includes("technical_review");
  const privatePendingPreview = post.moderation_status === "pending" ||
    (post.moderation_status === "quarantined" && isTechnicalReview);
  const publishedPreview = post.moderation_status === "published";
  if (!privatePendingPreview && !publishedPreview) return json({ error: "video_not_previewable" }, 409);

  const upstreamUrl = privatePendingPreview
    ? MAIN_ORIGIN + "/api/media/video/download"
    : MAIN_ORIGIN + "/media/videos/" + post.storage_path.split("/").map(encodeURIComponent).join("/");
  const upstream = await fetch(upstreamUrl, privatePendingPreview ? {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ postId }),
    signal: AbortSignal.timeout(45000),
  } : {
    method: "GET",
    signal: AbortSignal.timeout(45000),
  });

  if (!upstream.ok || !upstream.body) {
    return json({ error: privatePendingPreview ? "private_video_preview_unavailable" : "published_video_preview_unavailable" }, upstream.status === 403 ? 403 : 502);
  }

  const declaredLength = Number(upstream.headers.get("content-length") || 0);
  if (declaredLength > MAX_VIDEO_BYTES) {
    await upstream.body.cancel();
    return json({ error: "video_too_large" }, 413);
  }

  const reader = upstream.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_VIDEO_BYTES) {
      await reader.cancel();
      return json({ error: "video_too_large" }, 413);
    }
    chunks.push(value);
  }
  if (!totalBytes) return json({ error: "video_size_invalid" }, 413);

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const extension = post.storage_path.split(".").pop()?.toLowerCase();
  const fallbackType = extension === "webm" ? "video/webm" : extension === "mov" ? "video/quicktime" : "video/mp4";
  const upstreamType = upstream.headers.get("content-type") || "";
  const contentType = upstreamType.toLowerCase().startsWith("video/") ? upstreamType : fallbackType;

  return new Response(bytes, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": contentType,
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, no-store, max-age=0",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
