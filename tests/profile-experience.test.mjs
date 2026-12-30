import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");


test("shared TikTok-style profile uses one safe summary RPC and hides private activity from visitors", () => {
  const js = read("site/video-experience.js");
  const migration = read("supabase/migrations/20261228035436_public_profile_summary_rpc.sql");
  assert.match(js, /const PROFILE_PAGE_SIZE = 20/);
  assert.match(js, /rpc\("profile_summary", \{ p_identifier: identifier \}\)/);
  assert.match(js, /profile-experience__verified/);
  assert.match(js, /data-profile-tab="products"/);
  assert.match(js, /data-profile-tab="videos"/);
  assert.match(js, /data-profile-tab="private"/);
  assert.match(js, /const isOwnProfile = Boolean\(user && String\(user\.id\) === String\(profile\.id\)\)/);
  assert.match(js, /if \(!isOwnProfile \|\| !user\) throw new Error\("Cette liste est privée\."\)/);
  assert.match(js, /video_post_likes/);
  assert.match(js, /video_post_saves/);
  assert.match(js, /data-private-filter="liked"/);
  assert.match(js, /data-private-filter="saved"/);
  assert.match(js, /IntersectionObserver/);
  assert.match(js, /\.range\(start, start \+ PROFILE_PAGE_SIZE - 1\)/);
  assert.match(migration, /SECURITY DEFINER/i);
  assert.match(migration, /SELECT p\.id, p\.username, p\.first_name, p\.last_name, p\.avatar_url, p\.is_verified/i);
  assert.doesNotMatch(migration, /profiles%ROWTYPE|SELECT p\.\*/i);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.profile_summary\(text\) FROM PUBLIC/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.profile_summary\(text\) TO anon, authenticated/i);
  assert.match(migration, /video_creator_follows/);
  assert.match(migration, /video_post_likes/);
  assert.match(migration, /moderation_status = 'published'/);
  const executableSql = migration.replace(/COMMENT ON FUNCTION[\s\S]*/i, "");
  assert.doesNotMatch(executableSql, /\bgeo_lat\b|\bgeo_lng\b|\bphone\b|\bemail\b/i);
});

test("profile products and video grids show only published content and use the approved media resolver", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /from\("products"\)[\s\S]{0,220}\.eq\("status", "published"\)/);
  assert.match(js, /\.eq\("is_demo", false\)/);
  assert.match(js, /product_images\(storage_path,position,is_primary\)/);
  assert.match(js, /from\("video_posts"\)[\s\S]{0,180}\.eq\("moderation_status", "published"\)/);
  assert.match(js, /order\("created_at", \{ ascending: false \}\)/);
  assert.match(js, /functions\.invoke\("valex-public-video-url"/);
  assert.match(js, /profile-video-views/);
  assert.match(js, /chat_start_direct/);
  assert.match(js, /go\("#\/messages\/v2-" \+ threadId\)/);
});

test("public profile summary fixture protects RLS and does not leak location or contact data", () => {
  const fixture = read("scripts/profile-summary-migration-fixture.sql");
  const smoke = read("scripts/profile-summary-migration-smoke.sql");
  assert.match(fixture, /ALTER TABLE public\.profiles ENABLE ROW LEVEL SECURITY/i);
  assert.match(fixture, /ALTER TABLE public\.video_posts ENABLE ROW LEVEL SECURITY/i);
  assert.match(smoke, /geo_lat/);
  assert.match(smoke, /geo_lng/);
  assert.match(smoke, /Blocked profile lookup by UUID/);
  assert.match(smoke, /Anonymous viewer must receive public counters/);
});

test("shop pages show the owner's published videos and keep social actions attached to the person", () => {
  const html = read("site/index.html");
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  const migration = read("supabase/migrations/20261230213000_person_first_social_follows.sql");

  assert.match(html, /data-shop-profile-tab="products"/);
  assert.match(html, /data-shop-profile-tab="videos"/);
  assert.match(html, /id="shopProductsPanel"/);
  assert.match(html, /id="shopVideosPanel"/);
  assert.match(js, /const originalShopPage = V\.shopPage/);
  assert.match(js, /\.eq\("user_id", ownerId\)/);
  assert.match(js, /\.eq\("moderation_status", "published"\)/);
  assert.match(js, /profileVideoCards\(rows\)/);
  assert.match(js, /if \(!hasProducts && grid\.children\.length\) setTab\("videos"\)/);
  assert.match(css, /\.shop-profile-panel\[hidden\]\{display:none!important\}/);

  assert.match(html, /toggleFollow\(shop\.owner_id,e\.currentTarget\)/);
  assert.match(html, /toggleFollow\(s\.owner_id,e\.currentTarget\)/);
  assert.match(html, /video_creator_follows/);
  assert.doesNotMatch(html, /from\(['"]follows['"]\)/);
  assert.doesNotMatch(html, /Un compte boutique ne peut pas suivre/);
  assert.match(js, /profile\.is_following[\s\S]{0,180}video_creator_follows/);
  assert.match(migration, /INSERT INTO public\.video_creator_follows \(follower_id, creator_id\)/);
  assert.match(migration, /SELECT DISTINCT f\.user_id, s\.owner_id/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.followed_profiles\(\)/);
  assert.match(migration, /s\.owner_id AS shop_owner_id/);
  assert.match(migration, /DROP POLICY IF EXISTS follows_insert_buyer_only/);
  assert.doesNotMatch(migration, /CREATE POLICY follows_insert_buyer_only/);
  assert.doesNotMatch(migration, /own_shop WHERE own_shop\.owner_id/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.follower_count/);
  assert.match(migration, /FROM public\.video_creator_follows f\s+WHERE f\.creator_id = v_owner/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.public_profile/);
  assert.match(migration, /'person'::text/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.profile_summary/);
  assert.match(migration, /'profile_type', 'person'/);
  assert.match(migration, /'followers', \(SELECT count\(\*\) FROM public\.video_creator_follows/);
  assert.match(migration, /from public\.video_creator_follows f[\s\S]{0,240}where f\.creator_id = v_seller/i);
  assert.match(migration, /from public\.video_creator_follows fo\s+where fo\.creator_id = v_seller/i);
  assert.doesNotMatch(migration, /from public\.follows f\s+join public\.profiles pr on pr\.id = f\.user_id/);
  assert.doesNotMatch(migration, /from public\.follows fo\s+where fo\.shop_id/);

  assert.match(html, /querySelectorAll\('#shopLevelCard,#shopTrustCard'\)/);
  assert.match(html, /id="shopTrustCard"/);
  assert.match(html, /id="shopLevelCard"/);
});
