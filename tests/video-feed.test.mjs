import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("le fil mélange les vraies vidéos produit et les publications libres depuis Supabase", () => {
  const html = read("site/index.html");
  assert.match(html, /sb\.from\('video_posts'\)\.select\(/);
  assert.match(html, /fetchCatalog\(\{limit:24\}\)/);
  assert.match(html, /feed_type:'product'/);
  assert.match(html, /feed_type:'post'/);
  assert.match(html, /sb\.from\('video_posts'\)\.insert\(/);
  assert.match(html, /uploadR2Video\(file,'post',postId\)/);
  assert.match(html, /sb\.functions\.invoke\('valex-public-video-url'/);
  assert.match(html, /\/media\/videos\//);
  assert.match(html, /preload="none"/);
  assert.match(html, /storageClaim\(path,'video-staging',file\.size/);
  assert.match(html, /uploadR2Video\(file,'asset',assetId\)/);
  assert.doesNotMatch(html, /sb\.from\('products'\)\.update\(\{video_path:path\}\)/);
});

test("l’accueil ne présente que les vraies vidéos et inclut les publications libres", () => {
  const html = read("site/index.html");
  assert.match(html, /filter\(p=>!!p\.video_path&&!p\.is_demo\)/);
  assert.match(html, /videoPostsResult/);
  assert.match(html, /Les vidéos publiées apparaîtront ici/);
});

test("les uploads vidéo respectent les types MIME autorisés par le bucket Storage", () => {
  const html = read("site/index.html");
  assert.match(html, /accept="video\/mp4,video\/webm,video\/quicktime"/);
  assert.doesNotMatch(html, /video\/x-m4v/);
  assert.match(html, /Format vidéo non pris en charge/);
  assert.match(html, /service_state/);
});

test("la base protège les auteurs et les boutiques associées aux publications libres", () => {
  const initial = read("supabase/migrations/20261211172608_create_standalone_video_posts.sql");
  const hardening = read("supabase/migrations/20261211212331_video_posts_author_integrity.sql");
  assert.match(initial, /create table if not exists public\.video_posts/);
  assert.match(initial, /enable row level security/);
  assert.match(initial, /video_posts_public_read/);
  assert.match(initial, /video_posts_owner_insert/);
  assert.match(hardening, /video_posts_sync_author/);
  assert.match(hardening, /new\.author_name := coalesce/);
  assert.match(hardening, /s\.owner_id = auth\.uid\(\)/);
  assert.match(hardening, /video_posts_owner_delete/);
});

test("les publications associées respectent aussi les droits médias des partenaires", () => {
  const delegates = read("supabase/migrations/20261211212712_video_posts_allow_media_delegates.sql");
  assert.ok(delegates.includes("private.influencer_shop_has_permission"));
  assert.ok(delegates.includes("'media.manage'"));
  assert.ok(delegates.includes("s.status = 'approved'"));
});
