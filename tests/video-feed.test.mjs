import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("any authenticated member can publish a free video without a shop or manual product selection", () => {
  const html = read("site/index.html");
  assert.match(html, /async function publishVideo\(\)/);
  assert.match(html, /Aucune boutique n’est nécessaire/);
  assert.match(html, /S\.shop\.status==='approved'/);
  assert.match(html, /shop_id:eligibleShop/);
  assert.match(html, /sb\.from\('video_posts'\)\.insert\(/);
  assert.match(html, /uploadR2Video\(file,'post',postId\)/);
  assert.match(html, /moderateVideoRequestWithRetry\(\{postId\}\)/);
  assert.doesNotMatch(html, /publishProductVideo|vpType|vpP|readVideoDuration/);
});

test("AI resume retries only stale pending posts and technical quarantines", () => {
  const html = read("site/index.html");
  assert.match(html, /moderation_status==='pending'/);
  assert.match(html, /moderation_categories\.includes\('technical_review'\)/);
  assert.match(html, /recoveryCutoff/);
  assert.match(html, /posts=\(posts\|\|\[\]\)\.filter\(p=>p\.moderation_status==='published'\)/);
});

test("AI-selected product videos are surfaced through the existing product video path", () => {
  const edge = read("supabase/functions/valex-auto-moderate/index.ts");
  const migration = read("supabase/migrations/20261215135000_ai_video_auto_product_assignment.sql");
  assert.match(edge, /matched_product_id/);
  assert.match(edge, /product_match_confidence >= 0\.93/);
  assert.match(edge, /video_path: post\.storage_path/);
  assert.match(edge, /product_id: linkedProduct\.id/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS product_id/);
});

test("l’accueil et le fil n’exposent que les vidéos réellement publiées", () => {
  const html = read("site/index.html");
  assert.match(html, /filter\(p=>!!p\.video_path&&!p\.is_demo\)/);
  assert.match(html, /videoPostsResult/);
  assert.match(html, /valex-public-video-url/);
  assert.match(html, /preload="none"/);
});

test("les uploads vidéo respectent les types MIME autorisés par le Worker R2", () => {
  const html = read("site/index.html");
  assert.match(html, /accept="video\/mp4,video\/webm,video\/quicktime"/);
  assert.match(html, /Format vidéo non pris en charge/);
  assert.match(html, /service_state/);
  assert.match(html, /30\*1024\*1024/);
});

test("la base protège les auteurs et les boutiques associées aux publications libres", () => {
  const initial = read("supabase/migrations/20261211172608_create_standalone_video_posts.sql");
  const hardening = read("supabase/migrations/20261211212331_video_posts_author_integrity.sql");
  assert.match(initial, /enable row level security/);
  assert.match(initial, /video_posts_public_read/);
  assert.match(initial, /video_posts_owner_insert/);
  assert.match(hardening, /video_posts_sync_author/);
  assert.match(hardening, /new\.author_name := coalesce/);
  assert.match(hardening, /s\.owner_id = auth.uid\(\)/);
  assert.match(hardening, /video_posts_owner_delete/);
});

test("les publications associées respectent les droits médias des partenaires", () => {
  const delegates = read("supabase/migrations/20261211212712_video_posts_allow_media_delegates.sql");
  assert.ok(delegates.includes("private.influencer_shop_has_permission"));
  assert.ok(delegates.includes("'media.manage'"));
  assert.ok(delegates.includes("s.status = 'approved'"));
});
