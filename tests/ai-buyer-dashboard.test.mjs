import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBuyerAIExport,
  buildUsageSnapshot,
  getBuyerCosts,
  getBuyerCreditBalance,
} from "../site/ai-buyer-dashboard-core.mjs";
import { readFileSync } from "node:fs";

test("le solde IA Acheteur ignore les crédits vendeur et les lots invalides", () => {
  const balance = getBuyerCreditBalance({
    balances: [
      { side: "buyer", kind: "chat", remaining: 12 },
      { side: "buyer", kind: "chat", remaining: "8" },
      { side: "seller", kind: "general", remaining: 900 },
      { side: "buyer", kind: "photo", remaining: 500 },
      { side: "buyer", kind: "chat", remaining: -5 },
      { side: "buyer", kind: "chat", remaining: "not-a-number" },
    ],
  });
  assert.equal(balance, 20);
});

test("les coûts sont filtrés par acheteur et chat, sans accepter de valeurs incohérentes", () => {
  const costs = getBuyerCosts([
    { side: "buyer", kind: "chat", code: "buyer_question", label: "Question", cost_min: 1, cost_max: 2 },
    { side: "seller", kind: "chat", label: "Vendeur", cost_min: 10, cost_max: 10 },
    { side: "buyer", kind: "photo", label: "Photo", cost_min: 5, cost_max: 5 },
    { side: "buyer", kind: "chat", label: "Invalid", cost_min: 5, cost_max: 2 },
    { side: "buyer", kind: "chat", label: "Missing", cost_min: null, cost_max: null },
  ]);
  assert.equal(costs.length, 1);
  assert.equal(costs[0].code, "buyer_question");
});

test("les statistiques ne comptent que les conversations et messages transmis", () => {
  const usage = buildUsageSnapshot(
    [{ id: "c1", updated_at: "2026-12-14T10:00:00Z" }, { id: "c2", updated_at: "2026-12-13T10:00:00Z" }],
    [{ role: "user" }, { role: "assistant" }, { role: "system" }],
    17,
  );
  assert.equal(usage.conversations, 2);
  assert.equal(usage.userMessages, 1);
  assert.equal(usage.assistantMessages, 1);
  assert.equal(usage.messages, 17);
  assert.equal(usage.latestActivity, "2026-12-14T10:00:00.000Z");
});

test("l’export indique clairement sa portée partielle et n’invente pas les fonctions absentes", () => {
  const payload = buildBuyerAIExport({
    generatedAt: "2026-12-14T11:00:00Z",
    plan: false,
    credits: 10,
    usage: { conversations: 1 },
    conversations: [{ id: "c1", title: "Test" }],
    messages: [{ id: "m1", conversation_id: "c1", role: "user", content: "Bonjour" }],
  });
  assert.equal(payload.schema, "valex.ai-buyer.export.v1");
  assert.equal(payload.scope.completeness, "partial");
  assert.equal(payload.account.buyer_credits_available, 10);
  assert.ok(payload.scope.excluded.some((item) => item.includes("Mémoire")));
  assert.ok(payload.scope.excluded.some((item) => item.includes("Alertes de prix")));
  assert.equal(payload.messages.length, 1);
  const unknownCredits = buildBuyerAIExport({ credits: null });
  assert.equal(unknownCredits.account.buyer_credits_available, null);
});

test("le tableau de bord n’appelle que les contrats IA déjà utilisés dans le dépôt", () => {
  const dashboard = readFileSync(new URL("../site/ai-buyer-dashboard.js", import.meta.url), "utf8");
  const sw = readFileSync(new URL("../site/sw.js", import.meta.url), "utf8");
  const worker = readFileSync(new URL("../site/_worker.js", import.meta.url), "utf8");
  for (const contract of ['rpc("my_credits")', 'body: { task: "persona_status" }', 'from("ai_conversations")', 'from("ai_conversation_messages")', 'from("credit_packs")']) {
    assert.ok(dashboard.includes(contract), "contrat attendu manquant : " + contract);
  }
  for (const invented of ["buyer_price_watch_list", "buyer_ai_memory_get", "buyer_ai_preferences_get", "buyer_ai_behavior_set"]) {
    assert.ok(!dashboard.includes(invented), "appel arbitraire interdit : " + invented);
  }
  assert.ok(dashboard.includes("Aucun accès de lecture dédié"));
  assert.ok(dashboard.includes("aucun contrat de lecture client confirmé"));
  assert.ok(dashboard.includes('const ROUTE = "#/ia-acheteur"'));
  assert.ok(dashboard.includes("Historique détaillé des crédits"));
  assert.match(dashboard, /\.order\("created_at", \{ ascending: false \}\)[\s\S]*?\.limit\(MAX_MESSAGES_PER_CONVERSATION\)[\s\S]*?\.reverse\(\)/);
  assert.ok(sw.includes('const CACHE = "valex-static-v49"'));
  for (const asset of ["/va-pro-buyer-dashboard.js", "/ai-buyer-dashboard.js", "/ai-buyer-dashboard-core.mjs"]) assert.ok(sw.includes(asset));
  assert.ok(worker.includes("valex-static-v49"));
  assert.ok(!worker.includes("valex-static-v47"));
});
