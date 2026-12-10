import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261210160000_ai_multi_agent_credit_costs.sql", import.meta.url), "utf8");

test("multi-agent call overhead is reflected in the public credit bands", () => {
  for (const code of ["buyer_question", "buyer_support", "buyer_translate", "seller_question", "seller_moderate", "seller_fraud_scan"]) {
    assert.match(migration, new RegExp("when '" + code + "' then 3"));
    assert.match(migration, new RegExp("when '" + code + "' then 6"));
  }
  assert.match(migration, /when 'buyer_visual_search' then 5/);
  assert.match(migration, /when 'buyer_visual_search' then 7/);
  assert.match(migration, /when 'buyer_macy' then 4/);
  assert.match(migration, /when 'buyer_macy' then 6/);
  assert.match(migration, /when 'seller_macy' then 4/);
  assert.match(migration, /when 'seller_macy' then 6/);
  assert.match(migration, /when 'photo_remove_bg' then 2/);
  assert.match(migration, /when 'photo_three_variants' then 13/);
  assert.doesNotMatch(migration, /updated_at/);
});
