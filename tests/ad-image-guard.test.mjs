import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("ad cropper outputs a fixed 1200x675 JPEG before the normal staged upload", () => {
  const cropper = read("../site/ux-recovery.js");
  const site = read("../site/index.html");

  assert.match(cropper, /output\.width = 1200/);
  assert.match(cropper, /output\.height = 675/);
  assert.match(cropper, /new File\(\[blob\],[\s\S]*?type: "image\/jpeg"/);
  assert.match(site, /upload\('product-images',file,1400,\.82,\{publishBucket:'product-images'\}\)/);
  assert.match(site, /const targetBucket=staged\?'media-staging':bucket/);
});

test("new paid ad campaigns must reference an owned, quota-backed VAlex image asset", () => {
  const migration = read("../supabase/migrations/20261229073000_ad_campaign_image_guard_16_9.sql");

  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.guard_ad_campaign_image_asset/);
  assert.match(migration, /BEFORE INSERT OR UPDATE OF image_path, shop_id/);
  assert.match(migration, /m\.shop_id = NEW\.shop_id/);
  assert.match(migration, /m\.uploaded_by = v_owner/);
  assert.match(migration, /m\.bucket = 'media-staging'/);
  assert.match(migration, /m\.publish_bucket = 'product-images'/);
  assert.match(migration, /m\.status IN \('pending', 'quarantined'\)/);
  assert.match(migration, /m\.mime = 'image\/jpeg'/);
  assert.doesNotMatch(migration, /https:\/\//);
});

test("media moderation decodes the actual stored ad image and blocks non-1200x675 files", () => {
  const edge = read("../supabase/functions/valex-media-moderation/index.ts");

  assert.match(edge, /import \{ Image as ImageScript \} from "npm:imagescript@4\.0\.1"/);
  assert.match(edge, /admin\.storage[\s\S]*?\.from\(asset\.bucket\)[\s\S]*?\.download\(asset\.storage_path\)/);
  assert.match(edge, /ImageScript\.decode\(bytes\)/);
  assert.match(edge, /width !== AD_IMAGE_WIDTH \|\| height !== AD_IMAGE_HEIGHT/);
  assert.match(edge, /ad_image_must_be_1200x675/);
  assert.match(edge, /aspect_ratio: adImage\.aspectRatio/);
  assert.match(edge, /moderation_decision: "approved"/);
  assert.ok(edge.indexOf("inspectAdCampaignImage(admin, asset)") < edge.indexOf("const { error: moveError } = await admin.storage.from(sourceBucket).move"));
  const moderationUi = read("../site/ad-moderation.js");
  assert.match(moderationUi, /\.in\("bucket", \["media-staging", "product-images"\]\)/);
  assert.match(moderationUi, /\.in\("bucket", \["media-staging", "product-images"\]\)\.in\("storage_path"/);
  assert.match(edge, /\["media-staging", "video-staging", "product-images"\]/);
  assert.match(edge, /asset_not_in_ad_queue/);
  assert.match(moderationUi, /campaignId \? \{ campaignId \}/);
  assert.match(edge, /mediaRetainedForOtherCampaigns/);
  assert.match(edge, /mediaRetainedForProduct/);
  assert.match(edge, /productRefsError/);
  assert.match(edge, /\.in\("storage_path", adPaths\)/);
  assert.match(edge, /targetAd\.status !== "rejected"/);
  assert.match(moderationUi, /mediaReview\?\.mediaRetainedForProduct/);
  const page = read("../site/index.html");
  assert.match(page, /Le visuel est conservé car une autre campagne ou fiche produit l’utilise/);
  const rejection = edge.slice(edge.indexOf('if (status === "rejected")'));
  assert.ok(
    rejection.indexOf("if (otherAds.length)") < rejection.indexOf("const r2Video"),
    "shared ad images are retained before any storage deletion",
  );
});

test("ad rejection commits the wallet refund before irreversible image cleanup", () => {
  const ui = read("../site/ad-moderation.js");
  const moderate = ui.slice(ui.indexOf("export async function moderate"), ui.indexOf("\nexport function errorText"));
  const rejectBranch = moderate.indexOf('if (status === "rejected")');
  const rpc = moderate.indexOf('sb.rpc("ad_moderate"');
  const cleanup = moderate.indexOf("reviewMediaAsset(assetId, status, note, campaignId)", rpc);
  assert.ok(rejectBranch >= 0, "rejection branch exists");
  assert.ok(rpc > rejectBranch, "database rejection/refund runs inside the rejection branch");
  assert.ok(cleanup > rpc, "media cleanup runs only after the database rejection/refund");
  assert.match(moderate, /data !== "rejected"/);
  assert.match(moderate, /select\("image_path,paid_from_wallet"\)/);
  assert.match(moderate, /campaign\?\.paid_from_wallet/);
  assert.match(moderate, /remboursement au portefeuille est confirmé[\s\S]*nettoyage du visuel a toutefois échoué/i);
  assert.match(moderate, /La campagne reste refusée et n'est plus diffusée/);
});

test("database ad approval cannot bypass the server-verified 16:9 media check", () => {
  const migration = read("../supabase/migrations/20261229073000_ad_campaign_image_guard_16_9.sql");

  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.ad_moderate/);
  assert.match(migration, /public\.require_role\(array\['admin', 'owner', 'moderator'\], true\)/);
  assert.match(migration, /m\.bucket = 'product-images'/);
  assert.match(migration, /m\.status = 'approved'/);
  assert.match(migration, /m\.moderation_decision = 'approved'/);
  assert.match(migration, /m\.width = 1200/);
  assert.match(migration, /m\.height = 675/);
  assert.match(migration, /m\.aspect_ratio - \(16::numeric \/ 9::numeric\)/);
  assert.match(migration, /private\.ad_moderate_legacy\(p_campaign, p_status, p_note\)/);
  assert.match(migration, /REVOKE ALL ON FUNCTION private\.ad_moderate_legacy\(uuid, text, text\)[\s\S]*?FROM PUBLIC, anon, authenticated, service_role/);
});

test("ad moderation shows the real server-side crop error instead of a generic failure", () => {
  const ui = read("../site/ad-moderation.js");

  assert.match(ui, /reviewError\.context/);
  assert.match(ui, /response\.clone\(\)\.json\(\)/);
  assert.match(ui, /ad_image_must_be_1200x675/);
  assert.match(ui, /1200 × 675 pixels \(16:9\)/);
});
