import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(
  new URL("../supabase/migrations/20261221135000_shop_stats_server_side_pro_guard.sql", import.meta.url),
  "utf8"
).toLowerCase();

test("shop_stats enforces authentication and only accepts supported periods", () => {
  assert.match(migration, /if auth\.uid\(\) is null then[\s\S]*?using errcode = '42501'/);
  assert.match(migration, /d := coalesce\(p_days, 30\)/);
  assert.match(migration, /if d not in \(7, 30, 90\) then[\s\S]*?using errcode = '22023'/);
});

test("shop_stats requires an active Pro entitlement for a 90-day report", () => {
  assert.match(migration, /coalesce\(pro_until > now\(\), false\)/);
  assert.match(migration, /if d = 90 and not coalesce\(pro, false\) then[\s\S]*?using errcode = '42501'/);
});

test("shop_stats preserves the existing aggregation and restricts execute grants", () => {
  for (const fragment of [
    "public.product_view_days",
    "public.products",
    "public.orders",
    "public.order_items",
    "public.follows",
    "public.product_wants",
    "'series'",
    "'prev'",
    "'top'",
    "'followers'",
    "'buyers'",
    "'hours'",
    "'depts'",
    "'repeat'",
    "'wants'"
  ]) assert.ok(migration.includes(fragment), "Missing existing analytics fragment: " + fragment);

  assert.match(migration, /security definer/);
  assert.match(migration, /set search_path to 'public', 'pg_temp'/);
  assert.match(migration, /revoke all on function public\.shop_stats\(integer\) from public, anon/);
  assert.match(migration, /grant execute on function public\.shop_stats\(integer\) to authenticated, service_role/);
});
