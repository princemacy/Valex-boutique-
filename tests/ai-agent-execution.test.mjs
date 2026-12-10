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
      const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      if (messages.length === 2 && system.includes("contrôle qualité")) return { text: "Aucun conflit vérifiable.", provider: "test" };
      if (messages.some((m) => m.role === "system" && m.content.includes("rapporteur général"))) return { text: '{"answer":"Comparaison prudente.","ids":["p1"],"price":"250 GDS","action":"contact_seller"}', provider: "test" };
      return { text: "Constat sourcé et limité.", provider: "test" };
    },
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(result.execution.specialists, ["buyer", "research"]);
  assert.equal(result.execution.quality_review, true);
  assert.equal(result.execution.provider_calls, 5);
  assert.deepEqual(JSON.parse(result.text), { answer: "Comparaison prudente.", ids: ["p1"], price: "250 GDS", action: "contact_seller" });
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

test("quality agent detects conflicting specialist claims and reporter receives the warning", async () => {
  const calls = [];
  const result = await executeAgentPipeline({
    plan: { agents: ["orchestrator", "buyer", "research", "quality", "reporter", "security"], requiresQualityReview: true },
    task: "assistant",
    messages: [{ role: "system", content: "JSON schema: {answer:string, ids:string[]}." }, { role: "user", content: "Compare the listed item." }],
    ask: async (messages) => {
      calls.push(messages);
      const prompt = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
      if (messages.length === 2 && prompt.includes("contrôle qualité")) {
        assert.ok(messages[1].content.includes("prix 100"));
        assert.ok(messages[1].content.includes("prix 120"));
        return { text: "Contradiction : deux prix incompatibles, aucune source ne confirme le montant.", provider: "test" };
      }
      if (prompt.includes("rapporteur général")) {
        assert.ok(messages.at(-1).content.includes("deux prix incompatibles"));
        return { text: '{"answer":"Prix non confirmé; vérifiez la fiche avant achat.","ids":["p1"]}', provider: "test" };
      }
      return { text: prompt.includes("« buyer »") ? "prix 100" : "prix 120", provider: "test" };
    },
  });
  assert.equal(result.execution.quality_review, true);
  assert.match(result.text, /Prix non confirmé/);
});
