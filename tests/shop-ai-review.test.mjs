import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chooseShopReviewOutcome, SHOP_AUTO_APPROVE_MIN, SHOP_AUTO_REJECT_MIN } from "../supabase/functions/valex-shop-review/policy.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the AI only auto-approves high-confidence ordinary shops", () => {
  assert.equal(SHOP_AUTO_APPROVE_MIN, 0.90);
  assert.equal(chooseShopReviewOutcome({ decision: "approve", confidence: 0.94 }).state, "approved");
  assert.equal(chooseShopReviewOutcome({ decision: "approve", confidence: 0.89 }).state, "manual_review");
});

test("the AI only auto-rejects explicit prohibited activity at a stricter threshold", () => {
  assert.equal(SHOP_AUTO_REJECT_MIN, 0.97);
  assert.equal(chooseShopReviewOutcome({ decision: "reject", confidence: 0.99, risk_flags: ["firearms_or_explosives"] }).state, "rejected");
  assert.equal(chooseShopReviewOutcome({ decision: "reject", confidence: 0.99, risk_flags: ["unusual_name"] }).state, "manual_review");
  assert.equal(chooseShopReviewOutcome({ decision: "reject", confidence: 0.95, risk_flags: ["clear_scam"] }).state, "manual_review");
});

test("uncertain or malformed AI decisions go to the QG, never public approval", () => {
  assert.equal(chooseShopReviewOutcome({ decision: "manual_review", confidence: 0.99 }).state, "manual_review");
  assert.equal(chooseShopReviewOutcome({ decision: "unknown", confidence: 1 }).state, "manual_review");
  assert.equal(chooseShopReviewOutcome({ decision: "approve", confidence: "not-a-number" }).state, "manual_review");
});

test("shop review queue and protected decision RPC are service-role-only", () => {
  const migration = read("supabase/migrations/20261218112000_automated_shop_review_ai.sql");
  assert.match(migration, /private\.shop_ai_review_jobs/);
  assert.match(migration, /shop_ai_review_claim/);
  assert.match(migration, /shop_ai_review_decide/);
  assert.match(migration, /request\.jwt\.claim\.role/);
  assert.ok(migration.includes("NEW.is_verified"));
  assert.ok(migration.includes("OLD.is_verified"));
  assert.ok(migration.includes("deadline_at <= now()+interval '4 hours'"));
  assert.match(migration, /interval '12 hours'/);
});

test("modern Supabase secret keys work without relying on JWT role claims", () => {
  const fix = read("supabase/migrations/20261218113000_shop_ai_review_secret_key_authorization_fix.sql");
  const claim = fix.slice(
    fix.indexOf("CREATE OR REPLACE FUNCTION public.shop_ai_review_claim"),
    fix.indexOf("REVOKE ALL ON FUNCTION public.shop_ai_review_claim")
  );
  const decide = fix.slice(
    fix.indexOf("CREATE OR REPLACE FUNCTION public.shop_ai_review_decide"),
    fix.indexOf("REVOKE ALL ON FUNCTION public.shop_ai_review_decide")
  );
  const guard = fix.slice(
    fix.indexOf("CREATE OR REPLACE FUNCTION public.guard_shop"),
    fix.indexOf("REVOKE ALL ON FUNCTION public.shop_ai_review_claim", fix.indexOf("CREATE OR REPLACE FUNCTION public.guard_shop"))
  );
  const executableClaim = claim.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  const executableDecide = decide.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.equal(executableClaim.includes("current_setting('request.jwt.claim.role'"), false);
  assert.equal(executableDecide.includes("current_setting('request.jwt.claim.role'"), false);
  assert.match(decide, /set_config\('valex\.shop_ai_review', 'on', true\)/);
  assert.match(guard, /current_setting\('valex\.shop_ai_review',true\)/);
  assert.match(fix, /GRANT EXECUTE ON FUNCTION public\.shop_ai_review_claim\(integer,uuid\) TO service_role/);
  assert.match(fix, /GRANT EXECUTE ON FUNCTION public\.shop_ai_review_decide\(uuid,text,numeric,text,text,text,integer\) TO service_role/);
});

test("the scheduled dispatcher uses Vault secrets and runs every minute", () => {
  const cron = read("supabase/migrations/20261218112100_shop_ai_review_cron_dispatch.sql");
  assert.match(cron, /cron\.schedule/);
  assert.match(cron, /'\* \* \* \* \*'/);
  assert.match(cron, /valex_shop_review_dispatch_key/);
  assert.match(cron, /x-valex-shop-review-key/);
  assert.match(cron, /functions\/v1\/valex-shop-review/);
});

test("the edge function has an authenticated owner path and a protected scheduled path", () => {
  const edge = read("supabase/functions/valex-shop-review/index.ts");
  assert.match(edge, /x-valex-shop-review-key/);
  assert.match(edge, /admin\.auth\.getUser\(token\)/);
  assert.match(edge, /shop\.owner_id !== authData\.user\.id/);
  assert.match(edge, /action === "sweep"/);
  assert.match(edge, /action === "review"/);
  assert.doesNotMatch(edge, /id_front|selfie|storage\.from\("id-docs"\)/);
});

test("new shops trigger immediate AI review and display the under-12-hour target", () => {
  const site = read("site/index.html");
  assert.match(site, /valex-shop-review/);
  assert.match(site, /moins de 12 h/);
  assert.match(site, /[Ll]es cas incertains restent privés/);
  assert.match(site, /activation commerciale automatique/);
});

test("the video publication path remains automatic and open to any signed-in account", () => {
  const site = read("site/index.html");
  const videoTest = read("tests/video-feed.test.mjs");
  assert.match(site, /Aucune boutique n’est nécessaire/);
  assert.match(site, /moderateVideoRequestWithRetry\(\{postId\}\)/);
  assert.match(videoTest, /moderateVideoRequestWithRetry\(\{postId\}\)/);
});
