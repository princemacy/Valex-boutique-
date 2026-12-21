import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("R2 is the binary store for new videos; Supabase keeps ownership and moderation metadata",()=>{
  const wrangler=read("wrangler.toml"),worker=read("site/_worker.js"),site=read("site/index.html");
  assert.ok(wrangler.includes('binding = "MEDIA_BUCKET"'));
  assert.ok(wrangler.includes('bucket_name = "valexboutique"'));
  for(const route of ["/api/media/video/upload","/api/media/video/download","/api/media/video/publish","/api/media/video/preview","/api/media/video/delete"]) assert.ok(worker.includes(route));
  assert.ok(worker.includes("R2_VIDEO_PATH_RE"));
  assert.ok(worker.includes('"videos/" + stage + "/"'));
  assert.ok(worker.includes('visibility: "private"'));
  assert.ok(worker.includes('visibility: "public"'));
  assert.ok(worker.includes('"accept-ranges"'));
  assert.ok(site.includes("uploadR2Video(file,'post',postId,contentType)"));
  assert.ok(site.includes("moderateVideoRequestWithRetry({postId})"));
  assert.ok(site.includes("shop_id:eligibleShop"));
  assert.ok(!site.includes("sb.storage.from('product-videos').upload"));
  assert.ok(!site.includes("sb.storage.from('video-staging').upload"));
});

test("automatic moderation downloads private R2 bytes and publishes only approved videos",()=>{
  const edge=read("supabase/functions/valex-auto-moderate/index.ts"),worker=read("site/_worker.js");
  assert.ok(edge.includes('fetchR2VideoBytes("asset", asset.id, token)'));
  assert.ok(edge.includes('fetchR2VideoBytes("post", post.id, token)'));
  assert.ok(edge.includes('r2VideoAction("publish", "asset", asset.id, token)'));
  assert.ok(edge.includes('r2VideoAction("publish", "post", post.id, token)'));
  assert.ok(edge.includes("admin.storage.from(bucket).download(path)"));
  assert.ok(worker.includes('row.moderation_categories.includes("technical_review")'));
  assert.ok(worker.includes('row.moderation_status === "quarantined"'));
});

test("manual moderation uses authenticated R2 previews and Worker promotion/deletion",()=>{
  const ui=read("site/moderation.js"),edge=read("supabase/functions/valex-media-moderation/index.ts");
  assert.ok(ui.includes("/api/media/video/preview"));
  assert.ok(ui.includes("URL.createObjectURL"));
  assert.ok(edge.includes('r2VideoAction("publish", assetId, token)'));
  assert.ok(edge.includes('r2VideoAction("delete", assetId, token)'));
});

test("public video URLs keep legacy Supabase playback and route R2 objects through the Worker",()=>{
  const urls=read("supabase/functions/valex-public-video-url/index.ts"),site=read("site/index.html");
  assert.ok(urls.includes('ORIGIN+"/media/videos/"'));
  assert.ok(urls.includes("createSignedUrl(post.storage_path,3600)"));
  assert.ok(site.includes("function videoUrl(path)"));
  assert.ok(site.includes("return imgUrl('product-videos-public',path)"));
});

test("the feed uses bounded queries and does not eagerly preload every video",()=>{
  const site=read("site/index.html");
  assert.ok(site.includes("fetchCatalog({limit:24})"));
  assert.ok(site.includes(".limit(24).then(r=>{if(r.error)throw r.error;return r.data||[];})"));
  assert.ok(site.includes('preload="none"'));
  assert.ok(site.includes("feed__heart-burst"));
});

test("R2 uploads keep a known stream length (FixedLengthStream) so put() does not fail with HTTP 502",()=>{
  const worker=read("site/_worker.js");
  assert.ok(worker.includes("new FixedLengthStream(size)"));
  assert.ok(!worker.includes("MEDIA_BUCKET.put(key, limitedBody"));
});
