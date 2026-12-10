import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const ALLOWED_ORIGIN = "https://valexboutique.store";
const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Vary": "Origin",
};
const reply = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (origin && origin !== ALLOWED_ORIGIN) return reply({ error: "origin_not_allowed" }, 403);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !anonKey) return reply({ error: "server_configuration_missing" }, 500);

  // The endpoint only privatizes objects that have no media record and no catalog/profile reference.
  // It never deletes, publishes, returns object paths, or modifies referenced/approved media.
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const authHeader = req.headers.get("Authorization") || "";
  const bearer = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = bearer?.[1]?.trim() || "";
  if (!token) return reply({ error: "unauthorized" }, 401);
  const user = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await admin.auth.getUser(token);
  if (authError || !authData.user) return reply({ error: "invalid_session" }, 401);
  const [{ data: role }, { data: aal }] = await Promise.all([
    user.rpc("current_staff_role"),
    user.rpc("current_aal"),
  ]);
  if (!["owner", "admin", "moderator"].includes(String(role || ""))) return reply({ error: "staff_only" }, 403);
  if (aal !== "aal2") return reply({ error: "aal2_required" }, 403);
  const { data: candidates, error } = await admin.rpc("list_unreferenced_public_media");
  if (error) return reply({ error: "orphan_scan_failed" }, 500);

  let quarantined = 0;
  let failed = 0;
  for (const item of candidates || []) {
    const { error: moveError } = await admin.storage.from(item.source_bucket).move(
      item.storage_path,
      item.storage_path,
      { destinationBucket: "media-staging" },
    );
    if (moveError) {
      failed++;
      continue;
    }
    const { error: recordError } = await admin.from("media_orphan_quarantine").insert({
      source_bucket: item.source_bucket,
      storage_path: item.storage_path,
      owner_id: item.owner_id,
      mime: item.mime,
      bytes: item.bytes,
      original_created_at: item.original_created_at,
    });
    if (recordError) {
      await admin.storage.from("media-staging").move(
        item.storage_path,
        item.storage_path,
        { destinationBucket: item.source_bucket },
      );
      failed++;
    } else {
      quarantined++;
    }
  }
  return reply({ scanned: candidates?.length || 0, quarantined, failed });
});
