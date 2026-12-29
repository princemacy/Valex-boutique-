import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { Image as ImageScript } from "npm:imagescript@4.0.1";

const cors = {
  "Access-Control-Allow-Origin": "https://valexboutique.store",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

const AD_IMAGE_WIDTH = 1200;
const AD_IMAGE_HEIGHT = 675;
const MAX_AD_IMAGE_BYTES = 3 * 1024 * 1024;

/**
 * Detect whether this media asset is attached to a paid campaign and, if so,
 * inspect the stored bytes on the server. Client-supplied dimensions are not
 * authoritative for the 16:9 advertising rule.
 */
async function inspectAdCampaignImage(admin: any, asset: any) {
  const paths = [asset.storage_path, "product-images/" + asset.storage_path];
  const { data: campaign, error: campaignError } = await admin
    .from("ad_campaigns")
    .select("id")
    .in("image_path", paths)
    .limit(1)
    .maybeSingle();

  if (campaignError) throw new Error("ad_campaign_lookup_failed");
  if (!campaign) return { isAd: false };

  const destination = asset.publish_bucket || (asset.product_id ? "product-images" : "shop-logos");
  if (asset.kind !== "image" || destination !== "product-images" ||
      !["media-staging", "product-images"].includes(String(asset.bucket || ""))) {
    return { isAd: true, error: "ad_image_storage_invalid" };
  }

  const { data: file, error: downloadError } = await admin.storage
    .from(asset.bucket)
    .download(asset.storage_path);
  if (downloadError || !file) throw new Error("ad_image_download_failed");

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_AD_IMAGE_BYTES) {
    return { isAd: true, error: "ad_image_size_invalid" };
  }

  let image: any;
  try {
    image = await ImageScript.decode(bytes);
  } catch {
    return { isAd: true, error: "ad_image_decode_failed" };
  }

  const width = Number(image.width);
  const height = Number(image.height);
  if (width !== AD_IMAGE_WIDTH || height !== AD_IMAGE_HEIGHT) {
    return {
      isAd: true,
      error: "ad_image_must_be_1200x675",
      width,
      height,
    };
  }

  return {
    isAd: true,
    width,
    height,
    aspectRatio: width / height,
    orientation: "landscape",
  };
}

function isR2VideoPath(path: string): boolean {
  const parts = String(path || "").split("/");
  return parts.length === 2 && /^r2-[0-9a-f-]{36}\.(?:mp4|webm|mov)$/i.test(parts[1]);
}
async function r2VideoAction(action: "publish" | "delete", assetId: string, token: string): Promise<void> {
  const response = await fetch("https://valexboutique.store/api/media/video/" + action, {
    method: "POST",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ assetId }),
  });
  if (!response.ok) throw new Error("r2_video_" + action + "_failed");
}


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
      .select("id,bucket,storage_path").eq("id", assetId)
      .in("bucket", ["media-staging", "video-staging", "product-images"]).maybeSingle();
    if (accessError || !visible) return json({ error: "asset_not_visible" }, 403);
    if (visible.bucket === "product-images") {
      if (!["owner", "admin", "moderator"].includes(String(role || "")) || aal !== "aal2") {
        return json({ error: "staff_only" }, 403);
      }
      const { data: queuedAd, error: queuedAdError } = await admin.from("ad_campaigns")
        .select("id")
        .in("image_path", [visible.storage_path, "product-images/" + visible.storage_path])
        .eq("status", "queued")
        .eq("moderation_status", "pending")
        .limit(1)
        .maybeSingle();
      if (queuedAdError) return json({ error: "ad_preview_lookup_failed" }, 500);
      if (!queuedAd) return json({ error: "asset_not_in_ad_queue" }, 403);
    }
    const { data, error: signError } = await admin.storage.from(visible.bucket).createSignedUrl(visible.storage_path, 300);
    if (signError || !data?.signedUrl) return json({ error: "preview_unavailable" }, 500);
    return json({ signedUrl: data.signedUrl, expiresIn: 300 });
  }

  if (action === "retire_profile_avatar") {
    const storagePath = String(body?.storagePath || "");
    const userId = userData.user.id;
    const expectedPath = new RegExp("^" + userId + "/avatar-[0-9a-f]{32}\\.jpg$", "i");
    if (!expectedPath.test(storagePath)) return json({ error: "profile_avatar_path_invalid" }, 403);

    const referencePaths = [storagePath, "profile-avatars/" + storagePath];
    const references = await Promise.all([
      admin.from("profiles").select("id").in("avatar_url", referencePaths).limit(1),
      admin.from("video_posts").select("id").in("author_avatar_url", referencePaths).limit(1),
      admin.from("shops").select("id").in("logo_url", referencePaths).limit(1),
      admin.from("shops").select("id").in("banner_url", referencePaths).limit(1),
      admin.from("product_images").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("products").select("id").in("video_path", referencePaths).limit(1),
      admin.from("video_posts").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("order_items").select("id").in("image_path", referencePaths).limit(1),
      admin.from("ad_campaigns").select("id").in("image_path", referencePaths).limit(1),
      admin.from("ad_campaign_media").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("ad_slots").select("slot_no").in("valex_image_path", referencePaths).limit(1),
      admin.from("chat_threads").select("id").in("avatar_path", referencePaths).limit(1),
      admin.from("chat_messages").select("id").in("attachment_path", referencePaths).limit(1),
      admin.from("chat_statuses").select("id").in("media_path", referencePaths).limit(1),
      admin.from("messages").select("id").in("attachment_path", referencePaths).limit(1),
      admin.from("support_messages").select("id").in("attachment_path", referencePaths).limit(1),
      admin.from("media_assets").select("id").in("storage_path", referencePaths).limit(1),
    ]);
    const refError = references.find((result) => result.error)?.error;
    if (refError) return json({ error: "reference_check_failed", detail: refError.message }, 500);
    if (references.some((result) => (result.data || []).length > 0)) {
      return json({ error: "media_still_referenced" }, 409);
    }

    const { error: deleteError } = await admin.storage.from("profile-avatars").remove([storagePath]);
    if (deleteError) return json({ error: "media_delete_failed", detail: deleteError.message }, 500);
    return json({ status: "deleted" });
  }

  if (action === "retire") {
    const assetId = String(body?.assetId || "");
    const reason = String(body?.reason || "Média retiré par le vendeur").slice(0, 300);
    const { data: visible, error: accessError } = await user.from("media_assets")
      .select("id,shop_id,bucket,storage_path,status,kind,product_id,publish_bucket,uploaded_by")
      .eq("id", assetId).maybeSingle();
    if (accessError || !visible) return json({ error: "asset_not_visible" }, 403);
    if (!["media-staging", "video-staging", "product-images", "shop-logos", "product-videos-public"].includes(visible.bucket)) {
      return json({ error: "unsupported_media_bucket" }, 409);
    }
    if (["owner", "admin", "moderator"].includes(String(role || "")) && aal !== "aal2") {
      return json({ error: "aal2_required" }, 403);
    }

    const referencePaths = [...new Set([
      visible.storage_path,
      "product-images/" + visible.storage_path,
      "shop-logos/" + visible.storage_path,
      "product-videos-public/" + visible.storage_path,
      "video-staging/" + visible.storage_path,
      "media-staging/" + visible.storage_path,
      "profile-avatars/" + visible.storage_path,
    ])];
    let productVideoRefsQuery = admin.from("products").select("id").in("video_path", referencePaths);
    if (visible.kind === "video" && visible.product_id) {
      productVideoRefsQuery = productVideoRefsQuery.neq("id", visible.product_id);
    }
    const refQueries = await Promise.all([
      admin.from("product_images").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("shops").select("id").in("logo_url", referencePaths).limit(1),
      admin.from("shops").select("id").in("banner_url", referencePaths).limit(1),
      admin.from("profiles").select("id").in("avatar_url", referencePaths).limit(1),
      admin.from("ad_campaigns").select("id").in("image_path", referencePaths).limit(1),
      admin.from("ad_campaign_media").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("ad_slots").select("slot_no").in("valex_image_path", referencePaths).limit(1),
      productVideoRefsQuery.limit(1),
      admin.from("video_posts").select("id").in("storage_path", referencePaths).limit(1),
      admin.from("video_posts").select("id").in("author_avatar_url", referencePaths).limit(1),
      admin.from("order_items").select("id").in("image_path", referencePaths).limit(1),
      admin.from("chat_threads").select("id").in("avatar_path", referencePaths).limit(1),
      admin.from("chat_messages").select("id").in("attachment_path", referencePaths).limit(1),
      admin.from("chat_statuses").select("id").in("media_path", referencePaths).limit(1),
      admin.from("messages").select("id").in("attachment_path", referencePaths).limit(1),
      admin.from("support_messages").select("id").in("attachment_path", referencePaths).limit(1),
    ]);
    const refError = refQueries.find((result) => result.error)?.error;
    if (refError) return json({ error: "reference_check_failed", detail: refError.message }, 500);
    if (refQueries.some((result) => (result.data || []).length > 0)) {
      return json({ error: "media_still_referenced" }, 409);
    }

    if (visible.kind === "video" && visible.product_id) {
      const { error: clearError } = await admin.from("products").update({ video_path: null })
        .eq("id", visible.product_id).eq("video_path", visible.storage_path);
      if (clearError) return json({ error: "product_video_reference_cleanup_failed", detail: clearError.message }, 500);
    }
    const r2Video = visible.kind === "video" && isR2VideoPath(visible.storage_path);
    if (r2Video) {
      try { await r2VideoAction("delete", assetId, token); }
      catch (_) {
        if (visible.kind === "video" && visible.product_id) {
          await admin.from("products").update({ video_path: visible.storage_path }).eq("id", visible.product_id).is("video_path", null);
        }
        return json({ error: "media_delete_failed", detail: "R2 video deletion failed." }, 500);
      }
    } else {
      const { error: deleteError } = await admin.storage.from(visible.bucket).remove([visible.storage_path]);
      if (deleteError) {
        if (visible.kind === "video" && visible.product_id) {
          await admin.from("products").update({ video_path: visible.storage_path }).eq("id", visible.product_id).is("video_path", null);
        }
        return json({ error: "media_delete_failed", detail: deleteError.message }, 500);
      }
    }
    const { error: releaseError } = await user.rpc("storage_release", {
      p_asset: assetId, p_reason: reason, p_status: "deleted",
    });
    if (releaseError) return json({ error: "quota_release_failed", detail: releaseError.message }, 500);
    return json({ status: "deleted" });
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
      let adImage: any;
      try {
        adImage = await inspectAdCampaignImage(admin, asset);
      } catch (inspectError) {
        return json({ error: String((inspectError as Error).message || "ad_image_inspection_failed") }, 500);
      }
      if (adImage?.error) {
        return json({
          error: adImage.error,
          width: adImage.width ?? null,
          height: adImage.height ?? null,
          required: { width: AD_IMAGE_WIDTH, height: AD_IMAGE_HEIGHT },
        }, 422);
      }
      if (asset.bucket === asset.publish_bucket && asset.status === "approved") {
        if (adImage?.isAd) {
          const { error: dimensionsError } = await admin.from("media_assets").update({
            width: adImage.width,
            height: adImage.height,
            aspect_ratio: adImage.aspectRatio,
            orientation: adImage.orientation,
            moderation_decision: "approved",
          }).eq("id", assetId).eq("bucket", asset.bucket).eq("status", "approved");
          if (dimensionsError) return json({ error: "ad_image_metadata_update_failed" }, 500);
        }
        return json({ status: "approved", bucket: asset.bucket, idempotent: true });
      }
      if (!["media-staging", "video-staging"].includes(asset.bucket)) return json({ error: "asset_not_staged" }, 409);
      const sourceBucket = asset.bucket;
      const destination = asset.publish_bucket || (asset.kind === "video" ? "product-videos-public" : (asset.product_id ? "product-images" : "shop-logos"));
      const validDestination = asset.kind === "video"
        ? destination === "product-videos-public" && sourceBucket === "video-staging" && !!asset.product_id
        : asset.kind === "image" && ["product-images", "shop-logos"].includes(destination) && sourceBucket === "media-staging";
      if (!validDestination) return json({ error: "media_kind_destination_mismatch" }, 409);
      const r2Video = asset.kind === "video" && isR2VideoPath(asset.storage_path);
      if (!r2Video) {
        const { error: moveError } = await admin.storage.from(sourceBucket).move(
          asset.storage_path, asset.storage_path, { destinationBucket: destination },
        );
        if (moveError) return json({ error: "promotion_failed", detail: moveError.message }, 500);
      }
      const approvedAssetPatch: Record<string, unknown> = {
        bucket: destination,
        status: "approved",
        reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(),
        review_note: note || null,
      };
      if (adImage?.isAd) {
        Object.assign(approvedAssetPatch, {
          width: adImage.width,
          height: adImage.height,
          aspect_ratio: adImage.aspectRatio,
          orientation: adImage.orientation,
          moderation_decision: "approved",
        });
      }
      const { data: updatedAsset, error: updateError } = await admin.from("media_assets").update(approvedAssetPatch)
        .eq("id", assetId).eq("bucket", sourceBucket).in("status", ["pending", "quarantined"]).select("id").maybeSingle();
      if (updateError || !updatedAsset) {
        let rollbackError = null;
        if (!r2Video) {
          const rollback = await admin.storage.from(destination).move(
            asset.storage_path, asset.storage_path, { destinationBucket: sourceBucket },
          );
          rollbackError = rollback.error;
        }
        return json({
          error: "metadata_update_failed",
          detail: updateError?.message || "asset_state_changed_before_promotion",
          rollback: rollbackError ? "manual_reconciliation_required" : "restored_to_staging",
        }, 500);
      }
      if (asset.kind === "video" && asset.product_id) {
        const { error: productUpdateError } = await admin.from("products")
          .update({ video_path: asset.storage_path })
          .eq("id", asset.product_id).eq("shop_id", asset.shop_id);
        if (productUpdateError) {
          let rollbackError = null;
          if (!r2Video) {
            const rollback = await admin.storage.from(destination).move(
              asset.storage_path, asset.storage_path, { destinationBucket: sourceBucket },
            );
            rollbackError = rollback.error;
          }
          if (!rollbackError) {
            await admin.from("media_assets").update({ bucket: sourceBucket, status: "pending", reviewed_by: null, reviewed_at: null })
              .eq("id", assetId).eq("bucket", destination);
          }
          return json({ error: "product_link_failed", detail: productUpdateError.message,
            rollback: rollbackError ? "manual_reconciliation_required" : "restored_to_staging" }, 500);
        }
      }
      if (r2Video) {
        try { await r2VideoAction("publish", assetId, token); }
        catch (_) {
          if (asset.kind === "video" && asset.product_id) {
            await admin.from("products").update({ video_path: null }).eq("id", asset.product_id).eq("video_path", asset.storage_path);
          }
          await admin.from("media_assets").update({
            bucket: sourceBucket, status: "quarantined", reviewed_by: null, reviewed_at: null,
            moderation_decision: "retry", review_note: "Publication R2 non confirmée; la vidéo reste privée.",
          }).eq("id", assetId).eq("bucket", destination);
          return json({ error: "r2_publish_failed", rollback: "restored_to_staging" }, 502);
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
      if (!["media-staging", "video-staging", "product-images", "shop-logos", "product-videos-public"].includes(asset.bucket)) {
        return json({ error: "unsupported_media_bucket" }, 409);
      }

      // Detach only the rejected ad. A shared media object must remain intact
      // while another campaign still references it.
      const adPaths = [asset.storage_path, "product-images/" + asset.storage_path];
      const { data: linkedAds, error: linkedAdsError } = await admin.from("ad_campaigns")
        .select("id,status,moderation_status")
        .in("image_path", adPaths);
      if (linkedAdsError) return json({ error: "ad_reference_lookup_failed" }, 500);
      if ((linkedAds || []).length) {
        const campaignId = String(body?.campaignId || "");
        const targetAd = linkedAds.find((campaign: any) => campaign.id === campaignId);
        if (!campaignId || !targetAd ||
            targetAd.status !== "rejected" || targetAd.moderation_status !== "rejected") {
          return json({ error: "ad_rejection_not_committed_or_campaign_mismatch" }, 409);
        }

        const otherAds = linkedAds.filter((campaign: any) => campaign.id !== campaignId);
        const { error: detachError } = await admin.from("ad_campaigns")
          .update({ image_path: null })
          .eq("id", campaignId)
          .in("image_path", adPaths);
        if (detachError) return json({ error: "ad_reference_cleanup_failed", detail: detachError.message }, 500);

        if (otherAds.length) {
          // Do not delete the image or release its media quota while another
          // campaign still relies on the same stored object.
          return json({ status: "rejected", mediaRetainedForOtherCampaigns: true });
        }

        // Campaign media can occasionally be reused by a catalog item. Keep
        // the object and its quota if a product still references this path.
        const { data: productRefs, error: productRefsError } = await admin.from("product_images")
          .select("id").eq("storage_path", asset.storage_path).limit(1);
        if (productRefsError) return json({ error: "product_reference_lookup_failed" }, 500);
        if ((productRefs || []).length) {
          return json({ status: "rejected", mediaRetainedForProduct: true });
        }
      }
      if (asset.kind === "video" && asset.product_id) {
        const { error: productClearError } = await admin.from("products").update({ video_path: null })
          .eq("id", asset.product_id).eq("video_path", asset.storage_path);
        if (productClearError) return json({ error: "product_video_reference_cleanup_failed", detail: productClearError.message }, 500);
      }
      const r2Video = asset.kind === "video" && isR2VideoPath(asset.storage_path);
      if (r2Video) {
        try { await r2VideoAction("delete", assetId, token); }
        catch (_) {
          if (asset.kind === "video" && asset.product_id) {
            await admin.from("products").update({ video_path: asset.storage_path }).eq("id", asset.product_id).is("video_path", null);
          }
          return json({ error: "media_delete_failed", detail: "R2 video deletion failed." }, 500);
        }
      } else {
        const { error: deleteError } = await admin.storage.from(asset.bucket).remove([asset.storage_path]);
        if (deleteError) {
          if (asset.kind === "video" && asset.product_id) {
            await admin.from("products").update({ video_path: asset.storage_path }).eq("id", asset.product_id).is("video_path", null);
          }
          return json({ error: "media_delete_failed", detail: deleteError.message }, 500);
        }
      }

      // Remove every canonical reference by path, including legacy rows whose
      // media_assets.product_id was never populated during the original upload.
      const { error: productRefError } = await admin.from("product_images")
        .delete().eq("storage_path", asset.storage_path);
      if (productRefError) return json({ error: "product_reference_cleanup_failed", detail: productRefError.message }, 500);

      const publishBucket = asset.publish_bucket || asset.bucket;
      if (publishBucket === "shop-logos") {
        const [{ error: logoError }, { error: bannerError }] = await Promise.all([
          admin.from("shops").update({ logo_url: null }).eq("logo_url", asset.storage_path),
          admin.from("shops").update({ banner_url: null }).eq("banner_url", asset.storage_path),
        ]);
        if (logoError || bannerError) return json({ error: "shop_reference_cleanup_failed", detail: logoError?.message || bannerError?.message }, 500);
      }

      if (asset.kind === "video" && asset.product_id) {
        const { error: productClearError } = await admin.from("products").update({ video_path: null })
          .eq("id", asset.product_id).eq("video_path", asset.storage_path);
        if (productClearError) return json({ error: "product_video_reference_cleanup_failed", detail: productClearError.message }, 500);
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
