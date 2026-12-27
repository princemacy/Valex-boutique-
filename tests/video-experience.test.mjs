import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("public video queries filter approved posts before limiting the result set", () => {
  const html = read("site/index.html");
  assert.match(html, /from\('video_posts'\)\.select\([^;]+\.eq\('moderation_status','published'\)\.order\('created_at',\{ascending:false\}\)\.limit\(24\)/);
});

test("video player interactions are not cut off by the old undefined selector", () => {
  const html = read("site/index.html");
  assert.doesNotMatch(html, /\$\$\$\('\.feed__vid'\)/);
  assert.match(html, /\$\$\('\.feed__vid'\)\.forEach/);
  assert.match(html, /data-post-like/);
  assert.match(html, /data-post-comments/);
  assert.match(html, /data-post-save/);
  assert.match(html, /data-creator-follow/);
});

test("the player has pause, double-tap, automatic sound after a gesture, and visible views", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  assert.match(js, /video\.onclick\s*=/);
  assert.match(js, /now - lastTapAt <= 280/);
  assert.match(js, /unlockAudio/);
  assert.match(js, /feed__views-rail/);
  assert.match(css, /feed__heart-burst/);
  assert.doesNotMatch(read("site/index.html"), /class="feed__sound"/);
});

test("the personal library filters by owner before pagination and separates publication states", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  assert.match(js, /\.eq\("user_id", ownerId\)[\s\S]{0,100}\.limit\(100\)/);
  for (const tab of ["Mes vidéos", "En attente", "Aimées", "Enregistrées", "Brouillons"]) {
    assert.ok(js.includes(tab), "Catégorie absente : " + tab);
  }
  assert.match(css, /grid-template-columns:repeat\(3/);
});

test("video drafts are stored locally and remain private to the active account", () => {
  const js = read("site/video-experience.js");
  const html = read("site/index.html");
  assert.match(js, /indexedDB\.open/);
  assert.match(js, /draft\.userId === ownerId/);
  assert.match(html, /Enregistrer comme brouillon sur cet appareil/);
  assert.match(js, /window\.__VALEX_VIDEO_DRAFT_RESTORE__/);
});

test("view batches use the existing Supabase counter through a bounded Elixir service with fallback", () => {
  const js = read("site/video-experience.js");
  const worker = read("site/_worker.js");
  const elixir = read("services/video_engine/lib/valex/video/views.ex");
  const pool = read("services/video_engine/lib/valex/video/task_pool.ex");
  const router = read("services/video_engine/lib/valex/video/router.ex");
  assert.match(js, /\/api\/video\/views\/batch/);
  assert.match(js, /fallbackViewCounts/);
  assert.match(worker, /videoViewsBatch/);
  assert.match(worker, /mediaIdentity\(req\)/);
  assert.match(elixir, /Valex\.Video\.TaskPool\.run/);
  assert.match(pool, /@max_concurrency 8/);
  assert.match(pool, /@max_pending_events 40/);
  assert.match(pool, /Task\.Supervisor\.async_nolink/);
  assert.match(pool, /task_timeout/);
  assert.match(elixir, /count_content_view/);
  assert.match(router, /x-valex-video-secret/);
  assert.match(router, /json_error\(conn, 503, "engine_busy"\)/);
});

test("new video assets are linked and included in the new PWA cache", () => {
  const html = read("site/index.html");
  const sw = read("site/sw.js");
  const worker = read("site/_worker.js");
  assert.match(html, /video-experience\.js\?v=20261227-profile-screen1/);
  assert.match(html, /video-experience\.css\?v=20261227-profile-screen1/);
  assert.match(sw, /valex-static-v114/);
  assert.match(sw, /video-experience\.js\?v=20261227-profile-screen1/);
  assert.match(worker, /valex-static-v114/);
  assert.match(worker, /video-experience\.css\?v=20261227-profile-screen1/);
});

test("the profile entry always opens the published-video tab, while other categories keep their own route", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /href="#\/videos\/published"/);
  assert.match(js, /go\("#\/videos\/" \+ button\.dataset\.vlTab\)/);
  assert.match(js, /"published", "waiting", "liked", "saved", "drafts"/);
});

test("the creator follow badge stays inside the avatar without triggering the profile link", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /event\.preventDefault\(\)/);
  assert.match(js, /event\.stopPropagation\(\)/);
});


test("library tabs have stable shareable routes", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /go\("#\/videos\/" \+ button\.dataset\.vlTab\)/);
  assert.match(js, /href="#\/videos\/published"/);
});


test("the external video experience uses an explicit bridge to the private SPA state", () => {
  const html = read("site/index.html");
  const js = read("site/video-experience.js");
  assert.match(html, /window\.VAlexVideoApp = Object\.freeze/);
  for (const key of ["V", "getState", "getSupabase", "go", "toast", "ask", "publishVideo"]) {
    assert.ok(html.includes(key), "bridge export missing: " + key);
  }
  assert.match(js, /const APP = window\.VAlexVideoApp/);
  assert.match(js, /const getSupabase = \(\) => APP\.getSupabase\(\)/);
  assert.doesNotMatch(js, /\bsb\b/);
  assert.match(js, /getSupabase\(\)\.from\("video_posts"\)/);
});


test("saved video rows are readable only by their owner, never by anonymous visitors", () => {
  const migration = read("supabase/migrations/20261223180947_video_post_saves_private.sql");
  assert.match(migration, /CREATE POLICY video_post_saves_read_self[\s\S]*FOR SELECT[\s\S]*TO authenticated[\s\S]*USING \(user_id = \(SELECT auth\.uid\(\)\)\)/i);
  assert.match(migration, /REVOKE SELECT ON public\.video_post_saves FROM anon/i);
  assert.match(migration, /REVOKE SELECT ON public\.video_post_saves FROM PUBLIC/i);
  assert.doesNotMatch(migration, /TO anon[\s\S]*USING/i);
});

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
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.profile_summary\(text\) FROM PUBLIC/i);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.profile_summary\(text\) TO anon, authenticated/i);
  assert.match(migration, /video_creator_follows/);
  assert.match(migration, /video_post_likes/);
  assert.match(migration, /moderation_status = 'published'/);
  assert.doesNotMatch(migration, /\bgeo_lat\b|\bgeo_lng\b|\bphone\b|\bemail\b/i);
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
