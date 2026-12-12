import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("le tableau partenaire possède une page dédiée pour chaque rubrique", () => {
  const ui = read("site/influencer-ui.js");
  for (const route of ["/inviter", "/invitations", "/boutiques", "/commissions", "/renouvellements"]) assert.ok(ui.includes('PARTNER_ROUTE+"'+route+'"'));
  assert.match(ui, /renderInviteForm\(page\)/);
  assert.match(ui, /renderInvitations\(page\)/);
  assert.match(ui, /renderShops\(page\)/);
  assert.match(ui, /renderCommissions\(page\)/);
  assert.match(ui, /renderRenewals\(page\)/);
});
test("le lien public espace-partenaires reste compatible", () => {
  const ui = read("site/influencer-ui.js");
  assert.ok(ui.includes("#/espace-partenaires"));
  assert.ok(ui.includes('hash.replace("#/espace-partenaires",PARTNER_ROUTE)'));
});
test("l’invitation est une page indépendante et conserve le jeton", () => {
  const ui = read("site/influencer-ui.js");
  assert.match(ui, /#\/invitation-partenaire/);
  assert.match(ui, /sessionStorage\.getItem\(TOKEN_KEY\)/);
  assert.match(ui, /sessionStorage\.setItem\(TOKEN_KEY/);
  assert.match(ui, /sessionStorage\.removeItem\(TOKEN_KEY/);
  assert.match(ui, /Accepter le partenariat/);
  assert.match(ui, /Refuser l’invitation/);
});
test("le frontend utilise le contrat vendeur-partenaire réel, pas les RPC fictives de la première version", () => {
  const api = read("site/influencer-api.js");
  for (const name of ["seller_partner_dashboard_summary", "seller_partner_invite_create", "seller_partner_invitation_cancel", "seller_partner_invitation_decide", "seller_partner_commission_history", "seller_partner_permissions_set", "seller_partner_revoke", "seller_partner_renewal_request", "seller_partner_renewal_decide", "seller_partner_renewal_cancel"]) assert.ok(api.includes(name), name);
  for (const obsolete of ["influencer_dashboard", "merchant_revoke_influencer_access", "valex-influencer-invites"]) assert.equal(api.includes(obsolete), false, obsolete);
});
test("aucun compte secondaire ni privilège financier n’est créé par l’interface", () => {
  const ui = read("site/influencer-ui.js"), api = read("site/influencer-api.js");
  assert.doesNotMatch(ui + api, /signUp\s*\(|createUser\s*\(|service_role|sb_secret_/i);
  assert.match(ui, /Le propriétaire attribuera ensuite les permissions nécessaires/);
  assert.match(ui, /L’accès aux paiements et aux portefeuilles n’est pas délégué/);
});
