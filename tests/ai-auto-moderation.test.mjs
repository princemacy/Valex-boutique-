import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL(path,import.meta.url),"utf8");

test("AI media moderation publishes only high-confidence compliant staged assets",()=>{
 const edge=read("../supabase/functions/valex-auto-moderate/index.ts");
 assert.match(edge,/admin\.auth\.getUser\(token\)/);
 assert.match(edge,/asset\.uploaded_by !== authData\.user\.id/);
 assert.match(edge,/shopOwner\?\.owner_id !== authData\.user\.id/);
 assert.match(edge,/responseMimeType: "application\/json"/);
 assert.match(edge,/decision\.confidence >= 0\.86/);
 assert.match(edge,/decision\.confidence >= 0\.92/);
 assert.match(edge,/destinationBucket: destination/);
 assert.match(edge,/status: "quarantined"/);
 assert.match(edge,/video_posts/);
 assert.match(edge,/moderation_categories/);
 assert.match(edge,/orientation/);
 assert.match(edge,/matched_product_id/);
 assert.ok(edge.includes('post.publication_type === "product"'));
 assert.ok(edge.includes('publicationType === "product" && status === "published"'));
 assert.match(edge,/product_match_confidence >= 0\.93/);
 assert.match(edge,/VIDEO_CATEGORIES/);
});

test("AI decisions do not require a human reviewer and only service role can change video moderation",()=>{
 const migration=read("../supabase/migrations/20261212150000_ai_auto_moderation_and_media_orientation.sql");
 assert.match(migration,/current_setting\('request\.jwt\.claim\.role', true\) = 'service_role'/);
 assert.match(migration,/IF NOT v_service_role AND NOT COALESCE\(public\.is_admin\(\), false\) THEN/);
 assert.match(migration,/media_assets_bucket_check/);
 assert.match(migration,/'video-staging','product-videos-public'/);
 assert.match(migration,/media_assets_publish_bucket_check/);
 assert.match(migration,/product-videos-public/);
 assert.match(migration,/moderation_provider/);
 assert.match(migration,/moderation_confidence/);
 assert.match(migration,/orientation/);
 assert.match(migration,/moderated_by := NULL/);
});

test("video posts are automatically checked after upload without human approval copy",()=>{
 const site=read("../site/index.html");
 assert.match(site,/async function moderateVideoRequestWithRetry\(body\)[\s\S]*sb\.functions\.invoke\('valex-auto-moderate',\{body\}\)/);
 assert.match(site,/moderateVideoRequestWithRetry\(\{postId\}\)/);
 assert.match(site,/assetId:asset\.id/);
 assert.match(site,/moderatePendingShopMedia\(S\.shop\.id\)/);
 assert.match(site,/\.limit\(10\)/);
 assert.match(site,/technical_review/);
 assert.doesNotMatch(site,/visible uniquement après validation humaine/);
});

test("R2 video posts remain pending until R2 is prepared, then publish in SQL",()=>{
 const edge=read("../supabase/functions/valex-auto-moderate/index.ts");
 assert.match(edge,/moderation_status: prepareR2Publication \? "pending" : status/);
 const prepare=edge.indexOf('await r2VideoAction("publish", "post", post.id, token);');
 const publish=edge.indexOf('.update({ moderation_status: "published" })',prepare);
 assert.ok(prepare>=0&&publish>prepare);
 assert.match(edge,/post_publish_state_failed/);
 assert.match(edge,/r2_publish_failed/);
});
