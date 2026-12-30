import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const worker = await readFile(new URL("../site/_worker.js", import.meta.url), "utf8");
const wrangler = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
const migration = await readFile(
  new URL("../supabase/migrations/20261230200535_secure_request_and_upload_rate_limits_20261230.sql", import.meta.url),
  "utf8"
);

test("Cloudflare Worker has separate site, API and upload rate limit bindings", () => {
  for (const name of ["SITE_RATE_LIMITER", "API_RATE_LIMITER", "UPLOAD_RATE_LIMITER"]) {
    assert.match(wrangler, new RegExp("name\\s*=\\s*\"" + name + "\""));
    assert.match(worker, new RegExp('check\\("' + name + '"'));
  }
  assert.match(wrangler, /period\s*=\s*60/);
  assert.match(wrangler, /limit\s*=\s*3000/);
  assert.match(wrangler, /limit\s*=\s*900/);
  assert.match(wrangler, /limit\s*=\s*600/);
  assert.match(worker, /status:\s*429/);
});

test("Worker checks client rate limits before dispatching routes", () => {
  const gate = worker.indexOf("const rateLimitResponse = await enforceWorkerRequestLimits(req, env, u);");
  const route = worker.indexOf('if (u.pathname === "/.well-known/oauth-protected-resource"');
  assert.ok(gate >= 0 && route > gate, "rate limits must run before API and asset handling");
  assert.match(worker, /cf-connecting-ip/);
  assert.match(worker, /if \(!limiter \|\| typeof limiter\.limit !== "function"\) return \{ error: true \}/);
});

test("R2 challenge, product-video assets and video posts consume authenticated quotas before R2 writes", () => {
  const challengeStart = worker.indexOf('if (url.pathname === "/api/media/upload")');
  const challengeQuota = worker.indexOf('consumeWorkerUploadQuota(identity, "challenge-evidence")', challengeStart);
  const challengePut = worker.indexOf("env.MEDIA_BUCKET.put(key, fixedBody.readable", challengeStart);
  assert.ok(challengeStart >= 0 && challengeQuota > challengeStart && challengePut > challengeQuota);

  const videoStart = worker.indexOf('if (url.pathname === "/api/media/video/upload")');
  const videoQuota = worker.indexOf('consumeWorkerUploadQuota(identity, kind === "asset" ? "video-staging" : "video-post")', videoStart);
  const videoPut = worker.indexOf("env.MEDIA_BUCKET.put(key, fixedBody.readable", videoStart);
  assert.ok(videoStart >= 0 && videoQuota > videoStart && videoPut > videoQuota);
  assert.match(worker, /kind === "asset" \? "video-staging" : "video-post"/);
});

test("Database quota helper has atomic minute/hour/day counters and emits HTTP 429", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.consume_rate_window/);
  assert.match(migration, /ON CONFLICT \(key\) DO UPDATE/);
  assert.match(migration, /date_trunc\('minute'/);
  assert.match(migration, /date_trunc\('hour'/);
  assert.match(migration, /date_trunc\('day'/);
  assert.match(migration, /RAISE SQLSTATE 'PT429'/);
});

test("Direct Storage insert policies enforce quotas while retaining owner/path checks", () => {
  for (const bucket of [
    "support-attachments", "chat-media", "chat-status", "id-docs",
    "courier-docs", "message-attachments", "profile-avatars", "relay-photos"
  ]) {
    assert.ok(migration.includes("consume_storage_upload_quota('" + bucket + "')"), bucket);
  }
  assert.match(migration, /media_staging_owner_insert/);
  assert.match(migration, /video_staging_owner_insert/);
  assert.match(migration, /m\.uploaded_by = \(SELECT auth\.uid\(\)\)/);
  for (const bucket of ["media-staging", "video-staging", "product-videos"]) {
    assert.ok(migration.includes("consume_storage_upload_quota('" + bucket + "')"), bucket);
  }
  assert.match(migration, /DROP TRIGGER IF EXISTS media_assets_upload_quota_guard/);
});

test("Protected write RPC limits exclude service-role automations and clean expired keys", () => {
  assert.match(migration, /v_role IS DISTINCT FROM 'service_role'/);
  assert.match(migration, /api:user:/);
  assert.match(migration, /api:ip:/);
  assert.match(migration, /valex-security-rate-limit-cleanup/);
  assert.match(migration, /window_start < now\(\) - interval '48 hours'/);
});
