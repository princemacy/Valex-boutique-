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

  // This endpoint can only make unreviewed public media less accessible.
  // It cannot read or return file contents, approve, reject, delete, or alter approved media.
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

  const { data: assets, error } = await admin.from("media_assets")
    .select("id,bucket,storage_path")
    .in("bucket", ["product-images", "shop-logos"])
    .eq("status", "pending")
    .is("deleted_at", null);
  if (error) return reply({ error: "queue_read_failed" }, 500);

  let quarantined = 0;
  let failed = 0;
  for (const asset of assets || []) {
    const { error: moveError } = await admin.storage.from(asset.bucket).move(
      asset.storage_path,
      asset.storage_path,
      { destinationBucket: "media-staging" },
    );
    if (moveError) {
      failed++;
      continue;
    }
    const { error: updateError } = await admin.from("media_assets")
      .update({
        bucket: "media-staging",
        status: "pending",
        review_note: "Déplacé en stockage privé en attente de modération.",
      })
      .eq("id", asset.id);
    if (updateError) {
      await admin.storage.from("media-staging").move(
        asset.storage_path,
        asset.storage_path,
        { destinationBucket: asset.bucket },
      );
      failed++;
    } else {
      quarantined++;
    }
  }

  return reply({ total: assets?.length || 0, quarantined, failed });
});
