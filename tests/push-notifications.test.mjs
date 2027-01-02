import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("push_test inserts a notification for the real Web Push dispatcher", () => {
  const sql = read("supabase/migrations/20261214164528_fix_push_test_to_use_web_push_dispatch.sql");
  assert.match(sql, /create or replace function public\.push_test\(\)/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /perform public\.notify_user\(/i);
  assert.match(sql, /p_kind\s*=>\s*'push_test'/i);
  assert.match(sql, /p_dedupe_key\s*=>/i);
  assert.doesNotMatch(sql, /public\.push_to\(/i);
});

test("client reconciles local PushSubscription with the authenticated server record", () => {
  const push = read("site/push.js");
  assert.match(push, /my_push_subscription_status/);
  assert.match(push, /serverSubscriptionStatus\(client, localSubscription\)/);
  assert.match(push, /getVAlexDeviceId/);
  assert.match(push, /p_device_id: deviceId/);
  assert.match(push, /status === "revoked"/);
  assert.match(push, /await subscription\.unsubscribe\(\)/);
  assert.match(push, /registration\.pushManager\.subscribe\(/);
});

test("the updated push module is loaded after the PWA cache is versioned", () => {
  const html = read("site/index.html");
  const sw = read("site/sw.js");
  assert.match(html, /modules-tardifs\.js/);
  assert.match(read("site/modules-tardifs.js"), /push\.js\?v=20261214-subscription-recovery1/);
  assert.match(sw, /valex-static-v134/);
  assert.match(sw, /push\.js\?v=20261214-subscription-recovery1/);
  assert.match(sw, /"\/device-id\.mjs"/);
});
