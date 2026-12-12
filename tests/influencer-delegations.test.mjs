import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PARTNER_PERMISSIONS, updateShopPermissions, revokeShopDelegation, suspendAgreement, resumeAgreement, requestRenewal, decideRenewal, cancelRenewal } from "../site/influencer-api.js";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("la liste blanche de permissions correspond aux droits contractuels VAlex", () => {
  assert.deepEqual(PARTNER_PERMISSIONS, ["products.read","products.create","products.update","products.delete","media.manage","metrics.views","orders.read","orders.customer_name","shop.content.update"]);
});
test("les opérations de contrat utilisent les RPC existantes", () => {
  const api=read("site/influencer-api.js"),ui=read("site/influencer-ui.js");
  for(const name of ["seller_partner_permissions_set","seller_partner_revoke","seller_partner_suspend","seller_partner_resume","seller_partner_renewal_request","seller_partner_renewal_decide","seller_partner_renewal_cancel"]) assert.ok(api.includes(name));
  assert.match(ui,/Suspendre le contrat/);assert.match(ui,/Reprendre le contrat/);assert.match(ui,/Révoquer le contrat/);assert.match(ui,/Demander un renouvellement/);assert.match(ui,/Annuler la demande/);
});
test("les opérations sensibles exigent confirmation ou raison", async () => {
  globalThis.window={sb:{rpc:async()=>({data:true,error:null})}};
  try {
    await assert.rejects(revokeShopDelegation("agreement-1",false),/Confirmation/);
    await assert.rejects(suspendAgreement("agreement-1","no"),/raison/);
    await assert.rejects(requestRenewal(""),/Contrat invalide/);
    await assert.rejects(decideRenewal("request-1","yes"),/Décision/);
    await assert.rejects(cancelRenewal(""),/Demande/);
  } finally { delete globalThis.window; }
});
test("l’interface n’affiche aucun accès aux portefeuilles ou destinations de paiement", () => {
  const ui=read("site/influencer-ui.js"),api=read("site/influencer-api.js");
  assert.match(ui,/L’accès aux paiements et aux portefeuilles n’est pas délégué/);
  assert.doesNotMatch(ui+api,/wallet_manage|payment_manage|withdrawal_request|my_wallet/i);
});
