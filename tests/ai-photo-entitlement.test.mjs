import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync(new URL("../supabase/functions/valex-ai/index.ts", import.meta.url), "utf8");

test("Luma Pro is server-authorized only for an active Pro seller", () => {
  assert.match(edge, /\["maky","vira","macy","ulyss","photo","photo_pro"\]/);
  assert.match(edge, /assistantPersona === "photo_pro" && !isProSeller/);
  assert.match(edge, /photo_pro_required/);
});

test("the free photo agent cannot invoke Pro-only retouch operations", () => {
  assert.match(edge, /assistantPersona === "photo" && \["pro_background","three_variants"\]\.includes\(photoAction\)/);
  assert.match(edge, /Luma Pro est réservé aux boutiques VAlex Pro/);
  assert.match(edge, /photoAction === "protected_retouch"\) return J\(/);
  assert.match(edge, /photo_action_unavailable/);
});

test("Luma gratuit ne peut pas contourner le contrôle Pro du fond blanc", () => {
  assert.match(edge, /assistantPersona === "photo" && \["pro_background","three_variants"\]\.includes\(photoAction\)/);
  assert.match(edge, /photo_pro_required/);
});
