import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import {
  assessQgAccess, filterEvents, normalizeEvent, normalizeStaff, normalizeTotpCode,
  qrImageHtml, validateTotpCode, mfaErrorMessage, aalLabel,
} from "../site/qg-core.mjs";

test("qg.js existe et est charge par la page d'accueil et le Worker", () => {
  assert.ok(existsSync(new URL("../site/qg.js", import.meta.url)));
  assert.match(readFileSync(new URL("../site/modules-tardifs.js", import.meta.url), "utf8"), /"\/qg\.js"/);
  const qg = readFileSync(new URL("../site/qg.js", import.meta.url), "utf8");
  for (const fn of ["loadAccess","enrollmentState","startEnrollment","challenge","verify","unenroll","loadStaff","loadEvents","filterEvents","normalizeTotpCode","aalLabel"]) {
    assert.match(qg, new RegExp(fn), fn);
  }
  assert.match(qg, /window\.VAlexQG\s*=/);
  assert.doesNotMatch(qg, /service_role|localStorage\.setItem/);
});

test("accès QG : rôle d'équipe ET aal2 requis", () => {
  assert.equal(assessQgAccess({ role: null, aal: "aal2" }).reason, "not_staff");
  assert.equal(assessQgAccess({ role: "buyer", aal: "aal2" }).ok, false);
  assert.equal(assessQgAccess({ role: "admin", aal: "aal1" }).reason, "mfa_required");
  assert.equal(assessQgAccess({ role: "moderator", aal: "aal2" }).ok, true);
});

test("code TOTP : 6 chiffres uniquement", () => {
  assert.equal(normalizeTotpCode("12 a34-5678"), "123456");
  assert.equal(validateTotpCode("123").ok, false);
  assert.equal(validateTotpCode("123 456").code, "123456");
});

test("QR : seule une image SVG data: est acceptée, jamais de HTML brut", () => {
  assert.equal(qrImageHtml("<script>alert(1)</script>"), "");
  assert.equal(qrImageHtml("https://evil.example/x.svg"), "");
  const html = qrImageHtml("data:image/svg+xml;utf-8,<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0'/></svg>");
  assert.match(html, /^<img src="data:image\/svg\+xml,%3Csvg/);
  assert.doesNotMatch(html.slice(10), /<svg/);
});

test("journal : masque les clés sensibles, filtre par gravité et texte", () => {
  const e = normalizeEvent({ id: 1, event_type: "withdrawal_decision", severity: "warning", target_type: "withdrawal", target_id: "w1",
    detail: { status: "paid", token: "abc", nested: { a: 1 } }, created_at: "2026-12-12T10:00:00Z" });
  assert.deepEqual(e.detail, { status: "paid" });
  assert.equal(e.label, "Décision sur un retrait");
  const list = [e, normalizeEvent({ event_type: "x_y", severity: "critical" }), null].filter(Boolean);
  assert.equal(filterEvents(list, { severity: "critical" }).length, 1);
  assert.equal(filterEvents(list, { search: "withdrawal" }).length, 1);
  assert.equal(normalizeEvent({ severity: "info" }), null);
});

test("équipe : seuls les rôles d'équipe sont listés", () => {
  const s = normalizeStaff([{ id: "1", role: "admin", first_name: "A", last_name: "B", is_blocked: true }, { id: "2", role: "buyer" }]);
  assert.equal(s.length, 1);
  assert.equal(s[0].roleLabel, "Administrateur");
  assert.equal(s[0].blocked, true);
  const actual = normalizeStaff([{ user_id: "u1", staff_role: "owner", display_name: "VAlex Owner", active: false, mfa_confirmed_at: "2026-12-12T10:00:00Z" }]);
  assert.equal(actual[0].id, "u1");
  assert.equal(actual[0].name, "VAlex Owner");
  assert.equal(actual[0].blocked, true);
  assert.equal(actual[0].mfaConfirmedAt, "2026-12-12T10:00:00Z");
});

test("registre équipe : utilise la RPC sécurisée et jamais la table publique sans RLS", () => {
  const qg = readFileSync(new URL("../site/qg.js", import.meta.url), "utf8");
  assert.match(qg, /rpc\("staff_list"\)/);
  assert.doesNotMatch(qg, /from\("staff_directory"\)/);
});

test("messages d'erreur MFA neutres, libellés AAL", () => {
  assert.match(mfaErrorMessage({ message: "Invalid TOTP code" }), /Code refusé/);
  assert.match(mfaErrorMessage({ message: "boom" }), /impossible/);
  assert.match(aalLabel("aal2"), /Renforcée/);
});
