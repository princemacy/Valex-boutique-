import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("le formulaire de publication vidéo unique reprend le panneau mobile et les deux modes", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("async function publishVideo()"));
  assert.ok(html.includes("Aucune boutique n’est nécessaire"));
  assert.ok(html.includes("va-video-publish"));
  assert.ok(html.includes("va-video-pick-actions"));
  assert.ok(html.indexOf('id="vpCam"') < html.indexOf('id="vpType"'));
  assert.ok(html.indexOf('id="vpGallery"') < html.indexOf('id="vpType"'));
  assert.ok(html.includes('id="vpType"'));
  assert.ok(html.includes('value="product"'));
  assert.ok(html.includes('value="general"'));
  assert.ok(html.includes('id="videoProductSelect"'));
  assert.ok(html.includes("Produit déjà publié"));
  assert.ok(html.includes(".eq('shop_id',eligibleShop)"));
  assert.ok(html.includes(".eq('status','published')"));
  assert.ok(html.includes(".eq('is_demo',false)"));
  assert.ok(html.includes("publication_type:publicationType"));
  assert.ok(html.includes("requested_product_id:selectedProductId"));
  assert.ok(html.includes("publicationType==='product'&&!eligibleShop"));
  assert.ok(html.includes("mimeByExt={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime'}"));
  assert.ok(html.includes("uploadR2Video(file,'post',postId,contentType)"));
  assert.ok(html.includes("moderateVideoRequestWithRetry({postId})"));
  assert.ok(html.includes("Description et hashtags"));
});

test("une vidéo de produit doit être liée au produit exact choisi avant l’envoi", () => {
  const migration = read("supabase/migrations/20261216110100_video_posts_requested_product_selection.sql");
  const leastPrivilege = read("supabase/migrations/20261216111500_video_posts_selected_product_service_role_guard.sql");
  const edge = read("supabase/functions/valex-auto-moderate/index.ts");
  assert.match(migration, /requested_product_id/);
  assert.match(migration, /product_selection_required/);
  assert.match(migration, /private\.influencer_shop_has_permission/);
  assert.match(migration, /Le produit choisi ne peut pas être remplacé/);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
  assert.match(leastPrivilege, /current_setting\('request\.jwt\.claim\.role', true\) = 'service_role'/);
  assert.match(leastPrivilege, /REVOKE ALL ON FUNCTION public\.video_posts_guard_requested_product/);
  assert.doesNotMatch(leastPrivilege, /public\.is_admin/);
  assert.doesNotMatch(leastPrivilege, /SECURITY DEFINER/i);
  assert.match(edge, /post\.requested_product_id/);
  assert.match(edge, /\.eq\("id", requestedProductId\)/);
  assert.match(edge, /matchedProduct\?\.id !== requestedProductId/);
  assert.match(edge, /selected_product_not_confirmed/);
  assert.match(edge, /selected_product_unavailable/);
});

test("les vidéos personnelles en attente sont reprises après rendu sans bloquer le fil", () => {
  const html = read("site/index.html");
  assert.ok(html.includes("const recoveryQuery=S.user"));
  assert.ok(html.includes(".eq('user_id',S.user.id).in('moderation_status',['pending','quarantined'])"));
  assert.ok(html.includes("moderation_status==='pending'"));
  assert.ok(html.includes("moderation_categories.includes('technical_review')"));
  const recoveryStart=html.indexOf("const recoverablePosts");
  const renderAt=html.indexOf("feedL.innerHTML=list.map",recoveryStart);
  assert.ok(recoveryStart>=0&&renderAt>recoveryStart);
  assert.ok(!html.slice(recoveryStart,renderAt).includes("await moderateVideoRequestWithRetry("));
  assert.ok(html.includes("scheduleVideoPostModerationRecovery(recoverablePosts,feedIsCurrent,"));
  assert.ok(html.includes("posts=(posts||[]).filter(p=>p.moderation_status==='published')"));
});

test("AI-selected product videos are surfaced through the existing product video path", () => {
  const edge = read("supabase/functions/valex-auto-moderate/index.ts");
  const migration = read("supabase/migrations/20261215135000_ai_video_auto_product_assignment.sql");
  assert.match(edge, /matched_product_id/);
  assert.ok(edge.includes('post.publication_type === "product"'));
  assert.ok(edge.includes('publicationType === "product" && status === "published"'));
  assert.match(edge, /product_match_confidence >= 0\.93/);
  assert.match(edge, /video_path: post\.storage_path/);
  assert.match(edge, /product_id: linkedProduct\.id/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS product_id/);
  const intentMigration = read("supabase/migrations/20261215173000_video_publication_type.sql");
  assert.ok(intentMigration.includes("add column if not exists publication_type text not null default 'general'"));
  assert.ok(intentMigration.includes("video_posts_guard_publication_type"));
  assert.ok(intentMigration.includes("new.publication_type is distinct from old.publication_type"));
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


test("l’aperçu local et les options de gestion du prototype sont intégrés au vrai parcours vidéo", () => {
  const html = read("site/index.html");
  assert.match(html, /id="videoPreview"/);
  assert.match(html, /URL\.createObjectURL\(file\)/);
  assert.match(html, /URL\.revokeObjectURL\(previewUrl\)/);
  assert.match(html, /data-menu-kind/);
  assert.match(html, /video_post_owner_id:linked\?\.user_id/);
  assert.match(html, /Modifier le titre et la description/);
  assert.match(html, /deleteR2Video\('post',postId\)/);
  assert.match(html, /\.eq\('user_id',S\.user\.id\)\.eq\('moderation_status','published'\)/);
});

test("les options d’une vidéo de produit ouvrent le vrai formulaire du catalogue", () => {
  const html = read("site/index.html");
  assert.match(html, /value="edit-product"/);
  assert.match(html, /go\('#\/produits\/\'\+encodeURIComponent\(p\.id\)\)/);
  assert.match(html, /base_price_cents/);
  assert.match(html, /compare_at_cents/);
  assert.match(html, /const mediaFor=\(\)=>/);
  assert.match(html, /product-videos-public/);
});


test("le fil vidéo impose une limite de chargement et un bouton de reprise", () => {
  const html = read("site/index.html");
  assert.match(html, /const VIDEO_FEED_LOAD_TIMEOUT_MS\s*=\s*12000/);
  assert.match(html, /Chargement bloqué/);
  assert.match(html, /Le fil vidéo n’a pas répondu à temps/);
  assert.match(html, /feedLoadTimedOut/);
});

test("l’ouverture directe d’une vidéo reconnaît les identifiants classés", () => {
  const html = read("site/index.html");
  assert.match(html, /const rankedIds=new Set\(\[\.\.\.rankedVideoIds,\.\.\.rankedProductIds\]\)/);
  assert.match(html, /!rankedIds\.has\(startId\)/);
  assert.doesNotMatch(html, /rankedIds\.includes\(startId\)/);
});

test("un contrôle IA trop long se termine avec un état privé explicite", () => {
  const html = read("site/index.html");
  assert.match(html, /const VIDEO_MODERATION_TIMEOUT_MS=135000/);
  assert.match(html, /moderation_request_timeout/);
  assert.match(html, /Le contrôle automatique prend plus de temps que prévu/);
});
