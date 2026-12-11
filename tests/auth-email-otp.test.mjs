import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const templates = JSON.parse(readFileSync(new URL("../supabase/email-templates/valex-auth-templates.json", import.meta.url), "utf8"));
const wiz = html.slice(html.indexOf("const wiz={"), html.indexOf("/* ==========================================================\n   13. DÉMARRAGE"));

test("signup email verification is required before password creation", () => {
  assert.match(wiz, /\['perso','compte','password','fin'\]/);
  assert.match(wiz, /emailVerified:false/);
  assert.match(wiz, /id="sendEmailCode"/);
  assert.match(wiz, /id="f_otp"[^>]*maxlength="6"/);
  assert.match(wiz, /id="verifyEmailCode"/);
  assert.match(wiz, /id="resendEmailCode"/);
  assert.match(wiz, /verifyOtp\(\{email:this\.d\.acc\.email,token,type:'email'\}\)/);
  assert.match(wiz, /updateUser\(\{password:value\}\)/);
  assert.match(wiz, /!this\.d\.acc\.emailVerified\|\|!this\.d\.acc\.verifiedUser/);
  assert.match(wiz, /!d\.acc\.emailVerified\|\|!S\.user/);
  assert.match(html, /valex_signup_password_pending/);
  assert.match(html, /window\.VAlexSignupPendingPassword/);
  assert.match(html, /signupPending\)\{S\.user=null/);
});

test("confirmation email template contains the real Supabase OTP token, not a confirmation link", () => {
  assert.match(templates.mailer_subjects_confirmation, /\{\{ \.Token \}\}/);
  assert.match(templates.mailer_templates_confirmation_content, /\{\{ \.Token \}\}/);
  assert.doesNotMatch(templates.mailer_templates_confirmation_content, /\{\{ \.ConfirmationURL \}\}/);
  assert.match(templates.mailer_templates_confirmation_content, /6 chiffres/);
});
