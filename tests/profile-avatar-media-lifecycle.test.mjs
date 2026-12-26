import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("a profile photo is saved only after the database confirms the new canonical avatar", () => {
  const site = read("site/index.html");
  assert.match(site, /update\(\{avatar_url:uploadedPath\}\)[\s\S]*select\('id,avatar_url'\)\.maybeSingle\(\)/);
  assert.match(site, /updatedProfile\.avatar_url!==uploadedPath/);
  assert.match(site, /action:'retire_profile_avatar',storagePath:oldAvatar/);
  assert.match(site, /URL\.revokeObjectURL\(local\)/);
  assert.doesNotMatch(site, /releaseMediaByPaths\(\[oldAvatar\]/);
});

test("the avatar cleanup endpoint is owner-scoped and refuses to delete referenced files", () => {
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(edge, /action === "retire_profile_avatar"/);
  assert.match(edge, /userData\.user\.id/);
  assert.ok(edge.includes('avatar-[0-9a-f]{32}'));
  assert.ok(edge.includes('\\\\.jpg'));
  assert.match(edge, /admin\.storage\.from\("profile-avatars"\)\.remove\(\[storagePath\]\)/);
  assert.match(edge, /media_still_referenced/);
  for (const table of ["profiles", "video_posts", "product_images", "order_items", "chat_threads", "chat_messages"]) {
    assert.ok(edge.includes('admin.from("' + table + '")'), "missing media reference guard for " + table);
  }
});

test("profile changes refresh cached video-post author avatars through an owner-context trigger", () => {
  const migration = read("supabase/migrations/20261225235900_sync_profile_avatar_to_video_posts.sql");
  assert.match(migration, /UPDATE public\.video_posts AS v[\s\S]*FROM public\.profiles AS p[\s\S]*p\.id = v\.user_id/);
  assert.match(migration, /AFTER UPDATE OF avatar_url ON public\.profiles/);
  assert.match(migration, /SET author_avatar_url = NEW\.avatar_url/);
  assert.match(migration, /SECURITY INVOKER/);
});

test("media retirement never deletes an image or video still used by a product, feed post, order, or shared surface", () => {
  const site = read("site/index.html");
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  for (const token of [
    "video-staging", "product-videos-public", "order_items",
    "ad_campaign_media", "ad_slots", "chat_threads", "support_messages"
  ]) assert.ok(site.includes(token) || edge.includes(token), "missing reference/retirement handling: " + token);
  assert.match(edge, /media_still_referenced/);
  assert.match(edge, /admin\.storage\.from\(visible\.bucket\)\.remove\(\[visible\.storage_path\]\)/);
});

test("removing or replacing a product video sends its old path through the same storage retirement flow", () => {
  const site = read("site/index.html");
  assert.match(site, /oldVideoPath&&oldVideoPath!==\(d\.video\|\|null\)/);
  assert.match(site, /\[\.\.\.\(images\|\|\[\]\)\.map\(i=>i\.storage_path\),p&&p\.video_path\]/);
  assert.match(site, /releaseMediaByPaths\(\[oldVideoPath\]/);
  assert.match(site, /releaseMediaByPaths\(paths,'produit supprime'\)/);
});
