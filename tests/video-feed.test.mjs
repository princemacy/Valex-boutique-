import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const moderationMigration = read("supabase/migrations/20261212100000_require_video_post_moderation.sql");
const hardeningMigration = read("supabase/migrations/20261212110000_harden_video_storage_and_moderation.sql");

test("le fil vidéo utilise le statut publié de la modération et les URLs signées", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("moderation_status,created_at"));
  assert.ok(html.includes(".eq('moderation_status','published')"));
  assert.ok(html.includes("p.moderation_status==='pending'"));
  assert.ok(html.includes("await signedVideoUrl(path)"));
});

test("l’accueil ne présente que les publications libres publiées", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("videoPostsResult"));
  assert.ok(html.includes(".from('video_posts').select('id,title,category,created_at').eq('moderation_status','published')"));
});

test("le bucket vidéo est privé et les objets ne sont lisibles qu'avec autorisation", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("createSignedUrl(path,ttl)"));
  assert.ok(hardeningMigration.includes("UPDATE storage.buckets"));
  assert.ok(hardeningMigration.includes("SET public = false"));
  assert.ok(hardeningMigration.includes("can_read_product_video_object"));
  assert.ok(hardeningMigration.includes("product_videos_select_authorized"));
  assert.ok(hardeningMigration.includes("fichiers: lecture publique"));
});

test("une publication libre est créée avant le téléversement et reste en attente", () => {
  const html = read("site/index.html");
  const row = html.indexOf("sb.from('video_posts').insert({");
  const upload = html.indexOf("sb.storage.from('product-videos').upload(path,file", row);
  assert.ok(row > 0 && upload > row, "la ligne de publication doit exister avant l'upload");
  assert.ok(html.includes("duration_seconds:duration"));
  assert.ok(html.includes("mime:file.type"));
  assert.ok(html.includes("Vidéo envoyée à la modération"));
  assert.ok(hardeningMigration.includes("NEW.moderation_status := 'pending'"));
});

test("les vidéos produit utilisent storage_claim et ne peuvent être liées qu'après approbation", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("sb.rpc('storage_claim'"));
  assert.ok(html.includes("p_bucket:'product-videos'"));
  assert.ok(html.includes("p_duration_seconds:duration"));
  assert.ok(!html.includes("sb.from('products').update({video_path:path})"));
  assert.ok(hardeningMigration.includes("ma.status = 'approved'"));
  assert.ok(hardeningMigration.includes("p.video_path = p_path"));
  assert.ok(hardeningMigration.includes("enforce_product_video_moderation"));
  assert.ok(hardeningMigration.includes("BEFORE INSERT OR UPDATE ON public.products"));
});

test("les limites de format, taille et durée sont appliquées côté client et serveur", () => {
  const html = read("site/index.html");
  assert.ok(html.includes('accept="video/mp4,video/webm,video/quicktime"'));
  assert.ok(html.includes("file.size>30*1024*1024"));
  assert.ok(html.includes("duration>300"));
  assert.ok(hardeningMigration.includes("duration_seconds BETWEEN 1 AND 300"));
  assert.ok(hardeningMigration.includes("video/quicktime"));
});

test("la publication libre exige une modération et un MFA administrateur", () => {
  assert.ok(moderationMigration.includes("moderation_status"));
  assert.ok(moderationMigration.includes("moderation_status = 'published'"));
  assert.ok(hardeningMigration.includes("video_posts_owner_insert"));
  assert.ok(hardeningMigration.includes("moderation_status = 'pending'"));
  assert.ok(hardeningMigration.includes("public.require_role(ARRAY['owner','admin','moderator'], true)"));
  assert.ok(hardeningMigration.includes("admin_video_post_decide"));
  assert.ok(hardeningMigration.includes("REVOKE ALL ON FUNCTION public.admin_video_post_decide"));
  assert.ok(hardeningMigration.includes("GRANT EXECUTE ON FUNCTION public.admin_video_post_decide(uuid,boolean,text) TO authenticated"));
});

test("le stockage refuse les objets vidéo sans revendication valide", () => {
  assert.ok(hardeningMigration.includes("product_videos_insert_claimed"));
  assert.ok(hardeningMigration.includes("vp.moderation_status = 'pending'"));
  assert.ok(hardeningMigration.includes("ma.status = 'pending'"));
  assert.ok(hardeningMigration.includes("metadata->>'mimetype'"));
  assert.ok(hardeningMigration.includes("metadata->>'size'"));
  assert.ok(hardeningMigration.includes("public.current_aal() = 'aal2'"));
  assert.ok(hardeningMigration.includes("product_videos_delete_pending_owner"));
});

test("la console de modération charge et traite les publications vidéo libres", () => {
  const module = read("site/moderation.js");
  const core = read("site/moderation-core.mjs");
  const html = read("site/index.html");
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.ok(core.includes('media?.kind === "video"'));
  assert.ok(module.includes("loadVideoQueue"));
  assert.ok(module.includes("previewVideoPost"));
  assert.ok(module.includes("reviewVideoPost"));
  assert.ok(module.includes('.eq("moderation_status", "pending")'));
  assert.ok(html.includes("Publications vidéo libres"));
  assert.ok(html.includes("<video src="));
  assert.ok(edge.includes('action === "preview_video_post"'));
  assert.ok(edge.includes('action === "review_video_post"'));
  assert.ok(edge.includes('post.moderation_status !== "pending"'));
  assert.ok(edge.includes("p_approved: approve"));
});

test("le refus supprime le fichier privé et les décisions passent par le RPC protégé", () => {
  const edge = read("supabase/functions/valex-media-moderation/index.ts");
  assert.ok(edge.includes('user.rpc("admin_video_post_decide"'));
  assert.ok(edge.includes('admin.storage.from("product-videos").remove'));
});

test("les migrations d’intégrité des auteurs et des boutiques restent présentes", () => {
  const initial = read("supabase/migrations/20261211172608_create_standalone_video_posts.sql");
  const author = read("supabase/migrations/20261211212331_video_posts_author_integrity.sql");
  const delegates = read("supabase/migrations/20261211212712_video_posts_allow_media_delegates.sql");
  assert.ok(initial.includes("create table if not exists public.video_posts"));
  assert.ok(author.includes("video_posts_sync_author"));
  assert.ok(author.includes("new.author_name := coalesce"));
  assert.ok(delegates.includes("private.influencer_shop_has_permission"));
  assert.ok(delegates.includes("'media.manage'"));
});

test("la navigation n'appelle pas forEach sur un sélecteur à élément unique", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("Array.from(document.querySelectorAll('#nav a.item')).forEach"));
});
