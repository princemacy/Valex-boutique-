import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("le fil mélange les vidéos produit approuvées et les publications libres autorisées par RLS", () => {
  const html = read("site/index.html");
  assert.match(html, /sb\\.from\\('video_posts'\\)\\.select\\(/);
  assert.match(html, /status,published_at,created_at/);
  assert.match(html, /feed_type:'product'/);
  assert.match(html, /feed_type:'post'/);
  assert.match(html, /p\\.video_url/);
  assert.match(html, /await signedVideoUrl\\(path\\)/);
  assert.match(html, /En attente de validation/);
});

test("l’accueil ne présente que les publications libres approuvées", () => {
  const html = read("site/index.html");
  assert.match(html, /filter\\(p=>!!p\\.video_path&&!p\\.is_demo\\)/);
  assert.match(html, /videoPostsResult/);
  assert.match(html, /from\\('video_posts'\\)\\.select\\('id,title,category,created_at'\\)\\.eq\\('status','approved'\\)/);
});

test("les vidéos publiques utilisent des URLs signées et le bucket n’est jamais traité comme public", () => {
  const html = read("site/index.html");
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(html, /createSignedUrl\\(path,ttl\\)/);
  assert.match(html, /bucket==='product-videos'[\\s\\S]*return null/);
  assert.match(migration, /UPDATE storage\\.buckets[\\s\\S]*SET public = false/);
  assert.match(migration, /can_read_product_video_object/);
  assert.match(migration, /product_videos_select_authorized/);
});

test("une publication libre est créée avant le téléversement afin que le stockage exige une revendication valide", () => {
  const html = read("site/index.html");
  const row = html.indexOf("sb.from('video_posts').insert({");
  const upload = html.indexOf("sb.storage.from('product-videos').upload(path,file", row);
  assert.ok(row > 0 && upload > row, "la ligne pending doit exister avant l'upload");
  assert.match(html, /duration_seconds:duration/);
  assert.match(html, /mime:file.type/);
  assert.match(html, /Vidéo envoyée à la modération/);
});

test("les vidéos produit utilisent storage_claim et ne deviennent visibles qu’après approbation", () => {
  const html = read("site/index.html");
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(html, /sb\\.rpc\\('storage_claim'/);
  assert.match(html, /p_bucket:'product-videos'/);
  assert.match(html, /p_duration_seconds:duration/);
  assert.doesNotMatch(html, /sb\\.from\\('products'\\)\\.update\\(\\{video_path:path\\}\\)/);
  assert.match(migration, /ma\\.status = 'approved'[\\s\\S]*p\\.video_path = p_path/);
  assert.match(migration, /enforce_product_video_moderation/);
  assert.match(migration, /BEFORE INSERT OR UPDATE ON public\\.products/);
  assert.match(migration, /Une vidéo produit doit être approuvée avant publication/);
});

test("les uploads vidéo appliquent les limites de format, taille et durée", () => {
  const html = read("site/index.html");
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(html, /accept="video\\/mp4,video\\/webm,video\\/quicktime"/);
  assert.match(html, /file\\.size>30\\*1024\\*1024/);
  assert.match(html, /duration>300/);
  assert.match(migration, /duration_seconds BETWEEN 1 AND 300/);
  assert.match(migration, /video\\/quicktime/);
});

test("la base garde les publications en attente et interdit leur diffusion publique avant modération", () => {
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'pending'/);
  assert.match(migration, /status = 'approved' AND published_at IS NOT NULL/);
  assert.match(migration, /video_posts_owner_insert[\\s\\S]*status = 'pending'/);
  assert.match(migration, /NEW\\.status := 'pending'/);
  assert.match(migration, /NEW\\.moderated_by := NULL/);
  assert.match(migration, /admin_video_post_decide/);
  assert.match(migration, /require_role\\(ARRAY\\['owner','admin','moderator'\\], true\\)/);
});

test("le stockage refuse les objets vidéo sans revendication et limite la lecture aux propriétaires, au staff MFA ou aux médias approuvés", () => {
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(migration, /product_videos_insert_claimed/);
  assert.match(migration, /vp\\.status = 'pending'/);
  assert.match(migration, /ma\\.status = 'pending'/);
  assert.match(migration, /metadata->>'mimetype'/);
  assert.match(migration, /metadata->>'size'/);
  assert.match(migration, /public\\.current_aal\\(\\) = 'aal2'/);
  assert.match(migration, /product_videos_delete_pending_owner/);
});

test("les médias produit utilisent la file de modération existante et les aperçus vidéo privés", () => {
  const module = read("site/moderation.js");
  const core = read("site/moderation-core.mjs");
  const html = read("site/index.html");
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(core, /media\\.kind === "video"/);
  assert.match(module, /loadVideoQueue/);
  assert.match(module, /previewVideoPost/);
  assert.match(module, /reviewVideoPost/);
  assert.match(html, /Publications vidéo libres/);
  assert.match(html, /<video src=/);
  assert.match(edge, /visible\\.bucket/);
  assert.match(edge, /asset\\.bucket === "product-videos" && asset\\.kind === "video"/);
});

test("la décision sur une publication libre exige un staff MFA et supprime le fichier refusé", () => {
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  const migration = read("supabase/migrations/20261212080000_secure_video_uploads_and_moderation.sql");
  assert.match(edge, /action === "preview_video_post"/);
  assert.match(edge, /action === "review_video_post"/);
  assert.match(edge, /user\\.rpc\\("admin_video_post_decide"/);
  assert.match(edge, /admin\\.storage\\.from\\("product-videos"\\)\\.remove/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\\.admin_video_post_decide/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\\.admin_video_post_decide\\(uuid,boolean,text\\) TO authenticated/);
});

test("les anciennes migrations d’intégrité des auteurs et des boutiques restent présentes", () => {
  const initial = read("supabase/migrations/20261211172608_create_standalone_video_posts.sql");
  const author = read("supabase/migrations/20261211212331_video_posts_author_integrity.sql");
  const delegates = read("supabase/migrations/20261211212712_video_posts_allow_media_delegates.sql");
  assert.match(initial, /create table if not exists public\\.video_posts/);
  assert.match(author, /video_posts_sync_author/);
  assert.match(author, /new\\.author_name := coalesce/);
  assert.match(delegates, /private\\.influencer_shop_has_permission/);
  assert.match(delegates, /'media\\.manage'/);
});
