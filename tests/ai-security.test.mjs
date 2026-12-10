import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSecurityAssessment, parseSecurityAssessment, adminReviewDecision, securityAgentInstructions, redactSecuritySecrets } from "../supabase/functions/valex-ai/core/ai-security.mjs";

test("critical conversation score requests temporary suspension, not a ban", () => {
  const result = normalizeSecurityAssessment({ score: 2, confidence: "high", evidence: ["Tentative confirmée d'accès aux données d'un autre compte"] });
  assert.equal(result.contractStatus, "temporarily_suspended");
  assert.deepEqual(result.adminChoices, ["reinstate", "ban"]);
  assert.equal(result.decision, "suspend_pending_admin_review");
});

test("the confirmed suspension threshold is 2/10", () => {
  const result = normalizeSecurityAssessment({ score: 2 });
  assert.equal(result.score, 2);
  assert.equal(result.decision, "suspend_pending_admin_review");
});

test("moderate risk requests review and does not suspend", () => {
  const result = normalizeSecurityAssessment({ score: 2.5 });
  assert.equal(result.decision, "restrict_and_review");
  assert.equal(result.contractStatus, "unchanged");
});

test("a score just above 2/10 does not trigger suspension", () => {
  const result = normalizeSecurityAssessment({ score: 2.01 });
  assert.equal(result.decision, "restrict_and_review");
  assert.equal(result.contractStatus, "unchanged");
});

test("security agent JSON is parsed and normalized by server policy", () => {
  const result = parseSecurityAssessment(JSON.stringify({
    score: 2,
    confidence: "high",
    evidence: ["Tentative confirmée d'accès non autorisé"],
    rationale: "Comportement observé et vérifiable.",
    recommended_action: "allow",
  }));
  assert.equal(result.decision, "suspend_pending_admin_review");
  assert.equal(result.recommendedAction, "suspend_pending_admin_review");
});

test("critical assessment without evidence or rationale is rejected", () => {
  assert.throws(() => parseSecurityAssessment({ score: 1, evidence: [], rationale: "" }), TypeError);
  assert.throws(() => parseSecurityAssessment("not-json"), TypeError);
});

test("security assessment rejects malformed evidence and confidence", () => {
  assert.throws(() => parseSecurityAssessment({ score: 8, confidence: "certain", evidence: [] }), TypeError);
  assert.throws(() => parseSecurityAssessment({ score: 8, confidence: "high", evidence: [{ text: "not a string" }] }), TypeError);
});

test("only explicit admin decisions can reinstate or ban", () => {
  assert.deepEqual(adminReviewDecision("reinstate"), { allowed: true, contractStatus: "active" });
  assert.deepEqual(adminReviewDecision("ban"), { allowed: true, contractStatus: "banned" });
  assert.equal(adminReviewDecision("model_says_ban").allowed, false);
});

test("security review redacts common credentials before sending or storing evidence", () => {
  const raw = "token sk-abcdefghijklmnopqrstu and Bearer 0123456789abcdefghijklmnop";
  const safe = redactSecuritySecrets(raw);
  assert.doesNotMatch(safe, /sk-abcdefghijklmnopqrstu/);
  assert.doesNotMatch(safe, /Bearer 0123456789abcdefghijklmnop/);
  assert.equal((safe.match(/SECRET REDACTED/g) || []).length, 2);
});

test("invalid scores are rejected and instructions forbid autonomous ban", () => {
  assert.throws(() => normalizeSecurityAssessment({ score: 11 }), RangeError);
  const prompt = securityAgentInstructions("fr");
  assert.match(prompt, /conversation complète/);
  assert.match(prompt, /Ne bannis jamais/);
  assert.match(prompt, /Ne pénalise jamais une personne pour sa langue/);
});
