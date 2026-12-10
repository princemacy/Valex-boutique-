import test from "node:test";
import assert from "node:assert/strict";
import { takeFreeQuota } from "../supabase/functions/valex-ai/core/ai-billing.mjs";

test("free quota reserves atomically through the service RPC", async () => {
  const calls = [];
  const admin = {
    async rpc(name, args) {
      calls.push({ name, args });
      return { data: { ok: true, used: 2, count: 3, limit: 5 }, error: null };
    },
  };

  const quota = await takeFreeQuota(admin, {
    userId: "00000000-0000-4000-8000-000000000001",
    task: "support",
    limit: 5,
    today: "2026-12-09",
  });

  assert.equal(quota.ok, true);
  assert.equal(quota.used, 2);
  assert.equal(quota.limit, 5);
  assert.deepEqual(calls, [{
    name: "svc_ai_usage_reserve",
    args: {
      p_user: "00000000-0000-4000-8000-000000000001",
      p_task: "support",
      p_limit: 5,
      p_day: "2026-12-09",
      p_lifetime: false,
    },
  }]);

  await quota.bump();
  assert.equal(calls.length, 1, "bump must not increment a second time");
});

test("lifetime quota is passed to the atomic reservation RPC", async () => {
  let received;
  const admin = {
    async rpc(name, args) {
      received = { name, args };
      return { data: { ok: true, used: 4, count: 5, limit: 5 }, error: null };
    },
  };

  const quota = await takeFreeQuota(admin, {
    userId: "00000000-0000-4000-8000-000000000001",
    task: "describe_free",
    limit: 5,
    lifetime: true,
    today: "2026-12-09",
  });

  assert.equal(quota.ok, true);
  assert.equal(received.name, "svc_ai_usage_reserve");
  assert.equal(received.args.p_lifetime, true);
});

test("quota reservation is released once after provider failure", async () => {
  const calls = [];
  const admin = {
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === "svc_ai_usage_reserve") {
        return { data: { ok: true, used: 0, count: 1, limit: 1 }, error: null };
      }
      return { data: { ok: true, released: true }, error: null };
    },
  };

  const quota = await takeFreeQuota(admin, {
    userId: "00000000-0000-4000-8000-000000000001",
    task: "photo_agent",
    limit: 1,
    today: "2026-12-09",
  });

  assert.equal(await quota.release(), true);
  assert.equal(await quota.release(), false);
  assert.equal(calls.filter((x) => x.name === "svc_ai_usage_release").length, 1);
});

test("quota service errors fail closed", async () => {
  const admin = { async rpc() { return { data: null, error: { message: "database unavailable" } }; } };
  const quota = await takeFreeQuota(admin, {
    userId: "00000000-0000-4000-8000-000000000001",
    task: "support",
    limit: 5,
    today: "2026-12-09",
  });

  assert.equal(quota.ok, false);
  assert.equal(quota.status, 503);
  assert.equal(quota.code, "quota_unavailable");
});

function adminWithCost(cost) {
  const filters = {};
  const query = {
    select() { return this; },
    eq(key, value) { filters[key] = value; return this; },
    async maybeSingle() { return { data: cost, error: null }; },
  };
  return { from(table) { assert.equal(table, "credit_costs"); return query; }, filters };
}

test("complexity tier maps to configured cost band, not client input", async () => {
  const { resolveComplexityAmount } = await import("../supabase/functions/valex-ai/core/ai-billing.mjs");
  const admin = adminWithCost({ cost_min: 4, cost_max: 8 });
  const billing = { side: "buyer", kind: "chat", op: "buyer_deep_search" };
  assert.equal((await resolveComplexityAmount(admin, { billing, complexity: "low" })).amount, 4);
  assert.equal((await resolveComplexityAmount(admin, { billing, complexity: "medium" })).amount, 6);
  assert.equal((await resolveComplexityAmount(admin, { billing, complexity: "high" })).amount, 8);
});

test("fixed price operations remain at their configured price", async () => {
  const { resolveComplexityAmount } = await import("../supabase/functions/valex-ai/core/ai-billing.mjs");
  const admin = adminWithCost({ cost_min: 1, cost_max: 1 });
  const billing = { side: "buyer", kind: "chat", op: "buyer_question" };
  for (const complexity of ["low", "medium", "high"]) {
    assert.equal((await resolveComplexityAmount(admin, { billing, complexity })).amount, 1);
  }
});

test("invalid pricing configuration fails closed", async () => {
  const { resolveComplexityAmount } = await import("../supabase/functions/valex-ai/core/ai-billing.mjs");
  const admin = adminWithCost({ cost_min: 8, cost_max: 4 });
  const result = await resolveComplexityAmount(admin, {
    billing: { side: "buyer", kind: "chat", op: "buyer_question" },
    complexity: "high",
  });
  assert.equal(result.ok, false);
});
