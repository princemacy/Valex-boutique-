import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("standalone video posts are pending by default and only published rows are public", () => {
  const migration = read("../supabase/migrations/20261212100000_require_video_post_moderation.sql");
  assert.match(migration, /moderation_status text NOT NULL DEFAULT 'pending'/);
  assert.match(migration, /CHECK \(moderation_status IN \('pending','published','rejected','quarantined'\)\)/);
  assert.match(migration, /USING \(moderation_status = 'published'\)/);
  assert.match(migration, /video_posts_owner_read/);
  assert.match(migration, /video_posts_admin_read/);
  assert.match(migration, /video_posts_admin_update/);
  assert.match(migration, /public\.is_admin\(\)/);
});

test("video authors cannot self-publish or alter moderation decisions", () => {
  const migration = read("../supabase/migrations/20261212100000_require_video_post_moderation.sql");
  assert.match(migration, /NEW\.moderation_status := 'pending'/);
  assert.match(migration, /NEW\.moderated_by := NULL/);
  assert.match(migration, /NEW\.moderated_at := NULL/);
  assert.match(migration, /IF NOT public\.is_admin\(\) THEN/);
  assert.match(migration, /ERRCODE = '42501'/);
  assert.match(migration, /NEW\.moderated_by := auth\.uid\(\)/);
  assert.match(migration, /NEW\.moderated_at := now\(\)/);
});


test("les catégories et associations produit sont réservées au moteur IA", () => {
  const migration = read("../supabase/migrations/20261215135000_ai_video_auto_product_assignment.sql");
  assert.match(migration, /NEW\.product_id := NULL/);
  assert.match(migration, /NEW\.category := 'Autre'/);
  assert.match(migration, /video_posts_guard_moderation/);
  assert.match(migration, /video_posts_clear_product_video/);
  assert.match(migration, /NEW\.moderation_status <> 'published'/);
  assert.match(migration, /p\.video_path = NEW\.storage_path/);
});
