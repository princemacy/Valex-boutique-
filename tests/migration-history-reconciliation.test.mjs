import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (name) => readFileSync(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");

test("verified production migration versions are represented by matching source files", () => {
  const first = read("20261211123907_fix_storage_path_allowed_regex.sql");
  const second = read("20261212104409_fix_storage_path_allowed_regex.sql");
  assert.match(first, /CREATE OR REPLACE FUNCTION public\.storage_path_allowed/);
  assert.match(second, /video-staging/);
  assert.match(second, /product-videos-public/);
  assert.doesNotMatch(second, /20261212114000/);
});

test("byte-identical support history duplicate is executed only once on a clean database", () => {
  const canonical = read("20261205185515_support_history_profile_avatars.sql");
  const duplicate = read("20261205185539_support_history_profile_avatars.sql");
  assert.match(canonical, /CREATE OR REPLACE FUNCTION public\.support_ai_save/);
  assert.match(canonical, /CREATE POLICY profile_avatars_public_read/);
  assert.match(duplicate, /identical to/);
  assert.match(duplicate, /SELECT 1;/);
  assert.doesNotMatch(duplicate, /CREATE OR REPLACE FUNCTION|CREATE POLICY|INSERT INTO storage\.buckets/i);
});

test("byte-identical buyer top-up idempotency duplicate is executed only once on a clean database", () => {
  const canonical = read("20261210152324_buyer_wallet_topup_idempotency.sql");
  const duplicate = read("20261210152428_buyer_wallet_topup_idempotency.sql");
  assert.match(canonical, /buyer_wallet_topups_user_idempotency_key_uq/);
  assert.match(duplicate, /identical to/);
  assert.match(duplicate, /SELECT 1;/);
  assert.doesNotMatch(duplicate, /ALTER TABLE|CREATE UNIQUE INDEX/i);
});
