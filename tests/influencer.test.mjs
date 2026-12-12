import test from "node:test";
import assert from "node:assert/strict";
import { sendInvitation, cancelInvitation, acceptInvitation, declineInvitation, updateShopPermissions, revokeShopDelegation, loadDashboard } from "../site/influencer-api.js";
const SHOP = "c1a8a11e-9c2a-4a10-8f88-30b33f8c11a1";
const TOKEN = "a".repeat(64);
function mock(overrides = {}) {
  const calls = [];
  globalThis.window = { sb: {
    auth: { getUser: async () => ({ data: { user: { id: "user-1", email: "owner@example.ht", email_confirmed_at: "2026-01-01" } }, error: null }) },
    rpc: async (name, args) => { calls.push({ type: "rpc", name, args }); return overrides.rpc ? overrides.rpc(name, args) : ({ data: name === "seller_partner_invite_create" ? { invitation_id: "11111111-1111-4111-8111-111111111111", token: TOKEN, expires_at: "2027-01-01T00:00:00Z" } : true, error: null }); },
    functions: { invoke: async (name, options) => { calls.push({ type: "function", name, body: options.body }); return overrides.invoke ? overrides.invoke(name, options.body) : ({ data: { ok: true }, error: null }); } },
    from: () => { throw new Error("Unexpected table read"); }
  } };
  return calls;
}
test("refuse les emails invalides avant tout appel serveur", async () => {
  const calls = mock();
  await assert.rejects(sendInvitation("not-an-email", SHOP), /Adresse email invalide/);
  assert.equal(calls.length, 0);
});
test("crée une invitation via le RPC existant puis demande l’envoi au mailer", async () => {
  const calls = mock();
  const result = await sendInvitation(" Marchand@Example.HT ", SHOP);
  assert.equal(result.ok, true);
  assert.equal(calls[0].name, "seller_partner_invite_create");
  assert.equal(calls[0].args.p_shop_id, SHOP);
  assert.equal(calls[0].args.p_email, "marchand@example.ht");
  assert.equal(calls[1].name, "valex-influencer-mailer");
  assert.equal(calls[1].body.action, "invite_partner");
  assert.equal(calls[1].body.invitation_id, "11111111-1111-4111-8111-111111111111");
  assert.equal(calls[1].body.token, TOKEN);
});
test("l’envoi ne prétend pas réussir si le mailer refuse", async () => {
  mock({ invoke: async () => ({ data: { error: "Email désactivé" }, error: null }) });
  await assert.rejects(sendInvitation("partner@example.ht", SHOP), /Email désactivé/);
});
test("les permissions sensibles et inconnues sont bloquées", async () => {
  const calls = mock();
  await assert.rejects(updateShopPermissions("agreement-1", ["wallet.manage"]), /permissions/);
  await updateShopPermissions("agreement-1", ["products.read", "products.update"]);
  assert.equal(calls.at(-1).name, "seller_partner_permissions_set");
});
test("annulation et acceptation utilisent les RPC de contrat réelles", async () => {
  const calls = mock();
  await cancelInvitation("11111111-1111-4111-8111-111111111111");
  await acceptInvitation(TOKEN);
  await declineInvitation(TOKEN);
  assert.deepEqual(calls.filter(x => x.type === "rpc").map(x => x.name), ["seller_partner_invitation_cancel", "seller_partner_invitation_decide", "seller_partner_invitation_decide"]);
});
test("la révocation exige une confirmation explicite", async () => {
  mock();
  await assert.rejects(revokeShopDelegation("agreement-1", false), /Confirmation/);
});
test("le tableau de bord lit les métriques directement du backend", async () => {
  const calls = mock({ rpc: async () => ({ data: { invitations: { sent: 4 } }, error: null }) });
  const result = await loadDashboard();
  assert.equal(result.invitations.sent, 4);
  assert.equal(calls[0].name, "seller_partner_dashboard_summary");
});
