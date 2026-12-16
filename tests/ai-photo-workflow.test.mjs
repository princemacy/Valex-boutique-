import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("le produit détouré conserve strictement les dimensions source et n'est jamais redimensionné", () => {
  const edge = read("../supabase/functions/valex-ai/index.ts");
  assert.match(edge, /cutout\.width !== source\.width \|\| cutout\.height !== source\.height/);
  assert.match(edge, /Le détourage a changé les dimensions de la photo/);
  assert.match(edge, /background\.composite\(productLayer, \{ x: 0, y: 0 \}\)/);
  assert.match(edge, /new ImageScript\(cutout\.width, cutout\.height\)\.fill\(0xffffffff\)/);
  assert.match(edge, /source\.bitmap = restoreOriginalRgbWithSegmentationAlpha\(source\.bitmap, cutout\.bitmap\)/);
  assert.match(edge, /const cutoutBytes = await callBriaProductCutout/);
  assert.match(edge, /makeProductPreview\(sourceBytes, "remove_background"/);
});

test("les aperçus IA restent privés, temporaires et renouvelables uniquement par le propriétaire", () => {
  const edge = read("../supabase/functions/valex-ai/index.ts");
  const helpers = read("../supabase/functions/valex-ai/core/photo-preview.mjs");
  assert.match(edge, /AI_PRIVATE_MEDIA_BUCKET = "ai-private-media"/);
  assert.match(edge, /photo_preview_refresh/);
  assert.match(edge, /uniqueOwnedAiPreviewPaths\(user\.id, body\.paths\)/);
  assert.match(edge, /createSignedUrl\(path, AI_PREVIEW_TTL_SECONDS\)/);
  assert.match(edge, /AI_PREVIEW_TTL_SECONDS = 3600/);
  assert.match(helpers, /candidate\.startsWith\(owner \+ "\/"\)/);
});

test("une erreur de génération annule les crédits réservés et les sorties partielles privées", () => {
  const billing = read("../supabase/functions/valex-ai/core/ai-billing.mjs");
  const edge = read("../supabase/functions/valex-ai/index.ts");
  assert.match(billing, /catch \(error\) \{\s*await releaseCredits\(admin, holdId, "ai_failed"\)/);
  assert.match(edge, /releasePhotoDailySlot\(\)/);
  assert.match(edge, /admin\.storage\.from\(AI_PRIVATE_MEDIA_BUCKET\)\.remove\(savedPaths\)/);
});

test("la retouche protégée non implémentée est refusée avant toute réservation", () => {
  const edge = read("../supabase/functions/valex-ai/index.ts");
  const guard = edge.indexOf('if (photoAction === "protected_retouch") return J(');
  const billing = edge.indexOf("const billing = billingFor(", guard);
  assert.ok(guard >= 0 && billing > guard);
  assert.match(edge, /code: "photo_action_unavailable"/);
  assert.doesNotMatch(edge, /new Set\(\["light_enhance", "new_scene", "pro_background", "protected_retouch"/);
});

test("aucun résultat IA photo n'est automatiquement publié au catalogue", () => {
  const edge = read("../supabase/functions/valex-ai/index.ts");
  assert.doesNotMatch(edge, /from\("product-images"\)\.upload\(/);
  assert.match(edge, /AI_PRIVATE_MEDIA_BUCKET/);
});
