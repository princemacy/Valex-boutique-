import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(
  new URL("../supabase/migrations/20261210133000_ai_security_review_and_profile_least_privilege.sql", import.meta.url),
  "utf8",
);

test("profile updates are restricted to ordinary editable fields", () => {
  assert.match(sql, /REVOKE UPDATE ON TABLE public\.profiles FROM authenticated/i);
  assert.match(sql, /GRANT UPDATE \([\s\S]*first_name[\s\S]*avatar_url[\s\S]*geo_lat[\s\S]*geo_lng[\s\S]*\) ON TABLE public\.profiles TO authenticated/i);
  assert.doesNotMatch(sql, /GRANT UPDATE \([^)]*(is_blocked|role|is_verified|pro_until|username|ntfy_topic)/i);
});

test("critical security assessments require evidence and are service-role only", () => {
  assert.match(sql, /p_score <= 2 AND \(jsonb_array_length\(v_evidence\) = 0 OR length\(v_rationale\) < 10\)/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.svc_ai_security_assess[\s\S]*TO service_role/i);
  assert.match(sql, /set_config\('valex\.allow_role','on',true\)/i);
});

test("administrator review requires MFA-backed admin authorization and explicit choices", () => {
  assert.match(sql, /IF public\.is_admin\(\) IS NOT TRUE THEN/i);
  assert.match(sql, /p_decision NOT IN \('reinstate','ban'\)/i);
  assert.match(sql, /previously_blocked/i);
  assert.match(sql, /length\(v_note\) < 5/i);
  assert.match(sql, /admin_review_ai_security_assessment/i);
});
