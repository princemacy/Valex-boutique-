import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");


test("shared TikTok-style profile uses one safe summary RPC and hides private activity from visitors", () => {
  const js = read("site/video-experience.js");
  const migration = read("supabase/migrations/20261227230000_public_profile_summary_rpc.sql");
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
