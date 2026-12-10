import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://valexboutique.store",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== "https://valexboutique.store") return json({ error: "origin_not_allowed" }, 403);

  const url = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token || !url || !serviceKey) return json({ error: "unauthorized" }, 401);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") || serviceKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "invalid_session" }, 401);
  const [{ data: role }, { data: aal }] = await Promise.all([
    user.rpc("current_staff_role"),
    user.rpc("current_aal"),
  ]);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const action = String(body?.action || "");

  if (action === "preview") {
    const assetId = String(body?.assetId || "");
    const { data: visible, error: accessError } = await user.from("media_assets")
      .select("id,bucket,storage_path").eq("id", assetId).eq("bucket", "media-staging").maybeSingle();
    if (accessError || !visible) return json({ error: "asset_not_visible" }, 403);
    const { data, error: signError } = await admin.storage.from("media-staging").createSignedUrl(visible.storage_path, 300);
    if (signError || !data?.signedUrl) return json({ error: "preview_unavailable" }, 500);
    return json({ signedUrl: data.signedUrl, expiresIn: 300 });
  }

  if (!["owner", "admin", "moderator"].includes(String(role || ""))) return json({ error: "staff_only" }, 403);
  if (aal !== "aal2") return json({ error: "aal2_required" }, 403);

  if (action === "quarantine_pending") {
    const { data: assets, error } = await admin.from("media_assets")
      .select("id,shop_id,product_id,bucket,storage_path,status,kind")
      .in("bucket", ["product-images", "shop-logos"])
      .eq("status", "pending").is("deleted_at", null);
    if (error) return json({ error: "queue_read_failed", detail: error.message }, 500);
    const moved: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    for (const asset of assets || []) {
      const { error: moveError } = await admin.storage.from(asset.bucket).move(
        asset.storage_path, asset.storage_path, { destinationBucket: "media-staging" },
      );
      if (moveError) { failed.push({ id: asset.id, error: moveError.message }); continue; }
      // Keep catalog references intact: the old public URL now returns 404 while staged,
      // and the same path becomes valid again only after explicit approval.
      const { error: updateError } = await admin.from("media_assets")
        .update({ bucket: "media-staging", status: "pending", review_note: "Déplacé en stockage privé en attente de modération." })
        .eq("id", asset.id);
      if (updateError) {
        await admin.storage.from("media-staging").move(asset.storage_path, asset.storage_path, { destinationBucket: asset.bucket });
        failed.push({ id: asset.id, error: "metadata_update_failed:" + updateError.message });
      } else moved.push(asset.id);
    }
    return json({ total: assets?.length || 0, quarantined: moved.length, failed });
  }

  if (action === "review") {
    const assetId = String(body?.assetId || "");
    const status = String(body?.status || "");
    const note = String(body?.note || "").slice(0, 300);
    const { data: asset, error } = await admin.from("media_assets").select("*").eq("id", assetId).maybeSingle();
    if (error || !asset) return json({ error: "asset_not_found" }, 404);
    if (asset.status === "deleted" || asset.status === "rejected") return json({ error: "already_removed" }, 409);

    if (status === "approved") {
      if (asset.bucket !== "media-staging") return json({ error: "asset_not_staged" }, 409);
      const destination = asset.publish_bucket || (asset.product_id ? "product-images" : "shop-logos");
      const { error: moveError } = await admin.storage.from("media-staging").move(
        asset.storage_path, asset.storage_path, { destinationBucket: destination },
      );
      if (moveError) return json({ error: "promotion_failed", detail: moveError.message }, 500);
      const { error: updateError } = await admin.from("media_assets").update({
        bucket: destination, status: "approved", reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(), review_note: note || null,
      }).eq("id", assetId);
      if (updateError) {
        await admin.storage.from(destination).move(asset.storage_path, asset.storage_path, { destinationBucket: "media-staging" });
        return json({ error: "metadata_update_failed", detail: updateError.message }, 500);
      }
      if (!asset.product_id && destination === "shop-logos") {
        const { data: shop } = await admin.from("shops").select("logo_url,banner_url").eq("id", asset.shop_id).maybeSingle();
        if (shop) {
          const patch: Record<string, string> = {};
          if (!shop.logo_url) patch.logo_url = asset.storage_path;
          else if (!shop.banner_url) patch.banner_url = asset.storage_path;
          if (Object.keys(patch).length) await admin.from("shops").update(patch).eq("id", asset.shop_id);
        }
      }
      return json({ status: "approved", bucket: destination });
    }

    if (status === "quarantined") {
      const { error: e } = await admin.from("media_assets").update({
        status: "quarantined", reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(), review_note: note || null,
      }).eq("id", assetId);
      if (e) return json({ error: "review_update_failed", detail: e.message }, 500);
      return json({ status: "quarantined" });
    }

    if (status === "rejected") {
      if (asset.bucket === "media-staging") {
        const { error: deleteError } = await admin.storage.from("media-staging").remove([asset.storage_path]);
        if (deleteError) return json({ error: "private_delete_failed", detail: deleteError.message }, 500);
      }
      if (asset.product_id) {
        await admin.from("product_images").delete().eq("product_id", asset.product_id).eq("storage_path", asset.storage_path);
      } else if (asset.publish_bucket === "product-images") {
        await admin.from("ad_campaigns").update({ image_path: null }).eq("image_path", asset.storage_path);
      } else {
        await admin.from("shops").update({ logo_url: null, banner_url: null }).eq("id", asset.shop_id)
          .or(`logo_url.eq.${asset.storage_path},banner_url.eq.${asset.storage_path}`);
      }
      const { error: releaseError } = await user.rpc("storage_release", {
        p_asset: assetId, p_reason: note || "Média refusé par la modération", p_status: "rejected",
      });
      if (releaseError) return json({ error: "quota_release_failed", detail: releaseError.message }, 500);
      return json({ status: "rejected" });
    }
    return json({ error: "invalid_review_status" }, 400);
  }
  return json({ error: "unknown_action" }, 400);
});
