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

 
test("le tableau de bord regroupe les rubriques sans casser les routes métier", () => {
  assert.match(dashboard, /function navGroupsFor\(mode\)/);
  for (const heading of ["Général", "Boutiques", "Collaborations", "Suivi", "Outils"]) {
    assert.ok(dashboard.includes('label: "' + heading + '"'), "groupe absent : " + heading);
  }
  assert.match(dashboard, /aria-expanded/);
  assert.match(dashboard, /partner-desktop-nav/);
  const start = dashboard.indexOf("function renderNav(");
  const end = dashboard.indexOf("\n  let renderCurrent", start);
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(dashboard.slice(start, end), /index \+ 1/);
});

test("la page de connexion ne montre plus les détails internes", () => {
  const start = dashboard.indexOf("async function renderApiAccess(");
  const end = dashboard.indexOf("\n  async function refreshData()", start);
  assert.ok(start >= 0 && end > start);
  const apiView = dashboard.slice(start, end);
  assert.match(apiView, /const API = "\/api\/product"/);
  assert.doesNotMatch(apiView, /supabase\.co|amigpgmtbyfobbcjlave/i);
  assert.doesNotMatch(apiView, /Identifiant boutique\s*:/);
  assert.doesNotMatch(apiView, /key_prefix/);
  assert.doesNotMatch(apiView, /k\.scopes \|\| \[\]\)\.join/);
  assert.match(apiView, /const MCP_ORIGIN = "https:\/\/valexboutique\.store"/);
  assert.match(apiView, /personalMcpUrl = keyId => MCP_ORIGIN \+ API \+ "\/mcp\/" \+ encodeURIComponent/);
  assert.match(apiView, /personalMcpUrl\(k\.id\)/);
  assert.match(apiView, /personalMcpUrl\(result\.metadata && result\.metadata\.id\)/);
  assert.match(apiView, /Authorization: Bearer/);
  assert.match(apiView, /owned\.checked = S\.mode === "seller"/);
  assert.match(apiView, /publish\.checked = false/);
  assert.doesNotMatch(apiView, /API \+ "\/mcp"/);
  assert.match(apiView, /scopeNames\[scope\]/);
});


test("le tableau de bord recommande la connexion OAuth MCP personnelle", () => {
  assert.match(dashboard, /Connexion OAuth — recommandée/);
  assert.match(dashboard, /const oauthMcpUrl = MCP_ORIGIN \+ "\/api\/product\/mcp"/);
  assert.match(dashboard, /sans copier de clé API/);
  assert.match(dashboard, /Clés API — compatibilité avancée/);
  assert.match(dashboard, /k\.auth_type === "oauth"/);
});
