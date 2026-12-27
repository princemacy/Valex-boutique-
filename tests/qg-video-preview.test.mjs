import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/valex-qg-video-preview/index.ts", import.meta.url), "utf8");
const workflow = readFileSync(new URL("../.github/workflows/verify.yml", import.meta.url), "utf8");

test("private QG video preview requires a real Supabase session and the admin AAL2 gate", () => {
  assert.match(source, /admin\.auth\.getUser\(token\)/);
  assert.match(source, /user\.rpc\("is_admin"\)/);
  assert.match(source, /admin_aal2_required/);
  assert.match(workflow, /deno check --no-lock --node-modules-dir=auto supabase\/functions\/valex-qg-video-preview\/index\.ts/);
});

test("private preview is limited to an owner-matched R2 video path", () => {
  assert.match(source, /parts\[0\] === ownerId/);
  assert.match(source, /r2-\[0-9a-f-\]\{36\}/);
  assert.match(source, /\.from\("video_posts"\)/);
  assert.match(source, /\.select\("id,user_id,storage_path,moderation_status,moderation_categories"\)/);
});

test("only pending, published, or technical-review quarantined videos can be previewed", () => {
  assert.match(source, /post\.moderation_status === "pending"/);
  assert.match(source, /post\.moderation_status === "published"/);
  assert.match(source, /post\.moderation_status === "quarantined" && isTechnicalReview/);
  assert.match(source, /video_not_previewable/);
  assert.match(source, /\/api\/media\/video\/download/);
  assert.match(source, /\/media\/videos\//);
});

test("preview bytes are bounded, private, non-cacheable, and never returned as a public signed URL", () => {
  assert.match(source, /30 \* 1024 \* 1024/);
  assert.match(source, /video_too_large/);
  assert.match(source, /upstream\.body\.getReader\(\)/);
  assert.match(source, /reader\.cancel\(\)/);
  assert.doesNotMatch(source, /upstream\.arrayBuffer\(\)/);
  assert.match(source, /Cache-Control.*private, no-store/);
  assert.match(source, /Content-Disposition.*inline/);
  assert.doesNotMatch(source, /createSignedUrl/);
  assert.doesNotMatch(source, /signedUrl/);
});
