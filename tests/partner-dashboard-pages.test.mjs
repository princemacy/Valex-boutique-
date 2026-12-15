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

test("l'espace propriétaire reste sous la route SPA reconnue par index.html", () => {
  assert.match(dashboard, /const OWNER_ROUTE = "#\/espace-partenaires\/gestion"/);
  assert.match(accountPrograms, /const partnerHref = sellerRole \? "#\/espace-partenaires\/gestion" : "#\/espace-partenaires"/);
  assert.match(accountPrograms, /Partenariats & influence/);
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

test("le compte expose un seul raccourci vers les partenariats et l’influence", () => {
  assert.match(accountPrograms, /Partenariats & influence/);
  assert.equal((accountPrograms.match(/const partnerLink = routeLink/g) || []).length, 1);
  assert.doesNotMatch(accountPrograms, /routeLink\(href, "Ambassadeur \/ partenaire"/);
});
