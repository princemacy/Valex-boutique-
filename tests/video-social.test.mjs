import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("les interactions sociales vidéo utilisent des tables persistantes Supabase", () => {
  const html = read("site/index.html");
  assert.match(html, /from\('video_post_likes'\)/);
  assert.match(html, /from\('video_post_comments'\)/);
  assert.match(html, /from\('video_post_saves'\)/);
  assert.match(html, /data-post-like/);
  assert.match(html, /data-post-comments/);
  assert.match(html, /data-post-save/);
  assert.doesNotMatch(html, /localStorage\.setItem\([^\n]*video_post_(?:likes|comments|saves)/);
});

test("les commentaires sont bornés et affichés comme du texte échappé", () => {
  const html = read("site/index.html");
  assert.match(html, /maxlength="500"/);
  assert.match(html, /esc\(c\.content\)/);
  const sql = read("supabase/migrations/20261213145000_video_feed_social_interactions.sql");
  assert.match(sql, /char_length\\(btrim\\(content\\)\\) between 1 and 500/);
});

test("les actions sociales demandent une session et traitent les erreurs", () => {
  const html = read("site/index.html");
  assert.match(html, /Connectez-vous pour aimer cette vidéo/);
  assert.match(html, /Connectez-vous pour enregistrer cette vidéo/);
  assert.match(html, /fail\(err,'J’aime vidéo'\)/);
  assert.match(html, /fail\(ins\.error,'Commentaire'\)/);
});

test("la migration protège les interactions par RLS et auth.uid()", () => {
  const sql = read("supabase/migrations/20261213145000_video_feed_social_interactions.sql");
  assert.equal((sql.match(/enable row level security/gi) || []).length, 3);
  assert.match(sql, /user_id = \(select auth\.uid\(\)\)/);
  assert.match(sql, /moderation_status = 'published'/);
  assert.match(sql, /parent\.post_id = post_id/);
});
