import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync(new URL("../supabase/functions/valex-ai/index.ts", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261210112135_private_ai_media_previews.sql", import.meta.url), "utf8");

test("AI-generated image previews use a private, image-only bucket", () => {
  assert.match(migration, /'ai-private-media'[\s\S]*?false[\s\S]*?5242880[\s\S]*?ARRAY\['image\/png'\]/);
  assert.match(edge, /AI_PRIVATE_MEDIA_BUCKET = "ai-private-media"/);
  assert.match(edge, /bucket\.upload\(path, normalized, \{ contentType: "image\/png", upsert: false \}\)/);
  assert.match(edge, /bucket\.createSignedUrl\(path, AI_PREVIEW_TTL_SECONDS\)/);
  assert.match(edge, /AI_PREVIEW_TTL_SECONDS = 3600/);
  assert.match(edge, /readImageResponseLimited\(response/);
  assert.match(edge, /assertSafePngDimensions\(bytes\)/);
  assert.match(edge, /width \* height > 40000000/);
});

test("AI drafts are not written to the public product-images bucket", () => {
  assert.doesNotMatch(edge, /from\("product-images"\)\.upload\(path, bytes/);
  assert.doesNotMatch(edge, /from\("product-images"\)\.getPublicUrl\(path\)/);
  assert.match(edge, /cutout_bucket: AI_PRIVATE_MEDIA_BUCKET/);
  assert.match(edge, /bucket: AI_PRIVATE_MEDIA_BUCKET/);
});

test("private previews fail closed if storage or signing fails", () => {
  assert.match(edge, /if \(saved\.error\) throw new AIUnavailableError/);
  assert.match(edge, /if \(signed\.error \|\| !signed\.data\?\.signedUrl\)/);
  assert.match(edge, /await bucket\.remove\(\[path\]\)/);
  assert.match(edge, /if \(total > maxBytes\)/);
  assert.match(edge, /Le résultat image dépasse la limite autorisée/);
});
