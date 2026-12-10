import test from "node:test";
import assert from "node:assert/strict";
import { AGENTS, planAgents, reportContract } from "../supabase/functions/valex-ai/core/ai-agents.mjs";

test("agent registry has one accountable specialist per role", () => {
  assert.ok(AGENTS.orchestrator && AGENTS.security && AGENTS.buyer && AGENTS.seller && AGENTS.research && AGENTS.quality && AGENTS.reporter);
});

test("simple buyer question stays lean and gets a final reporter", () => {
  const plan = planAgents({ task: "assistant", question: "Je cherche des chaussures", side: "buyer" });
  assert.ok(plan.agents.includes("orchestrator"));
  assert.ok(plan.agents.includes("buyer"));
  assert.ok(plan.agents.includes("security"));
  assert.equal(plan.requiresQualityReview, false);
  assert.ok(plan.agents.includes("reporter"));
  assert.equal(plan.complexity, "low");
  assert.equal(plan.specialistCount, 1);
});

test("support requests select the dedicated support specialist", () => {
  const plan = planAgents({ task: "support", question: "Je n'arrive pas à payer", side: "buyer" });
  assert.ok(plan.agents.includes("support"));
  assert.equal(plan.specialistCount, 1);
  assert.equal(plan.complexity, "low");
});

test("long trusted conversation history raises complexity even for a simple question", () => {
  const medium = planAgents({ task: "assistant", side: "buyer", question: "Bonjour", historyMessages: 12 });
  const high = planAgents({ task: "assistant", side: "buyer", question: "Bonjour", historyMessages: 30 });
  assert.equal(medium.complexity, "medium");
  assert.equal(high.complexity, "high");
});

test("long request text raises complexity", () => {
  const medium = planAgents({ task: "assistant", side: "buyer", question: "x".repeat(1200) });
  const high = planAgents({ task: "assistant", side: "buyer", question: "x".repeat(3000) });
  assert.equal(medium.complexity, "medium");
  assert.equal(high.complexity, "high");
});

test("standalone seller photo editing selects only the image specialist", () => {
  const plan = planAgents({ task: "seller_photo", side: "seller", hasImage: true });
  assert.ok(plan.agents.includes("image"));
  assert.ok(!plan.agents.includes("seller"));
  assert.equal(plan.complexity, "low");
});

test("composite research and image request adds specialists and quality review", () => {
  const plan = planAgents({ task: "assistant", question: "Compare les sources et vérifie le code API de ce produit", hasImage: true, wantsWeb: true });
  assert.ok(plan.agents.includes("image"));
  assert.ok(plan.agents.includes("research"));
  assert.ok(plan.agents.includes("quality"));
  assert.ok(plan.agents.includes("reporter"));
  assert.equal(plan.specialistCount, 3);
  assert.ok(!plan.agents.includes("technical"), "the specialist fan-out is capped at three");
});

test("general reporter receives a private security summary without the numeric score", () => {
  const prompt = reportContract("fr", { decision: "monitor", confidence: "medium", requiresHumanReview: true, score: 4 });
  assert.match(prompt, /monitor/);
  assert.match(prompt, /ne révèle jamais le score/);
  assert.doesNotMatch(prompt, /"score":4/);
});

test("report contract prohibits unsupported success claims", () => {
  const prompt = reportContract("ht");
  assert.match(prompt, /kreyòl ayisyen/);
  assert.match(prompt, /sans confirmation/);
});

test("image-based listing descriptions account for the extra vision call", () => {
  const imageDescription = planAgents({ task: "describe", side: "seller", hasImage: true });
  const textDescription = planAgents({ task: "describe", side: "seller", hasImage: false });
  assert.equal(imageDescription.complexity, "high");
  assert.equal(textDescription.complexity, "low");
  const moderationWithImage = planAgents({ task: "moderate", side: "seller", hasImage: true });
  const moderationWithoutImage = planAgents({ task: "moderate", side: "seller", hasImage: false });
  assert.equal(moderationWithImage.complexity, "high");
  assert.equal(moderationWithoutImage.complexity, "low");
});

test("tasks without a task-specific rule still receive the correct side specialist", () => {
  const seller = planAgents({ task: "describe", side: "seller", hasImage: false });
  const buyer = planAgents({ task: "assistant", side: "buyer", question: "Bonjour" });
  assert.ok(seller.agents.includes("seller"));
  assert.ok(buyer.agents.includes("buyer"));
  assert.ok(seller.agents.includes("reporter"));
  assert.ok(buyer.agents.includes("security"));
});
