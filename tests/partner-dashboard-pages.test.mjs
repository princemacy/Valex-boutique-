import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const dashboard = read("site/partner-dashboard.js");
const accountPrograms = read("site/account-programs.js");

test("chaque rubrique du tableau de bord possède une route dédiée", () => {
  assert.match(dashboard, /location\.hash = key === "overview" \? base : base \+ "\/" \+ key/);
  assert.match(dashboard, /hash\.startsWith\(PARTNER_ROUTE \+ "\/"\)/);
  assert.match(dashboard, /hash\.startsWith\(OWNER_ROUTE \+ "\/"\)/);
  assert.ok(dashboard.includes('replace(/^\\/+/, ""'));
});

test("l'espace propriétaire conserve ses routes mais ne crée plus de raccourci dans le compte", () => {
  assert.match(dashboard, /const OWNER_ROUTE = "#\/espace-partenaires\/gestion"/);
  assert.match(dashboard, /const PARTNER_ROUTE = "#\/espace-partenaires"/);
  assert.match(accountPrograms, /ambassadorLink\.id = "valex-ambassador-link"/);
  assert.doesNotMatch(accountPrograms, /Partenariats & influence/);
  assert.doesNotMatch(accountPrograms, /valex-partner-dashboard-link/);
});

test("envoyer une invitation est une page distincte de l'historique", () => {
  assert.match(dashboard, /\["invite", "Inviter un partenaire"\]/);
  assert.match(dashboard, /S\.tab === "invite" && S\.mode === "seller"\) invitationComposer/);
  const start = dashboard.indexOf("function renderInvitations(");
  const end = dashboard.indexOf("\n  function ", start + 10);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(dashboard.slice(start, end), /invitationComposer/);
});

test("les raccourcis du tableau de bord ouvrent les routes des pages concernées", () => {
  assert.match(dashboard, /location\.hash = OWNER_ROUTE \+ "\/invite"/);
  assert.match(dashboard, /location\.hash = OWNER_ROUTE \+ "\/collaborations"/);
  assert.match(dashboard, /location\.hash = PARTNER_ROUTE \+ "\/shops"/);
});

test("le menu conserve les rubriques utiles des deux rôles", () => {
  for (const tab of ["overview", "invite", "invitations", "collaborations", "shops", "commissions", "rules", "api", "catalogue", "statistics", "orders", "content", "contracts", "rights"]) {
    assert.ok(dashboard.includes('["' + tab + '"'), "rubrique absente : " + tab);
  }
});

test("le menu Compte ne propose plus l’ancien accès partenariats", () => {
  assert.match(accountPrograms, /ambassadorLink\.id = "valex-ambassador-link"/);
  assert.doesNotMatch(accountPrograms, /Partenariats & influence/);
  assert.doesNotMatch(accountPrograms, /valex-partner-dashboard-link/);
  assert.equal((accountPrograms.match(/const partnerLink = routeLink/g) || []).length, 0);
});


test("le tableau de bord partenaire traite proprement une WebView sans session", () => {
  assert.match(dashboard, /await auth\.getSession\(\)/);
  assert.match(dashboard, /!sessionResult\.data\?\.session\?\.access_token/);
  assert.match(dashboard, /auth session missing\|session missing/i);
  assert.match(dashboard, /Connectez-vous à votre compte VAlex/);
});
