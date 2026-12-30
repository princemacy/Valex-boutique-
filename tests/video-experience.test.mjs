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
  assert.match(html, /video-experience\.js\?v=20261230-video-tiktok-rail-v2/);
  assert.match(html, /video-experience\.css\?v=20261230-video-tiktok-rail-v2/);
  assert.match(sw, /valex-static-v123/);
  assert.match(sw, /video-experience\.js\?v=20261230-video-tiktok-rail-v2/);
  assert.match(worker, /valex-static-v123/);
  assert.match(worker, /video-experience\.css\?v=20261230-video-tiktok-rail-v2/);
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

test("video social actions open bottom sheets and preserve VAlex follow state", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  const chat = read("site/chat-v2.js");
  assert.match(js, /installVideoSocialSheets\(\)/);
  assert.match(js, /openVideoComments/);
  assert.match(js, /openVideoShareSheet/);
  assert.match(js, /stopImmediatePropagation/);
  assert.match(js, /chat_search_contacts/);
  assert.match(js, /chat_start_direct/);
  assert.match(js, /valex_video_share_draft_v1/);
  assert.match(js, /feed__creator-plus--following/);
  assert.match(css, /vx-video-sheet-overlay/);
  assert.match(css, /data-post-like/);
  assert.match(chat, /valex_video_share_draft_v1/);
  assert.match(chat, /Lien vidéo ajouté/);
});

test("video comment sheet keeps the exact comment total when only the latest 100 are rendered", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /count:\s*"exact",\s*head:\s*true/);
  assert.match(js, /totalComments/);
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


test("la bibliothèque vidéo limite les requêtes à l’onglet actif et résiste aux délais", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /VIDEO_LIBRARY_LOAD_TIMEOUT_MS = 12000/);
  assert.match(js, /activeTab === "published" \|\| activeTab === "waiting"/);
  assert.match(js, /activeTab === "liked"/);
  assert.match(js, /activeTab === "saved"/);
  assert.match(js, /withLibraryDeadline\(getSupabase\(\)\.from\("video_posts"\)/);
  assert.match(js, /V\.feed\(activeTab\)/);
  assert.match(js, /\["pending", "quarantined", "rejected"\]/);
});

test("la reprise vidéo vérifie le stockage privé et réutilise la même publication", () => {
  const html = read("site/index.html");
  const worker = read("site/_worker.js");
  const uploader = read("site/video-upload.js");
  const js = read("site/video-experience.js");
  assert.match(worker, /\/api\/media\/video\/status/);
  assert.match(worker, /r2CheckObjectOwner\(object, row, "post", mediaId\)/);
  assert.match(worker, /MEDIA_BUCKET\.head\(key\)/);
  assert.match(worker, /retryTechnical/);
  assert.match(uploader, /persistPostRecoveryDraft/);
  assert.match(uploader, /serverPostId: String\(id\)/);
  assert.match(uploader, /VAlexVideoUploadStatus/);
  assert.match(uploader, /VAlexVideoDraftStore\.remove\(String\(id\)\)/);
  assert.match(js, /retryVideoPost/);
  assert.match(js, /Choisir le fichier original/);
  assert.match(html, /video-experience\.js\?v=20261230-video-tiktok-rail-v2/);
});

test("les notes de modération sont échappées et la reprise est limitée au contrôle technique", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  assert.match(js, /technicalReview/);
  assert.match(js, /escapeHtml\(note\)/);
  assert.match(js, /data-vl-retry/);
  assert.match(css, /\.video-library__retry/);
  assert.match(css, /\.video-library__note/);
});

test("la modération des publications vérifie R2 avant l’appel à la fonction Supabase", () => {
  const html = read("site/index.html");
  const start = html.indexOf("async function moderateVideoRequestWithRetry(body)");
  const statusCheck = html.indexOf("/api/media/video/status", start);
  const failClosed = html.indexOf("video_upload_not_confirmed", start);
  const invoke = html.indexOf("sb.functions.invoke('valex-auto-moderate'", start);
  assert.ok(start >= 0 && statusCheck > start, "the moderation helper must verify R2");
  assert.ok(failClosed > statusCheck && invoke > failClosed, "the Edge Function must run only after the R2 check");
  assert.match(html, /sessionStorage\.removeItem\("valex_video_recovery_at:"\+postId\)/);
  assert.doesNotMatch(read("site/video-experience.js"), /installVideoModerationStorageGuard/);
});


test("un chargement direct de #/videos/waiting après le routeur remonte la bibliothèque vidéo", () => {
  const js = read("site/video-experience.js");
  assert.match(js, /initialLibraryRoute = location\.hash\.match/);
  assert.match(js, /window\.__VALEX_LAST_ROUTE_HASH__ === location\.hash/);
  assert.match(js, /!SELECT\("#videoLibraryRoot"\)/);
  assert.match(js, /V\.feed\(initialLibraryRoute\[1\]\)/);
});

test("the authenticated For You feed falls back to recent published videos when ranking returns no candidates", () => {
  const html = read("site/index.html");
  const start = html.indexOf("async feed(startId)");
  assert.ok(start >= 0, "video feed method is present");
  const end = html.indexOf("\n  },\n", start);
  const feed = html.slice(start, end > start ? end : undefined);
  assert.match(feed, /let algorithmFeed=viewMode==='pour'&&tab==='pour'/);
  const fallback = feed.indexOf("if(!algorithmRows.length)");
  assert.ok(fallback > 0, "empty personalized feed must trigger fallback");
  const fallbackCode = feed.slice(fallback, fallback + 1800);
  assert.match(fallbackCode, /algorithmFeed=false/);
  assert.match(fallbackCode, /fetchCatalog\(\{limit:24\}\)/);
  assert.match(fallbackCode, /from\('video_posts'\)[\s\S]*?eq\('moderation_status','published'\)/);
  assert.match(fallbackCode, /Array\.isArray\(fallbackPosts\.data\)/);
  assert.match(fallbackCode, /fallbackPosts\.data\?\[fallbackPosts\.data\]:\[\]/);
  assert.match(fallbackCode, /p\.user_id!==S\.user\.id/);
});

test("the video feed uses a TikTok-like right rail with one share action and animated avatar follow", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  assert.match(js, /side\.classList\.add\("feed__tiktok-actions"\)/);
  assert.match(js, /SELECT\("\[data-menu\]", side\)\?\.remove\(\)/);
  assert.match(js, /feed__profile-avatar-wrap/);
  assert.match(js, /profileWrap\.after\(social\)/);
  assert.match(js, /compactFollowButton\(SELECT\("\.feed__follow", item\), profileWrap\)/);
  assert.match(js, /following \? "✓" : "\+"/);
  assert.match(js, /feed__creator-plus--follow-in/);
  assert.match(js, /feed__creator-plus--unfollow-out/);
  assert.doesNotMatch(js, /side\.prepend\(views\)/);
  assert.match(css, /\.feed__side\.feed__tiktok-actions/);
  assert.match(css, /bottom:18px/);
  assert.match(css, /data-post-like\]\.is-on svg[\s\S]*?fill:#ff315b/);
  assert.match(css, /data-post-save\]\.is-on svg[\s\S]*?fill:#ffd21f/);
  assert.match(css, /feedCreatorFollowIn/);
  assert.match(css, /feedCreatorUnfollowOut/);
  assert.match(css, /\.feed__profile-avatar-wrap/);
  assert.match(css, /\.feed__profile-avatar-wrap \.feed__follow\.feed__creator-plus--following[\s\S]*?border-radius:50%/);
  assert.match(css, /\.feed__social-count/);
});

test("the compact social rail keeps its wrapper and survives feed card re-renders", () => {
  const js = read("site/video-experience.js");
  const css = read("site/video-experience.css");
  assert.match(js, /social\.dataset\.vxSocialRail = "1"/);
  assert.match(js, /profileWrap\.after\(social\)/);
  assert.doesNotMatch(js, /social\.remove\(\)/);
  assert.match(js, /videoFeedObserver/);
  assert.match(js, /observeVideoFeedList\(\)/);
  assert.match(js, /button\.querySelector\("\.feed__social-icon"\)/);
  assert.match(js, /count\.classList\.add\("feed__social-count"\)/);
  assert.match(css, /\.feed__side \.feed__social-rail button \.feed__social-icon/);
  assert.match(css, /\.feed__social-count/);
  assert.match(css, /@media\(max-width:380px\)/);
});
