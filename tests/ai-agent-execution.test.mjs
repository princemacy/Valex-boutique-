import test from "node:test";
import assert from "node:assert/strict";
import { executeAgentPipeline } from "../supabase/functions/valex-ai/core/ai-agent-execution.mjs";

test("each selected specialist runs independently and feeds the general reporter", async () => {
  const calls = [];
  const plan = { agents: ["orchestrator", "buyer", "research", "quality", "reporter", "security"], requiresQualityReview: true };
  const result = await executeAgentPipeline({
    plan, task: "assistant", language: "fr",
    messages: [{ role: "system", content: "Réponds en JSON {answer, ids}." }, { role: "user", content: "Compare ces produits." }],
    ask: async (messages) => {
      calls.push(messages);
      const system = messages[0].content;
      if (system.includes("contrôle qualité")) return { text: "Aucun conflit vérifiable.", provider: "test" };
      if (system.includes("rapporteur général")) return { text: '{"answer":"Comparaison prudente.","ids":["p1"]}', provider: "test" };
      return { text: "Constat sourcé et limité.", provider: "test" };
    },
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(result.execution.specialists, ["buyer", "research"]);
  assert.equal(result.execution.quality_review, true);
  assert.equal(result.execution.provider_calls, 5);
  assert.ok(calls[3].some((m) => m.content.includes("Constat sourcé et limité.")));
  assert.match(calls[3].find((m) => m.role === "system" && m.content.includes("rapporteur général")).content, /Conserve exactement les identifiants/);
});

test("quality review is skipped for a single specialist and security is never executed as a specialist", async () => {
  const calls = [];
  const result = await executeAgentPipeline({
    plan: { agents: ["orchestrator", "security", "support", "reporter"], requiresQualityReview: false },
    task: "support",
    messages: [{ role: "user", content: "Question support" }],
    ask: async (messages) => { calls.push(messages); return { text: "Rapport", provider: "test" }; },
  });
  assert.equal(calls.length, 2);
  assert.deepEqual(result.execution.specialists, ["support"]);
  assert.equal(result.execution.quality_review, false);
});

test("specialist context redacts common secrets and does not accept empty specialist reports", async () => {
  let specialistPrompt = "";
  await assert.rejects(() => executeAgentPipeline({
    plan: { agents: ["orchestrator", "technical", "reporter"], requiresQualityReview: false },
    task: "assistant",
    messages: [{ role: "user", content: "token sk-12345678901234567890 and SUPABASE_SERVICE_ROLE_KEY=verylongsecretvalue" }],
    ask: async (messages) => {
      specialistPrompt = messages[1].content;
      return { text: "   ", provider: "test" };
    },
  }), /aucun rapport/);
  assert.match(specialistPrompt, /SECRET REDACTED/);
  assert.doesNotMatch(specialistPrompt, /sk-12345678901234567890/);
  assert.doesNotMatch(specialistPrompt, /verylongsecretvalue/);
});
