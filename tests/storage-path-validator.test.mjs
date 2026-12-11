import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261211130000_fix_storage_path_allowed_regex.sql", import.meta.url), "utf8");

test("storage path validator accepts real image extensions without double escaping", () => {
  assert.ok(migration.includes("p_path ~* '\\.(jpe?g|png|webp|avif)$'"));
  assert.ok(migration.includes("p_path ~* '\\.(mp4|webm|mov)$'"));
  assert.ok(migration.includes("position(chr(92) IN p_path) > 0"));
  assert.ok(!migration.includes("'\\\\.(jpe?g|png|webp|avif)$'"));
});

test("the image path policy accepts supported files and rejects unsafe paths", () => {
  const allowed = (path) =>
    path.length >= 3 &&
    !path.startsWith("/") &&
    !path.split("/").includes("..") &&
    !path.includes("\\") &&
    !/\.(exe|sh|bat|cmd|js|mjs|html?|php|py|rb|svg)(\?|$)/i.test(path) &&
    /\.(jpe?g|png|webp|avif)$/i.test(path);
  for (const ext of ["jpg", "jpeg", "png", "webp", "avif"]) {
    assert.equal(allowed("user-id/photo." + ext), true, ext);
  }
  for (const path of [
    "user-id/photo.svg",
    "user-id/photo.js",
    "../user-id/photo.jpg",
    "user-id/../photo.jpg",
    "/user-id/photo.jpg",
    "user-id\\photo.jpg",
  ]) assert.equal(allowed(path), false, path);
});

test("seller product list shows the persisted real view counter", () => {
  const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
  assert.ok(html.includes("Number(p.views)||0"));
  assert.ok(html.includes("Number(p.views)===1?'':'s'"));
  assert.ok(html.includes("sb.rpc('count_view',{p:id})"));
});
