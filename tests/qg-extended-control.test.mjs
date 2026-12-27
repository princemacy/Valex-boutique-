import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const extended = readFileSync(new URL("../supabase/migrations/20261227043858_qg_extended_control_center_20261227.sql", import.meta.url), "utf8");
const moderation = readFileSync(new URL("../supabase/migrations/20261227044042_qg_moderation_actions_20261227.sql", import.meta.url), "utf8");
const ambassadorTerms = readFileSync(new URL("../supabase/migrations/20261227045038_qg_ambassador_terms_audit_20261227.sql", import.meta.url), "utf8");
const videoGuard = readFileSync(new URL("../supabase/migrations/20261227051630_qg_video_publication_requires_r2.sql", import.meta.url), "utf8");

test("QG extended snapshot is limited to an administrator with the server-side MFA gate", () => {
  assert.match(extended, /public\.is_admin\(\) IS NOT TRUE/);
  assert.match(extended, /SECURITY DEFINER/);
  assert.match(extended, /REVOKE ALL ON FUNCTION public\.admin_qg_extended_ops\(integer\) FROM PUBLIC, anon/i);
  assert.match(extended, /GRANT EXECUTE ON FUNCTION public\.admin_qg_extended_ops\(integer\) TO authenticated/i);
});

test("QG extended snapshot covers current private administration domains", () => {
  for (const token of [
    "private.seller_partner_requests",
    "seller_partner_renewal_requests",
    "seller_partner_suspensions",
    "private.seller_partner_negotiation_events",
    "sponsored_campaigns",
    "sponsored_impressions",
    "feed_config",
    "feed_boosts",
    "chat_reports",
    "video_posts",
    "payment_intents",
    "payment_events",
    "refunds",
    "notification_outbox",
    "private.product_api_keys",
    "product_image_concepts",
    "media_assets",
    "private.shop_ai_review_jobs",
    "route_prices",
    "relays",
    "credit_holds",
  ]) assert.ok(extended.includes(token), "missing QG data domain: " + token);
});

test("QG API integration inventory never returns private key hashes or secrets", () => {
  const integrationSection = extended.slice(extended.indexOf("'integrations'"), extended.indexOf("'media'"));
  assert.match(integrationSection, /k\.key_prefix/);
  assert.match(integrationSection, /k\.scopes/);
  assert.doesNotMatch(integrationSection, /k\.key_hash|k\.secret|k\.token/);
});

test("QG report and video decisions are admin-only, constrained and audited", () => {
  assert.match(moderation, /public\.is_admin\(\) IS NOT TRUE/);
  assert.match(moderation, /p_status NOT IN \('reviewed','dismissed'\)/);
  assert.match(videoGuard, /p_status NOT IN \('rejected','quarantined'\)/);
  assert.match(videoGuard, /publication directe interdite/);
  assert.match(videoGuard, /moderation_categories @> jsonb_build_array\('technical_review'\)/);
  assert.match(videoGuard, /'publicly_published',false/);
  assert.doesNotMatch(videoGuard, /p_status\s*=\s*'published'/);
  assert.match(videoGuard, /Une justification de trois caractères minimum est obligatoire/);
  assert.match(moderation, /public\.record_admin_log/);
  assert.match(moderation, /REVOKE ALL ON FUNCTION public\.admin_qg_chat_report_decide/);
  assert.match(moderation, /REVOKE ALL ON FUNCTION public\.admin_qg_video_decide/);
});

test("QG ambassador agreement acceptance proof is admin-only", () => {
  assert.match(ambassadorTerms, /public\.is_admin\(\) IS NOT TRUE/);
  assert.match(ambassadorTerms, /private\.influencer_ambassador_terms_acceptances/);
  assert.match(ambassadorTerms, /terms_version/);
  assert.match(ambassadorTerms, /accepted_at/);
  assert.match(ambassadorTerms, /REVOKE ALL ON FUNCTION public\.admin_qg_ambassador_terms_list\(integer\) FROM PUBLIC, anon/i);
  assert.match(ambassadorTerms, /GRANT EXECUTE ON FUNCTION public\.admin_qg_ambassador_terms_list\(integer\) TO authenticated/i);
});

const orderRatings = readFileSync(new URL("../supabase/migrations/20261227053220_qg_order_acceptance_reviews.sql", import.meta.url), "utf8");

test("QG order acceptance ratings are visible only through the admin AAL2 RPC", () => {
  assert.match(orderRatings, /public\.is_admin\(\) IS NOT TRUE/);
  assert.match(orderRatings, /private\.order_acceptance_reviews/);
  assert.match(orderRatings, /rating/);
  assert.match(orderRatings, /comment/);
  assert.match(orderRatings, /REVOKE ALL ON FUNCTION public\.admin_qg_order_acceptance_reviews\(integer\) FROM PUBLIC, anon/i);
  assert.match(orderRatings, /GRANT EXECUTE ON FUNCTION public\.admin_qg_order_acceptance_reviews\(integer\) TO authenticated/i);
});
