import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "https://valexboutique.store",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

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
      .select("id,bucket,storage_path,kind").eq("id", assetId).maybeSingle();
    if (accessError || !visible) return json({ error: "asset_not_visible" }, 403);
    if (!["media-staging", "product-videos"].includes(visible.bucket)) {
      return json({ error: "unsupported_preview_bucket" }, 409);
    }
    if (visible.bucket === "product-videos" && visible.kind !== "video") {
      return json({ error: "video_asset_required" }, 409);
    }
    const { data, error: signError } = await admin.storage.from(visible.bucket).createSignedUrl(visible.storage_path, 300);
    if (signError || !data?.signedUrl) return json({ error: "preview_unavailable" }, 500);
    return json({ signedUrl: data.signedUrl, expiresIn: 300 });
  }

  if (action === "retire") {
    const assetId = String(body?.assetId || "");
    const reason = String(body?.reason || "Média retiré par le vendeur").slice(0, 300);
    const { data: visible, error: accessError } = await user.from("media_assets")
      .select("id,shop_id,bucket,storage_path,status,product_id,publish_bucket,uploaded_by")
      .eq("id", assetId).maybeSingle();
    if (accessError || !visible) return json({ error: "asset_not_visible" }, 403);
    if (!["media-staging", "product-images", "shop-logos"].includes(visible.bucket)) {
      return json({ error: "unsupported_media_bucket" }, 409);
    }
    if (["owner", "admin", "moderator"].includes(String(role || "")) && aal !== "aal2") {
      return json({ error: "aal2_required" }, 403);
    }

    const adPaths = [visible.storage_path, "product-images/" + visible.storage_path];
    const [productRefs, logoRefs, bannerRefs, profileRefs, adRefs] = await Promise.all([
      admin.from("product_images").select("id").eq("storage_path", visible.storage_path).limit(1),
      admin.from("shops").select("id").eq("logo_url", visible.storage_path).limit(1),
      admin.from("shops").select("id").eq("banner_url", visible.storage_path).limit(1),
      admin.from("profiles").select("id").eq("avatar_url", visible.storage_path).limit(1),
      admin.from("ad_campaigns").select("id").in("image_path", adPaths).limit(1),
    ]);
    const refQueries = [productRefs, logoRefs, bannerRefs, profileRefs, adRefs];
    const refError = refQueries.find((result) => result.error)?.error;
    if (refError) return json({ error: "reference_check_failed", detail: refError.message }, 500);
    if (refQueries.some((result) => (result.data || []).length > 0)) {
      return json({ error: "media_still_referenced" }, 409);
    }

    const { error: deleteError } = await admin.storage.from(visible.bucket).remove([visible.storage_path]);
    if (deleteError) return json({ error: "media_delete_failed", detail: deleteError.message }, 500);
    const { error: releaseError } = await user.rpc("storage_release", {
      p_asset: assetId, p_reason: reason, p_status: "deleted",
    });
    if (releaseError) return json({ error: "quota_release_failed", detail: releaseError.message }, 500);
    return json({ status: "deleted" });
  }

  if (!["owner", "admin", "moderator"].includes(String(role || ""))) return json({ error: "staff_only" }, 403);
  if (aal !== "aal2") return json({ error: "aal2_required" }, 403);

  if (action === "preview_video_post") {
    const postId = String(body?.postId || "");
    const { data: post, error: postError } = await user.from("video_posts")
      .select("id,storage_path,moderation_status").eq("id", postId).maybeSingle();
    if (postError || !post || post.moderation_status !== "pending") return json({ error: "video_post_not_visible" }, 404);
    const { data, error: signError } = await admin.storage.from("product-videos")
      .createSignedUrl(post.storage_path, 300);
    if (signError || !data?.signedUrl) return json({ error: "preview_unavailable" }, 500);
    return json({ signedUrl: data.signedUrl, expiresIn: 300 });
  }

  if (action === "review_video_post") {
    const postId = String(body?.postId || "");
    const approve = body?.approve === true;
    if (typeof body?.approve !== "boolean") return json({ error: "invalid_review_decision" }, 400);
    const reason = String(body?.reason || "").trim().slice(0, 500);
    const { data: post, error: postError } = await admin.from("video_posts")
      .select("id,storage_path,status").eq("id", postId).maybeSingle();
    if (postError || !post) return json({ error: "video_post_not_found" }, 404);
    if (post.status !== "pending") return json({ error: "already_reviewed" }, 409);
    const { data: decision, error: decisionError } = await user.rpc("admin_video_post_decide", {
      p_post_id: postId,
      p_approved: approve,
      p_reason: reason || null,
    });
    if (decisionError) return json({ error: decisionError.message || "video_post_decision_failed" }, 400);
    if (!approve && reason.length < 10) return json({ error: "rejection_reason_too_short" }, 400);
    if (!approve) {
      const { error: deleteError } = await admin.storage.from("product-videos").remove([post.storage_path]);
      if (deleteError) return json({ status: "rejected", cleanup_pending: true });
    }
    return json({ status: approve ? "published" : "rejected", decision });
  }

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

    if (asset.bucket === "product-videos" && asset.kind === "video") {
      if (!asset.product_id || !asset.shop_id) return json({ error: "product_video_claim_incomplete" }, 409);
      if (status === "approved") {
        if (asset.status === "approved") return json({ status: "approved", bucket: "product-videos", idempotent: true });
        const { data: product, error: productReadError } = await admin.from("products")
          .select("id,shop_id").eq("id", asset.product_id).eq("shop_id", asset.shop_id).maybeSingle();
        if (productReadError || !product) return json({ error: "product_not_found_for_video" }, 409);
        const { data: updated, error: updateError } = await admin.from("media_assets").update({
          status: "approved", reviewed_by: userData.user.id,
          reviewed_at: new Date().toISOString(), review_note: note || null,
        }).eq("id", assetId).eq("bucket", "product-videos")
          .in("status", ["pending", "quarantined"]).select("id").maybeSingle();
        if (updateError || !updated) {
          return json({ error: "product_video_approval_failed", detail: updateError?.message || "asset_state_changed" }, 409);
        }
        const { error: productUpdateError } = await admin.from("products")
          .update({ video_path: asset.storage_path }).eq("id", asset.product_id).eq("shop_id", asset.shop_id);
        if (productUpdateError) {
          await admin.from("media_assets").update({
            status: asset.status, reviewed_by: null, reviewed_at: null, review_note: null,
          }).eq("id", assetId).eq("status", "approved");
          return json({ error: "product_video_link_failed", detail: productUpdateError.message }, 500);
        }
        return json({ status: "approved", bucket: "product-videos" });
      }
      if (status === "quarantined") {
        const { error: unlinkError } = await admin.from("products").update({ video_path: null })
          .eq("id", asset.product_id).eq("video_path", asset.storage_path);
        if (unlinkError) return json({ error: "product_video_unlink_failed", detail: unlinkError.message }, 500);
        const { error: updateError } = await admin.from("media_assets").update({
          status: "quarantined", reviewed_by: userData.user.id,
          reviewed_at: new Date().toISOString(), review_note: note || null,
        }).eq("id", assetId);
        if (updateError) return json({ error: "review_update_failed", detail: updateError.message }, 500);
        return json({ status: "quarantined" });
      }
      if (status === "rejected") {
        const { error: unlinkError } = await admin.from("products").update({ video_path: null })
          .eq("id", asset.product_id).eq("video_path", asset.storage_path);
        if (unlinkError) return json({ error: "product_video_unlink_failed", detail: unlinkError.message }, 500);
        const { error: releaseError } = await user.rpc("storage_release", {
          p_asset: assetId, p_reason: note || "Vidéo produit refusée par la modération", p_status: "rejected",
        });
        if (releaseError) return json({ error: "quota_release_failed", detail: releaseError.message }, 500);
        const { error: deleteError } = await admin.storage.from("product-videos").remove([asset.storage_path]);
        if (deleteError) return json({ status: "rejected", cleanup_pending: true });
        return json({ status: "rejected" });
      }
      return json({ error: "invalid_review_status" }, 400);
    }

    if (status === "approved") {
      if (asset.bucket === asset.publish_bucket && asset.status === "approved") {
        return json({ status: "approved", bucket: asset.bucket, idempotent: true });
      }
      if (asset.bucket !== "media-staging") return json({ error: "asset_not_staged" }, 409);
      const destination = asset.publish_bucket || (asset.product_id ? "product-images" : "shop-logos");
      if (!["product-images", "shop-logos"].includes(destination)) {
        return json({ error: "invalid_publish_bucket" }, 409);
      }
      if (asset.kind !== "image") return json({ error: "image_asset_required" }, 409);
      const { error: moveError } = await admin.storage.from("media-staging").move(
        asset.storage_path, asset.storage_path, { destinationBucket: destination },
      );
      if (moveError) return json({ error: "promotion_failed", detail: moveError.message }, 500);
      const { data: updatedAsset, error: updateError } = await admin.from("media_assets").update({
        bucket: destination, status: "approved", reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(), review_note: note || null,
      }).eq("id", assetId).eq("bucket", "media-staging").in("status", ["pending", "quarantined"]).select("id").maybeSingle();
      if (updateError || !updatedAsset) {
        const { error: rollbackError } = await admin.storage.from(destination).move(
          asset.storage_path, asset.storage_path, { destinationBucket: "media-staging" },
        );
        return json({
          error: "metadata_update_failed",
          detail: updateError?.message || "asset_state_changed_before_promotion",
          rollback: rollbackError ? "manual_reconciliation_required" : "restored_to_staging",
        }, 500);
      }
      // Storage path stays stable: product_images / shops keep their existing references.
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
      if (!["media-staging", "product-images", "shop-logos"].includes(asset.bucket)) {
        return json({ error: "unsupported_media_bucket" }, 409);
      }
      const { error: deleteError } = await admin.storage.from(asset.bucket).remove([asset.storage_path]);
      if (deleteError) return json({ error: "media_delete_failed", detail: deleteError.message }, 500);

      // Remove every canonical reference by path, including legacy rows whose
      // media_assets.product_id was never populated during the original upload.
      const { error: productRefError } = await admin.from("product_images")
        .delete().eq("storage_path", asset.storage_path);
      if (productRefError) return json({ error: "product_reference_cleanup_failed", detail: productRefError.message }, 500);

      const publishBucket = asset.publish_bucket || asset.bucket;
      if (publishBucket === "product-images") {
        const { error: adRefError } = await admin.from("ad_campaigns")
          .update({ image_path: null })
          .in("image_path", [asset.storage_path, "product-images/" + asset.storage_path]);
        if (adRefError) return json({ error: "ad_reference_cleanup_failed", detail: adRefError.message }, 500);
      } else if (publishBucket === "shop-logos") {
        const [{ error: logoError }, { error: bannerError }] = await Promise.all([
          admin.from("shops").update({ logo_url: null }).eq("logo_url", asset.storage_path),
          admin.from("shops").update({ banner_url: null }).eq("banner_url", asset.storage_path),
        ]);
        if (logoError || bannerError) return json({ error: "shop_reference_cleanup_failed", detail: logoError?.message || bannerError?.message }, 500);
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
