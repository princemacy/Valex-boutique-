import test from "node:test";
import assert from "node:assert/strict";
import { isOwnedAiPreviewPath, uniqueOwnedAiPreviewPaths, restoreOriginalRgbWithSegmentationAlpha } from "../supabase/functions/valex-ai/core/photo-preview.mjs";

const owner = "11111111-2222-4333-8444-555555555555";
const ownPath = owner + "/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.png";

test("un aperçu privé ne peut être signé que pour le dossier exact du propriétaire", () => {
  assert.equal(isOwnedAiPreviewPath(owner, ownPath), true);
  assert.equal(isOwnedAiPreviewPath(owner, "99999999-2222-4333-8444-555555555555/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.png"), false);
  assert.equal(isOwnedAiPreviewPath(owner, owner + "/../other/secret.png"), false);
  assert.equal(isOwnedAiPreviewPath(owner, owner + "/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg"), false);
  assert.equal(isOwnedAiPreviewPath(owner, owner + "/not-a-uuid.png"), false);
});

test("les demandes d'URL signées filtrent, dédupliquent et plafonnent les chemins", () => {
  const paths = [ownPath, ownPath, owner + "/bad.png", ...Array.from({ length: 15 }, (_, i) =>
    owner + "/" + String(i).padStart(8, "0") + "-bbbb-4ccc-8ddd-eeeeeeeeeeee.png"
  )];
  const result = uniqueOwnedAiPreviewPaths(owner, paths);
  assert.equal(result.length, 12);
  assert.equal(new Set(result).size, result.length);
  assert.ok(result.every((path) => isOwnedAiPreviewPath(owner, path)));
});

test("la retouche utilise les pixels RGB originaux et uniquement le canal alpha du détourage", () => {
  const source = new Uint8Array([
    12, 34, 56, 255,
    78, 90, 123, 255,
  ]);
  const matte = new Uint8Array([
    200, 201, 202, 0,
    210, 211, 212, 128,
  ]);
  const restored = restoreOriginalRgbWithSegmentationAlpha(source, matte);
  assert.deepEqual([...restored], [12, 34, 56, 0, 78, 90, 123, 128]);
  assert.throws(() => restoreOriginalRgbWithSegmentationAlpha(source, new Uint8Array([1, 2, 3, 4])), /dimensions différentes/);
});
