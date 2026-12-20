import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("video-post triggers can use the private media-permission helper without exposing the private schema", () => {
  const migration = read("supabase/migrations/20261220140000_video_posts_trigger_private_schema_access.sql");

  const authorStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.video_posts_sync_author()");
  const productStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.video_posts_guard_requested_product()");
  assert.ok(authorStart >= 0 && productStart > authorStart);

  const authorFunction = migration.slice(authorStart, productStart);
  const productFunction = migration.slice(productStart);

  for (const definition of [authorFunction, productFunction]) {
    assert.match(definition, /SECURITY DEFINER/);
    assert.match(definition, /SET search_path = pg_catalog, public, private, pg_temp/);
    assert.match(definition, /private\.influencer_shop_has_permission\(NEW\.shop_id, 'media\.manage'\)/);
    assert.match(definition, /REVOKE ALL ON FUNCTION/);
    assert.match(definition, /FROM PUBLIC, anon, authenticated/);
  }

  assert.match(authorFunction, /auth\.uid\(\) <> NEW\.user_id/);
  assert.match(authorFunction, /s\.status = 'approved'/);
  assert.match(authorFunction, /s\.is_active = TRUE/);
  assert.match(authorFunction, /s\.is_demo = FALSE/);
  assert.match(productFunction, /NEW\.publication_type = 'product'/);
  assert.match(productFunction, /NEW\.requested_product_id IS NULL/);
  assert.match(productFunction, /p\.status = 'published'/);
  assert.match(productFunction, /Le produit choisi ne peut pas être remplacé après l’envoi/);
  assert.doesNotMatch(migration, /GRANT\s+USAGE\s+ON\s+SCHEMA\s+private/i);
});

test("video publication continues to separate general posts from exact-product posts", () => {
  const site = read("site/index.html");
  assert.match(site, /value="general"/);
  assert.match(site, /value="product"/);
  assert.match(site, /publication_type:publicationType/);
  assert.match(site, /requested_product_id:selectedProductId/);
  assert.match(site, /uploadR2Video\(file,'post',postId,contentType\)/);
  assert.match(site, /moderateVideoRequestWithRetry\(\{postId\}\)/);
});


test("For You video feed uses the staged database ranking algorithm and records watch and engagement signals", () => {
  const site = read("site/index.html");
  assert.match(site, /const algorithmFeed=viewMode==='pour'&&tab==='pour'/);
  assert.match(site, /sb\\.rpc\\('feed_get'/);
  assert.match(site, /p_types:\\['video'\\]/);
  assert.match(site, /sb\\.rpc\\('feed_record'/);
  assert.match(site, /feed_algorithm:true/);
  assert.match(site, /data-feed-algo=/);
  assert.match(site, /watch_ms:/);
  assert.match(site, /duration_ms:/);
  assert.match(site, /final:!!final/);
  assert.match(site, /recordFeedSignal\\(b\\.closest\\('.feed__item'\\),\\{liked:true\\}\\)/);
  assert.match(site, /recordFeedSignal\\(b\\.closest\\('.feed__item'\\),\\{saved:true\\}\\)/);
  assert.match(site, /recordFeedSignal\\(b\\.closest\\('.feed__item'\\),\\{commented:true\\}\\)/);
  assert.match(site, /recordFeedSignal\\(card,\\{shared:true\\}\\)/);
});
