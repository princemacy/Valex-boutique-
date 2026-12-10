import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../supabase/functions/valex-ai/index.ts", import.meta.url), "utf8");
const securityMigration = readFileSync(new URL("../supabase/migrations/20261210133000_ai_security_review_and_profile_least_privilege.sql", import.meta.url), "utf8");
const siteHtml = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");

test("protected profile changes cannot be authorized by a caller-set custom GUC", () => {
  assert.match(securityMigration, /auth\.jwt\(\) ->> 'role'/);
  assert.doesNotMatch(securityMigration, /valex\.allow_role/);
  assert.match(securityMigration, /GRANT UPDATE \([\s\S]*geo_lat, geo_lng\) ON TABLE public\.profiles TO authenticated/);
});

test("least-privilege profile grants preserve every direct profile edit in the frontend", () => {
  const allowed = new Set(["first_name", "last_name", "age", "phone", "department", "city", "avatar_url", "geo_lat", "geo_lng"]);
  const updates = [...siteHtml.matchAll(/from\(['"]profiles['"]\)\.update\(\{([\s\S]*?)\}\)/g)];
  assert.ok(updates.length > 0, "frontend profile update calls must be found");
  for (const update of updates) {
    const fields = [...update[1].matchAll(/(?:^|,)\s*([a-z_]+)\s*:/g)].map((match) => match[1]);
    assert.ok(fields.length > 0, "profile update fields must be parsed");
    for (const field of fields) assert.ok(allowed.has(field), "profile update field is not granted: " + field);
  }
});

test("the transversal security review is not conditional on billing or free quotas", () => {
  const start = source.indexOf("const runTask = async () => {");
  const end = source.indexOf("\n    const askWithAgents", start);
  assert.ok(start >= 0 && end > start, "runTask security section must exist");
  const section = source.slice(start, end);
  assert.match(section, /await runSecurityReview\(\)/);
  assert.match(source, /securityAgentInstructions\(body\.language/);
  assert.match(source, /svc_ai_security_assess/);
  assert.doesNotMatch(section, /if\s*\(\s*billing\s*\|\|\s*freeQuota\s*\)/);
});

test("the security agent runs before specialist execution and the general reporter", () => {
  const security = source.indexOf("const runSecurityReview = async");
  const specialist = source.indexOf("executeAgentPipeline({", security);
  assert.ok(security >= 0 && specialist > security, "security review must precede specialist execution");
  assert.match(source, /await runSecurityReview\(\);/);
  assert.match(source, /import \{ executeAgentPipeline \}/);
  assert.match(source, /const askWithAgents = async/);
  assert.match(source, /const askCloudflareWithAgents = async/);
  assert.match(source, /agentExecution = result\.execution/);
  assert.ok((source.match(/await askWithAgents\(/g) || []).length >= 4, "buyer, seller, support and translation paths must use the pipeline");
  assert.match(source, /meta\.ai_agents = agentExecution/);
});

test("external image analysis calls are included in agent usage metadata", () => {
  assert.match(source, /externalVisionCalls = task === "assistant" && Boolean\(img900\) \? 1 : 0/);
  assert.match(source, /task === "describe" \|\| task === "moderate"/);
  assert.match(source, /provider_calls: result\.execution\.provider_calls \+ externalVisionCalls/);
  assert.match(source, /external_provider_calls: externalVisionCalls/);
});

test("automatic role routing makes no model call before the security preflight", () => {
  const start = source.indexOf('if (task === "auto") {');
  const end = source.indexOf('if (!KNOWN_TASKS.has(task))', start);
  assert.ok(start >= 0 && end > start);
  const routing = source.slice(start, end);
  assert.match(routing, /router:rules/);
  assert.doesNotMatch(routing, /await ask|askCloudflare/);
});

test("moderation skips image specialist cost when deterministic rules already block the item", () => {
  assert.match(source, /const deterministicModerationBlock = task === "moderate"/);
  assert.match(source, /hasImage: Boolean\(img900\) && !deterministicModerationBlock/);
});

test("site audits invoke the same security preflight before crawling or analysis", () => {
  const start = source.indexOf('if (task === "site_audit_start" || task === "site_audit_status")');
  const end = source.indexOf('const { data: shop }', start);
  assert.ok(start >= 0 && end > start);
  const audit = source.slice(start, end);
  assert.match(audit, /await runSecurityReview\(\)/);
});

test("antifraud review sends only redacted aggregate signals to the safety agent", () => {
  const start = source.indexOf('} else if (task === "scan_fraud") {');
  const end = source.indexOf("\n    }", start);
  assert.ok(start >= 0 && end > start);
  const fraud = source.slice(start, end);
  assert.match(fraud, /safeFraudFacts/);
  assert.match(fraud, /flag\.type/);
  assert.match(fraud, /flag\.severity/);
  assert.match(fraud, /askWithAgents/);
  assert.doesNotMatch(fraud, /flag\.ids|\.phone|buyer_id|order_id/);
});
