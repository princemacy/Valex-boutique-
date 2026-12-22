import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("unpublished product and shop images upload only to the private staging bucket", () => {
  const html = read("../site/index.html");
  assert.match(html, /const targetBucket=staged\?'media-staging':bucket/);
  assert.match(html, /storage\.from\(targetBucket\)\.upload/);
  assert.match(html, /staged&&!claim\.active/);
  assert.match(html, /createSignedUrl\(path,300\)/);
  assert.doesNotMatch(html, /storage\.from\(bucket\)\.upload\(path,blob/);
});

test("public direct uploads are denied for product and shop image buckets", () => {
  const migration = read("../supabase/migrations/20261210131000_block_public_unmoderated_image_uploads.sql");
  assert.match(migration, /drop policy if exists "fichiers: envoi dans son dossier"/);
  assert.match(migration, /bucket_id='product-videos'/);
  assert.doesNotMatch(migration, /bucket_id=any\(array\['shop-logos','product-images'/);
});

test("private staging bucket is not public and has strict image MIME and size limits", () => {
  const migration = read("../supabase/migrations/20261210130000_private_media_staging.sql");
  assert.match(migration, /values \('media-staging', 'media-staging', false, 3145728/);
  assert.match(migration, /array\['image\/jpeg','image\/png','image\/webp'\]/);
  assert.match(migration, /media_staging_owner_insert/);
  assert.match(migration, /media_staging_owner_read/);
});

test("media moderation endpoint requires a user JWT, staff AAL2 for decisions, and signs previews", () => {
  const edge = read("../supabase/functions/valex-media-moderation/index.ts");
  assert.match(edge, /admin\.auth\.getUser\(token\)/);
  assert.match(edge, /aal !== "aal2"/);
  assert.match(edge, /createSignedUrl\(visible\.storage_path, 300\)/);
  assert.match(edge, /destinationBucket: destination/);
  assert.match(edge, /status: "approved"/);
  assert.match(edge, /action === "quarantine_pending"/);
});

test("the owner moderation queue migrates legacy public pending images before showing them", () => {
  const module = read("../site/moderation.js");
  assert.match(module, /quarantinePendingMedia\(\)/);
  assert.match(module, /action: "quarantine_pending"/);
  assert.match(module, /action: "review"/);
  assert.match(module, /action: "preview"/);
});

test("ad campaign uploads are staged and carry an explicit product-images publish target", () => {
  const html = read("../site/index.html");
  const adModeration = read("../site/ad-moderation.js");
  assert.match(html, /publishBucket:'product-images'/);
  assert.match(adModeration, /action: "preview"/);
  assert.match(adModeration, /action: "review"/);
  assert.match(adModeration, /p_campaign: campaignId/);
});

test("legacy pending assets can only be quarantined into the private bucket", () => {
  const migration = read("../supabase/migrations/20261210134000_allow_media_assets_staging_bucket.sql");
  const quarantine = read("../supabase/functions/valex-media-quarantine/index.ts");
  assert.match(migration, /'media-staging'/);
  assert.match(quarantine, /\.eq\("status", "pending"\)/);
  assert.match(quarantine, /destinationBucket: "media-staging"/);
  assert.doesNotMatch(quarantine, /status:\s*"approved"|status:\s*"rejected"|remove\(/);
});

test("unreferenced legacy public objects are identified only when no canonical reference exists", () => {
  const migration = read("../supabase/migrations/20261210140000_track_unreferenced_public_media.sql");
  const quarantine = read("../supabase/functions/valex-media-orphan-quarantine/index.ts");
  for (const table of ["media_assets", "product_images", "shops", "profiles", "ad_campaigns"]) {
    assert.match(migration, new RegExp("public\\." + table));
  }
  assert.match(quarantine, /list_unreferenced_public_media/);
  assert.match(quarantine, /destinationBucket: "media-staging"/);
  assert.match(quarantine, /current_staff_role/);
  assert.match(quarantine, /aal !== "aal2"/);
  assert.doesNotMatch(quarantine, /remove\(/);
});

test("delegated product media managers can set a product-image publish target", () => {
  const migration = read("../supabase/migrations/20261210141000_allow_delegate_publish_target.sql");
  assert.match(migration, /influencer_shop_has_permission/);
  assert.match(migration, /a\.product_id is not null/);
  assert.match(migration, /p_bucket<>'product-images'/);
});

test("media quarantine endpoints require a correctly parsed Bearer token and reject cross-origin browser calls", () => {
  for (const path of [
    "../supabase/functions/valex-media-quarantine/index.ts",
    "../supabase/functions/valex-media-orphan-quarantine/index.ts",
  ]) {
    const edge = read(path);
    assert.match(edge, /const bearer = authHeader\.match/);
    assert.match(edge, /bearer\?\.\[1\]\?\.trim/);
    assert.match(edge, /admin\.auth\.getUser\(token\)/);
    assert.match(edge, /current_staff_role/);
    assert.match(edge, /aal !== "aal2"/);
    assert.match(edge, /origin_not_allowed/);
    assert.match(edge, /https:\/\/valexboutique\.store/);
    assert.doesNotMatch(edge, /Access-Control-Allow-Origin": "\*"/);
    assert.doesNotMatch(edge, /SUPABASE_ANON_KEY"\) \|\| serviceKey/);
  }
});

test("authenticated users cannot overwrite or delete public product and shop images", () => {
  const migration = read("../supabase/migrations/20261210142000_lock_public_image_mutations.sql");
  assert.match(migration, /for update to authenticated[\s\S]*bucket_id='product-videos'/);
  assert.match(migration, /for delete to authenticated[\s\S]*bucket_id='product-videos'/);
  assert.doesNotMatch(migration, /bucket_id=any\(array\['shop-logos','product-images'/);
});

test("scheduled monitor detects public pending media, orphan objects, missing staged files and stale review queues", () => {
  const migration = read("../supabase/migrations/20261210143000_monitor_media_integrity.sql");
  for (const key of [
    "media_pending_public",
    "media_unreferenced_public",
    "media_staged_object_missing",
    "media_untracked_staging_object",
    "media_pending_stale",
  ]) assert.ok(migration.includes(key), "missing monitor check: " + key);
  assert.match(migration, /interval '24 hours'/);
  assert.match(migration, /interval '72 hours'/);
  assert.match(migration, /cron\.schedule|run_monitor/);
  assert.doesNotMatch(migration, /storage\.from|\.remove\(|\.move\(/);
});

test("private staging uploads require a pending quota-backed media_assets claim", () => {
  const migration = read("../supabase/migrations/20261210144000_require_media_asset_before_staging_upload.sql");
  assert.match(migration, /bucket_id='media-staging'/);
  assert.match(migration, /m\.bucket='media-staging'/);
  assert.match(migration, /m\.storage_path=name/);
  assert.match(migration, /m\.uploaded_by=\(select auth\.uid\(\)\)/);
  assert.match(migration, /m\.status='pending'/);
  assert.match(migration, /storage_path_allowed\('media-staging', name\)/);
});

test("signed media preview responses are not cacheable", () => {
  const edge = read("../supabase/functions/valex-media-moderation/index.ts");
  assert.match(edge, /Cache-Control": "no-store"/);
  assert.match(edge, /createSignedUrl\(visible\.storage_path, 300\)/);
});

test("database constraint forbids pending or quarantined product/shop images in public buckets", () => {
  const migration = read("../supabase/migrations/20261210145000_require_private_pending_image_state.sql");
  assert.match(migration, /kind='image'/);
  assert.match(migration, /bucket in \('product-images','shop-logos'\)/);
  assert.match(migration, /status in \('pending','quarantined'\)/);
  assert.match(migration, /media_assets_image_storage_status_consistent/);
  assert.match(migration, /bucket='media-staging' and status='approved'/);
});


test("new product images can be claimed privately before the product row exists, then securely attached", () => {
  const html = read("../site/index.html");
  const migration = read("../supabase/migrations/20261210134158_complete_staged_product_media.sql");
  assert.match(html, /STAGED_MEDIA_ASSETS\.set\(path,claim\.assetId\)/);
  assert.match(html, /storage_attach_product/);
  assert.match(html, /attachStagedProductMedia\(d\.imgs\.map/);
  assert.match(html, /hydrateStagedMediaPreviews\(images\.map/);
  assert.match(html, /hydrateStagedMediaPreviews\(ps\.flatMap/);
  assert.match(migration, /p_product IS NULL AND p_bucket <> 'media-staging'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.storage_attach_product/);
  assert.match(migration, /guard_product_publish_media/);
});

test("a new product is published automatically only after every staged photo passes AI moderation", () => {
  const html = read("../site/index.html");
  const migration = read("../supabase/migrations/20261210134158_complete_staged_product_media.sql");
  assert.match(html, /const keepDraft=status==='published'&&\(!p\|\|p\.status!=='published'\)&&waitingForAi/);
  assert.match(html, /const mediaModeration=await attachStagedProductMedia/);
  assert.match(html, /mediaModeration\.pending===0&&mediaModeration\.rejected===0&&mediaModeration\.approved>0/);
  assert.match(html, /status:'published',published_at:now\(\)/);
  assert.match(html, /functions\.invoke\('valex-auto-moderate',[\s\S]*assetId:asset\.id/);
  assert.doesNotMatch(html, /Les photos attendent la validation de la modération/);
  assert.match(migration, /Photos en attente de moderation/);
});

test("shop onboarding defers logo upload until the shop exists and profile avatars use their own bucket", () => {
  const html = read("../site/index.html");
  assert.match(html, /s\.logoFile=f/);
  assert.match(html, /upload\('shop-logos',d\.shop\.logoFile/);
  assert.match(html, /p_logo_url:null/);
  assert.match(html, /upload\('profile-avatars',file,500/);
});

test("moderation rejection removes private or already-public media and clears all path references", () => {
  const edge = read("../supabase/functions/valex-media-moderation/index.ts");
  assert.match(edge, /admin\.storage\.from\(asset\.bucket\)\.remove\(\[asset\.storage_path\]\)/);
  assert.match(edge, /delete\(\)\.eq\("storage_path", asset\.storage_path\)/);
  assert.match(edge, /update\(\{ image_path: null \}\)/);
  assert.match(edge, /update\(\{ logo_url: null \}\)/);
  assert.match(edge, /update\(\{ banner_url: null \}\)/);
});

test("profile avatars use the dedicated policy-compatible object path while legacy shop-logo avatars remain readable", () => {
  const html = read("../site/index.html");
  assert.match(html, /bucket==='profile-avatars'[\s\S]*avatar-/);
  assert.match(html, /const avatarImg=p=>imgUrl/);
  assert.match(html, /avatarImg\(p\.avatar_url\)/);
});

test("seller retirement deletes only unreferenced media through the authenticated edge function", () => {
  const html = read("../site/index.html");
  const edge = read("../supabase/functions/valex-media-moderation/index.ts");
  const migration = read("../supabase/migrations/20261210134158_complete_staged_product_media.sql");
  assert.match(html, /action:'retire',assetId:a\.id/);
  assert.match(edge, /if \(action === "retire"\)/);
  assert.match(edge, /media_still_referenced/);
  assert.match(edge, /admin\.storage\.from\(visible\.bucket\)\.remove/);
  assert.match(edge, /user\.rpc\("storage_release"/);
  assert.match(migration, /a\.bucket = 'media-staging'/);
  assert.match(migration, /a\.uploaded_by = auth\.uid\(\)/);
});

test("staged upload object names use cryptographically strong UUIDs when supported", () => {
  const html = read("../site/index.html");
  assert.match(html, /window\.crypto&&window\.crypto\.randomUUID/);
  assert.match(html, /randomUUID\(\)\.replace\(\/-\/g,''\)/);
});


test("daily photo quota recovery retires only stale, unlinked legacy images before retrying one upload", () => {
  const html = read("../site/index.html");
  const start = html.indexOf("async function retireUnlinkedLegacyProductImagesForQuota()");
  const end = html.indexOf("function shots()", start);
  assert.ok(start >= 0 && end > start, "legacy cleanup helper must be present beside product photo handling");
  const helper = html.slice(start, end);
  for (const token of [
    ".eq('shop_id',S.shop.id)", ".eq('uploaded_by',S.user.id)",
    ".eq('bucket','product-images')", ".eq('status','approved')",
    ".is('product_id',null)", ".lt('created_at',staleBefore)",
    "activePaths.has(path)", "product-images/'+path",
    "action:'retire'", "result.data.status==='deleted'",
  ]) assert.ok(helper.includes(token), "missing cleanup guard: " + token);
  assert.match(html, /legacyQuotaCleanupTried/);
  assert.ok(html.includes("if(!legacyQuotaCleanupTried&&/quota quotidien d.?images atteint/i.test(rawError))"));
  assert.ok(html.includes("const released=await retireUnlinkedLegacyProductImagesForQuota()"));
  assert.ok(html.includes("if(released>0){"));
  assert.ok(html.includes("path=await upload('product-images',files[i],1100,.78,{productId:p?p.id:null});"));
});
