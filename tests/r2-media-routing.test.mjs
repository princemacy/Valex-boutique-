import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("the existing R2 bucket is the private binary store for all newly uploaded user media", () => {
  const wrangler = read("wrangler.toml");
  const worker = read("site/_worker.js");
  assert.match(wrangler, /binding = "MEDIA_BUCKET"/);
  assert.match(wrangler, /bucket_name = "valexboutique"/);
  for (const route of [
    "/api/media/image/upload", "/api/media/image/preview", "/api/media/image/publish",
    "/api/media/avatar/upload", "/api/media/video/upload", "/api/media/chat/upload",
    "/api/media/status/upload", "/api/media/legacy-chat/upload", "/api/media/support/upload",
  ]) assert.ok(worker.includes(route), "missing R2 route " + route);
  assert.match(worker, /r2ImageKey\("staging", path\)/);
  assert.match(worker, /r2ImageKey\("public", path\)/);
  assert.match(worker, /visibility: "private"/);
  assert.match(worker, /visibility: "public"/);
  assert.match(worker, /scope:\\s*"profile-avatar"/);
  assert.match(worker, /scope:\\s*"chat-attachment"/);
  assert.match(worker, /scope:\\s*"chat-status"/);
  assert.match(worker, /scope:\\s*"support-image"/);
  assert.match(worker, /r2ServeObject\(request, object/);
});

test("private product images require a valid media claim and publish only after approval", () => {
  const worker = read("site/_worker.js");
  const ui = read("site/index.html");
  const ai = read("supabase/functions/valex-auto-moderate/index.ts");
  const manual = read("supabase/functions/valex-media-moderation/index.ts");
  assert.match(worker, /r2LoadImageRecord\(identity, assetId\)/);
  assert.match(worker, /row\.uploaded_by !== identity\.user\.id/);
  assert.match(worker, /row\.status !== "pending"/);
  assert.match(ai, /fetchR2ImageBytes\(asset\.id, token\)/);
  assert.match(ai, /r2ImageAction\("publish", asset\.id, token\)/);
  assert.match(manual, /r2ImageAction\("publish", assetId, token\)/);
  assert.match(ui, /fetch\('\/api\/media\/image\/upload'/);
  assert.match(ui, /fetch\('\/api\/media\/avatar\/upload'/);
});

test("chat photos, videos, voice notes and statuses use private R2 reads with membership checks", () => {
  const worker = read("site/_worker.js");
  const chat = read("site/chat-v2.js");
  assert.match(worker, /chat_can_send/);
  assert.match(worker, /r2Select\(identity,"chat_messages"/);
  assert.match(worker, /r2Select\(identity,"chat_statuses"/);
  assert.match(worker, /attachment_bucket:"eq\.r2"/);
  assert.match(chat, /fetch\("\/api\/media\/chat\/upload"/);
  assert.match(chat, /attachment_bucket: useR2 \? "r2" : CHAT_BUCKET/);
  assert.match(chat, /\/api\/media\/status\/upload/);
  assert.match(chat, /\/api\/media\/status\/file/);
});

test("legacy conversation photos and voice notes use R2 while old files remain readable", () => {
  const worker = read("site/_worker.js");
  const html = read("site/index.html");
  assert.match(worker, /\/api\/media\/legacy-chat\/upload/);
  assert.match(worker, /r2Select\(identity,"messages"/);
  assert.match(html, /\/api\/media\/legacy-chat\/upload/);
  assert.match(html, /\/api\/media\/legacy-chat\/file/);
  assert.match(html, /createSignedUrl\(m\.attachment_path,86400\)/);
});

test("support ticket images use private R2 reads while documents retain Supabase Storage", () => {
  const worker = read("site/_worker.js");
  const support = read("site/support.js");
  assert.match(worker, /r2Select\(identity,"support_tickets"/);
  assert.match(worker, /r2Select\(identity,"support_messages"/);
  assert.match(support, /\/api\/media\/support\/upload/);
  assert.match(support, /\/api\/media\/support\/file/);
  assert.match(support, /storage\.from\(ATTACHMENT_BUCKET\)/);
});

test("the offline cache includes only public R2 image paths and excludes private media APIs", () => {
  const sw = read("site/sw.js");
  assert.ok(sw.includes("R2_PUBLIC_IMAGE_PATH"));
  assert.ok(sw.includes("images"));
  assert.ok(sw.includes("avatars"));
  assert.ok(sw.includes('!request.headers.has("authorization")'));
  assert.doesNotMatch(sw, /\/api\/media/);
});
