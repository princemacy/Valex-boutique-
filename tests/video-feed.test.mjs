import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const moderationMigration = read("supabase/migrations/20261212100000_require_video_post_moderation.sql");
const hardeningMigration = read("supabase/migrations/20261212110000_harden_video_storage_and_moderation.sql");

test("le fil vidéo utilise le statut publié de la modération et les URLs signées", () => {
  const html = read("site/index.html");
  assert.match(html, /moderation_status,created_at/);
  assert.match(html, /eq\\('moderation_status','published'\\)/);
  assert.match(html, /p\\.moderation_status==='pending'/);
  assert.match(html, /await signedVideoUrl\\(path\\)/);
});

test("l’accueil ne présente que les publications libres publiées", () => {
  const html = read("site/index.html");
  assert.match(html, /videoPostsResult/);
  assert.match(html, /from\\('video_posts'\\)\\.select\\('id,title,category,created_at'\\)\\.eq\\('moderation_status','published'\\)/);
});

test("le bucket vidéo est privé et les objets ne sont lisibles qu'avec autorisation", () => {
  const html = read("site/index.html");
  assert.match(html, /createSignedUrl\\(path,ttl\\)/);
  assert.match(hardeningMigration, /UPDATE storage\\.buckets[\\s\\S]*SET public = false/);
  assert.match(hardeningMigration, /can_read_product_video_object/);
  assert.match(hardeningMigration, /product_videos_select_authorized/);
  assert.match(hardeningMigration, /fichiers: lecture publique/);
});

test("une publication libre est créée avant le téléversement et reste en attente", () => {
  const html = read("site/index.html");
  const row = html.indexOf("sb.from('video_posts').insert({");
  const upload = html.indexOf("sb.storage.from('product-videos').upload(path,file", row);
  assert.ok(row > 0 && upload > row, "la ligne de publication doit exister avant l'upload");
  assert.match(html, /duration_seconds:duration/);
  assert.match(html, /mime:file.type/);
  assert.match(html, /Vidéo envoyée à la modération/);
  assert.match(hardeningMigration, /NEW\\.moderation_status := 'pending'/);
});

test("les vidéos produit utilisent storage_claim et ne peuvent être liées qu'après approbation", () => {
  const html = read("site/index.html");
  assert.match(html, /sb\\.rpc\\('storage_claim'/);
  assert.match(html, /p_bucket:'product-videos'/);
  assert.match(html, /p_duration_seconds:duration/);
  assert.doesNotMatch(html, /sb\\.from\\('products'\\)\\.update\\(\\{video_path:path\\}\\)/);
  assert.match(hardeningMigration, /ma\\.status = 'approved'[\\s\\S]*p\\.video_path = p_path/);
  assert.match(hardeningMigration, /enforce_product_video_moderation/);
  assert.match(hardeningMigration, /BEFORE INSERT OR UPDATE ON public\\.products/);
});

test("les limites de format, taille et durée sont appliquées côté client et serveur", () => {
  const html = read("site/index.html");
  assert.match(html, /accept="video\\/mp4,video\\/webm,video\\/quicktime"/);
  assert.match(html, /file\\.size>30\\*1024\\*1024/);
  assert.match(html, /duration>300/);
  assert.match(hardeningMigration, /duration_seconds BETWEEN 1 AND 300/);
  assert.match(hardeningMigration, /video\\/quicktime/);
});

test("la publication libre exige une modération et un MFA administrateur", () => {
  assert.match(moderationMigration, /moderation_status/);
  assert.match(moderationMigration, /moderation_status = 'published'/);
  assert.match(hardeningMigration, /video_posts_owner_insert[\\s\\S]*moderation_status = 'pending'/);
  assert.match(hardeningMigration, /public\\.require_role\\(ARRAY\\['owner','admin','moderator'\\], true\\)/);
  assert.match(hardeningMigration, /admin_video_post_decide/);
  assert.match(hardeningMigration, /REVOKE ALL ON FUNCTION public\\.admin_video_post_decide/);
  assert.match(hardeningMigration, /GRANT EXECUTE ON FUNCTION public\\.admin_video_post_decide\\(uuid,boolean,text\\) TO authenticated/);
});

test("le stockage refuse les objets vidéo sans revendication valide", () => {
  assert.match(hardeningMigration, /product_videos_insert_claimed/);
  assert.match(hardeningMigration, /vp\\.moderation_status = 'pending'/);
  assert.match(hardeningMigration, /ma\\.status = 'pending'/);
  assert.match(hardeningMigration, /metadata->>'mimetype'/);
  assert.match(hardeningMigration, /metadata->>'size'/);
  assert.match(hardeningMigration, /public\\.current_aal\\(\\) = 'aal2'/);
  assert.match(hardeningMigration, /product_videos_delete_pending_owner/);
});

test("la console de modération charge et traite les publications vidéo libres", () => {
  const module = read("site/moderation.js");
  const core = read("site/moderation-core.mjs");
  const html = read("site/index.html");
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(core, /media\\?\\.kind === "video"/);
  assert.match(module, /loadVideoQueue/);
  assert.match(module, /previewVideoPost/);
  assert.match(module, /reviewVideoPost/);
  assert.match(module, /eq\\("moderation_status", "pending"\\)/);
  assert.match(html, /Publications vidéo libres/);
  assert.match(html, /<video src=/);
  assert.match(edge, /action === "preview_video_post"/);
  assert.match(edge, /action === "review_video_post"/);
  assert.match(edge, /post\\.moderation_status !== "pending"/);
  assert.match(edge, /p_approved: approve/);
});

test("le refus supprime le fichier privé et les décisions passent par le RPC protégé", () => {
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(edge, /user\\.rpc\\("admin_video_post_decide"/);
  assert.match(edge, /admin\\.storage\\.from\\("product-videos"\\)\\.remove/);
});

test("les migrations d’intégrité des auteurs et des boutiques restent présentes", () => {
  const initial = read("supabase/migrations/20261211172608_create_standalone_video_posts.sql");
  const author = read("supabase/migrations/20261211212331_video_posts_author_integrity.sql");
  const delegates = read("supabase/migrations/20261211212712_video_posts_allow_media_delegates.sql");
  assert.match(initial, /create table if not exists public\\.video_posts/);
  assert.match(author, /video_posts_sync_author/);
  assert.match(author, /new\\.author_name := coalesce/);
  assert.match(delegates, /private\\.influencer_shop_has_permission/);
  assert.match(delegates, /'media\\.manage'/);
});

test("la navigation n'appelle pas forEach sur un sélecteur à élément unique", () => {
  const html = read("site/index.html");
  assert.match(html, /Array\\.from\\(document\\.querySelectorAll\\('#nav a\\.item'\\)\\)\\.forEach/);
});
