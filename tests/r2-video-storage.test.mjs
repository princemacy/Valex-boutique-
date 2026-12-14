import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=(path)=>readFileSync(new URL("../"+path,import.meta.url),"utf8");

test("R2 is the binary store for new videos; Supabase keeps ownership and moderation metadata",()=>{
  const wrangler=read("wrangler.toml"),worker=read("site/_worker.js"),site=read("site/index.html");
  assert.match(wrangler,/binding = "MEDIA_BUCKET"/);
  assert.match(wrangler,/bucket_name = "valexboutique"/);
  assert.match(worker,/R2_VIDEO_PATH_RE/);
  assert.match(worker,/videos\\/staging/);
  assert.match(worker,/videos\\/public/);
  assert.match(worker,/visibility: "private"/);
  assert.match(worker,/visibility: "public"/);
  assert.match(worker,/api\\/media\\/video\\/upload/);
  assert.match(worker,/api\\/media\\/video\\/download/);
  assert.match(worker,/api\\/media\\/video\\/publish/);
  assert.match(worker,/api\\/media\\/video\\/preview/);
  assert.match(worker,/api\\/media\\/video\\/delete/);
  assert.match(worker,/accept-ranges/);
  assert.match(site,/uploadR2Video\\(file,'post',postId\\)/);
  assert.match(site,/uploadR2Video\\(file,'asset',assetId\\)/);
  assert.doesNotMatch(site,/storage\\.from\\('product-videos'\\)\\.upload/);
  assert.doesNotMatch(site,/storage\\.from\\('video-staging'\\)\\.upload/);
});

test("automatic moderation downloads private R2 bytes and publishes only approved videos",()=>{
  const edge=read("supabase/functions/valex-auto-moderate/index.ts");
  assert.match(edge,/fetchR2VideoBytes\\("asset", asset\\.id, token\\)/);
  assert.match(edge,/fetchR2VideoBytes\\("post", post\\.id, token\\)/);
  assert.match(edge,/r2VideoAction\\("publish", "asset", asset\\.id, token\\)/);
  assert.match(edge,/r2VideoAction\\("publish", "post", post\\.id, token\\)/);
  assert.match(edge,/storage\\.from\\(bucket\\)\\.download/);
});

test("manual moderation uses authenticated R2 previews and Worker promotion/deletion",()=>{
  const ui=read("site/moderation.js"),edge=read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(ui,/api\\/media\\/video\\/preview/);
  assert.match(ui,/URL\\.createObjectURL/);
  assert.match(edge,/r2VideoAction\\("publish", assetId, token\\)/);
  assert.match(edge,/r2VideoAction\\("delete", assetId, token\\)/);
});

test("public video URLs keep legacy Supabase playback and route R2 objects through the Worker",()=>{
  const urls=read("supabase/functions/valex-public-video-url/index.ts"),site=read("site/index.html");
  assert.match(urls,/ORIGIN\\+"\\/media\\/videos\\//);
  assert.match(urls,/createSignedUrl\\(post\\.storage_path,3600\\)/);
  assert.match(site,/function videoUrl\\(path\\)/);
  assert.match(site,/return imgUrl\\('product-videos-public',path\\)/);
});

test("the feed uses bounded queries and does not eagerly preload every video",()=>{
  const site=read("site/index.html");
  assert.match(site,/fetchCatalog\\(\\{limit:24\\}\\)/);
  assert.match(site,/\\.limit\\(24\\)\\.then\\(r=>\\{if\\(r\\.error\\)throw r\\.error;return r\\.data\\|\\|\\[\\];\\}\\)/);
  assert.match(site,/preload="none"/);
  assert.match(site,/feed__heart-burst/);
});
