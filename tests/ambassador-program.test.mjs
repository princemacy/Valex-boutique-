import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const account = read("site/account-programs.js");
const mailer = read("supabase/functions/valex-influencer-mailer/index.ts");
const migration = read("sql/2026-12-16-ambassador-program-end-to-end.sql");

test("ambassador applications use the dedicated table and server review RPC", () => {
  assert.match(account, /influencer_ambassador_applications/);
  assert.match(account, /influencer_ambassador_apply/);
  assert.match(account, /Programme Ambassadeur/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.influencer_ambassador_review/);
  assert.match(migration, /status = 'approved'/);
  assert.match(migration, /Votre candidature est déjà en cours d’examen/);
  assert.match(migration, /Votre candidature est déjà approuvée/);
});

test("approved ambassadors can use the seller invitation path only after server approval", () => {
  assert.match(migration, /private\.influencer_program_user_is_approved/);
  assert.match(migration, /influencer_shop_invite_create/);
  assert.match(migration, /influencer_shop_request_access/);
  assert.match(migration, /influencer_shop_access_decide/);
  assert.match(mailer, /influencer_ambassador_applications/);
  assert.match(account, /action: "invite_seller"/);
  assert.match(account, /action: "request_access"/);
});

test("a seller explicitly decides permissions and can revoke granted access", () => {
  assert.match(account, /influencer_shop_access_decide/);
  assert.match(account, /influencer_shop_access_revoke/);
  assert.match(migration, /p_permissions <@ v_req\.requested_permissions/);
});

test("invitation email state does not claim guaranteed mailbox delivery", () => {
  assert.match(migration, /accepted_by_provider/);
  assert.match(mailer, /email_status: "accepted_by_provider"/);
  assert.match(account, /ne garantit pas la réception dans la boîte/);
  assert.match(mailer, /L’opération n’a pas pu être finalisée/);
  assert.doesNotMatch(mailer, /return json\(\{ error: msg\.slice\(0, 240\) \}/);
});

test("ambassador display data falls back to the approved TikTok profile", () => {
  assert.match(migration, /'Ambassadeur ' \|\| amb\.tiktok_handle/);
  assert.match(migration, /'profile_url',amb\.profile_url/);
});

test("seller email invitations have an accepting route and safe shop association", () => {
  assert.match(account, /sellerInvitationRoute\(\)/);
  assert.match(account, /influencer_shop_invitation_accept/);
  assert.match(account, /influencer_shop_invitation_complete_setup/);
  assert.match(account, /Aucun accès n’est accordé à l’influenceur sans votre décision/);
  assert.match(migration, /v_inv\.status IN \('accepted','shop_created','authorized'\)/);
});

test("shop association can finish after timely invitation acceptance and is idempotent", () => {
  assert.match(migration, /v_inv\.accepted_at > v_inv\.expires_at/);
  assert.match(migration, /IF v_inv\.status = 'shop_created' THEN\s+IF v_inv\.shop_id = p_shop_id THEN RETURN true/);
});

test("ambassador and seller invitation routes use page-specific render guards", () => {
  assert.match(account, /valex-program-page valex-ambassador-page/);
  assert.match(account, /!host\.querySelector\("\.valex-ambassador-page"\)/);
  assert.match(account, /!host\.querySelector\("\.valex-seller-invitation-page"\)/);
});
