import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("les routes partenaires sont chargées comme module same-origin sans modifier la CSP inline", () => {
  const html=read("site/index.html"),headers=read("site/_headers"),worker=read("site/_worker.js");
  const cdn=html.indexOf("supabase.js"),start=html.indexOf("<script>",cdn),end=html.indexOf("</script>",start);
  const hash="sha256-"+createHash("sha256").update(html.slice(start+8,end),"utf8").digest("base64");
  assert.ok(headers.includes(hash));assert.ok(worker.includes(hash));
  assert.match(worker,/influencer-ui\.js/);assert.match(worker,/influencer\.css/);
});
test("le flux email utilise le mailer déployé et ne transmet le jeton qu’au serveur", () => {
  const api=read("site/influencer-api.js"),ui=read("site/influencer-ui.js");
  assert.match(api,/valex-influencer-mailer/);assert.match(api,/action: "invite_partner"/);
  assert.match(api,/seller_partner_invite_create/);assert.match(api,/seller_partner_invitation_decide/);
  assert.match(ui,/sessionStorage/);assert.match(ui,/INVITATION PARTENAIRE/i);
  assert.doesNotMatch(ui,/token_hash|SUPABASE_SERVICE_ROLE_KEY|service_role/i);
});
test("les commissions viennent de l’historique et du résumé backend", () => {
  const api=read("site/influencer-api.js"),ui=read("site/influencer-ui.js");
  assert.match(api,/seller_partner_commission_history/);assert.match(api,/seller_partner_dashboard_summary/);
  assert.match(ui,/Commissions partenaires en attente/);assert.match(ui,/amount_cents|net_cents/);
});
test("aucune mutation financière ou de portefeuille n’est exposée à un partenaire", () => {
  const ui=read("site/influencer-ui.js"),api=read("site/influencer-api.js");
  assert.doesNotMatch(ui+api,/withdrawal_request|my_wallet|service_role|sb_secret_/i);
});
