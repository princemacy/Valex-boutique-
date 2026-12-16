import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edge = await readFile(new URL("../supabase/functions/valex-tranzak/index.ts", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261215213219_tranzak_live_integration_20261215.sql", import.meta.url), "utf8");
const feeConfig = await readFile(new URL("../supabase/migrations/20261215213622_tranzak_fee_configuration.sql", import.meta.url), "utf8");
const checkout = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
const worker = await readFile(new URL("../site/_worker.js", import.meta.url), "utf8");
const wallet = await readFile(new URL("../site/buyer-wallet.js", import.meta.url), "utf8");

test("Tranzak API keys are read only from Supabase Vault", () => {
  assert.match(edge, /tranzak_sk_/);
  assert.match(edge, /vault\(\[name\]\)/);
  assert.doesNotMatch(edge, /tk_live_[A-Za-z0-9]{12,}/);
  assert.doesNotMatch(edge, /tk_test_[A-Za-z0-9]{12,}/);
});

test("Tranzak checkout requests use the official server endpoint and idempotency", () => {
  assert.match(edge, /\/checkout-sessions/);
  assert.match(edge, /X-Api-Key/);
  assert.match(edge, /Idempotency-Key/);
  assert.match(edge, /safePaymentUrl/);
  assert.match(edge, /actualAmount === input\.amountCents/);
  assert.match(edge, /actualReference === input\.reference/);
});

test("Tranzak accepts only official hosted checkout and exact MonCash redirect hosts", () => {
  assert.match(edge, /safeTranzakCheckout/);
  assert.match(edge, /safeMoncashRedirect/);
  assert.match(edge, /sandbox\.moncashbutton\.digicelgroup\.com/);
  assert.match(edge, /moncashbutton\.digicelgroup\.com/);
  assert.match(edge, /Moncash-middleware\/Payment\/Redirect/);
  assert.match(edge, /moncashTokens\.length === 1/);
  assert.match(edge, /!u\.username && !u\.password && !u\.port/);
});

test("wallet and order credits require verified Tranzak status", () => {
  assert.match(edge, /\/payments\/.*\/verify/);
  assert.match(edge, /buyer_wallet_topup_settle_v2/);
  assert.match(edge, /checkout_group_settle_v2/);
  assert.match(edge, /verifyPaymentMatches/);
  assert.match(edge, /X-Tranzak-Signature/);
  assert.match(edge, /HMAC/);
  assert.match(edge, /new Uint8Array\(await crypto\.subtle\.sign/);
});

test("provider-specific financial RPCs are not granted to public users", () => {
  assert.match(migration, /revoke all on function public\.checkout_group_settle_v2[\s\S]*?from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.checkout_group_settle_v2[\s\S]*?to service_role/i);
  assert.match(migration, /revoke all on function public\.buyer_wallet_topup_settle_v2[\s\S]*?from public, anon, authenticated/i);
});

test("Tranzak processing fees remain configurable and reflect the published baseline", () => {
  assert.match(feeConfig, /tranzak_moncash_fee_bps','450'/);
  assert.match(feeConfig, /tranzak_natcash_fee_bps','450'/);
  assert.match(feeConfig, /tranzak_natcash_min_fee_cents','2000'/);
  assert.match(edge, /tranzak_moncash_fee_bps/);
  assert.match(edge, /tranzak_natcash_min_fee_cents/);
});

test("order checkout exposes payment methods only and routes the gateway internally", () => {
  assert.match(checkout, /checkout_place_order_group_v2/);
  assert.match(checkout, /provider = method === "natcash" \? "tranzak" : "kobara"/);
  assert.match(checkout, /name="va-payment-method"/);
  assert.doesNotMatch(checkout, /data-va-provider-selector/);
  assert.doesNotMatch(checkout, /<strong>Kobara<\\/strong>|<strong>Tranzak<\\/strong>/);
  assert.match(checkout, /provider: provider/);
  assert.match(checkout, /owned && owned\.provider === "tranzak" \? "valex-tranzak" : "valex-kobara"/);
  assert.match(checkout, /sb\.functions\.invoke\(paymentFunction/);
  assert.doesNotMatch(worker, /va-payment-provider/);
  assert.match(worker, /checkout_place_order_group_v2/);
});

test("buyer wallet hides gateway names and external references from customer-facing views", () => {
  assert.doesNotMatch(wallet, /provider\.toUpperCase\(\)/);
  assert.doesNotMatch(wallet, /<div class="lb">Prestataire<\\/div>/);
  assert.doesNotMatch(wallet, /provider_reference\|\|/);
  assert.match(wallet, /ref:valexRef\(x\.id\)/);
  assert.match(wallet, /Référence VAlex/);
  assert.match(wallet, /publicPaymentMessage\(x\.memo\|\|""\)/);
});

test("buyer wallet explains pending payments with elapsed time and animated waiting states", () => {
  assert.match(wallet, /function showPendingTopup/);
  assert.match(wallet, /elapsedLabel\(pending\.created_at\)/);
  assert.match(wallet, /pending-refresh/);
  assert.match(wallet, /function showPaymentProgress/);
  assert.match(wallet, /payment-progress-time/);
  assert.match(wallet, /Traitement en cours/);
  assert.match(wallet, /Une recharge précédente/);
  assert.match(wallet, /activeTopups/);
});

test("buyer wallet selects and verifies Tranzak topups without browser-side crediting", () => {
  assert.match(wallet, /valex-tranzak/);
  assert.match(wallet, /buyer_wallet_topup_status/);
  assert.match(wallet, /buyer_wallet_topup_create/);
  assert.match(wallet, /tranzakAvailable/);
});

test("Tranzak uses the website-level webhook secret when environment-specific secrets are absent", () => {
  assert.match(edge, /tranzak_webhook_secret/);
  assert.ok(edge.includes("secrets.tranzak_webhook_secret"));
  assert.ok(edge.includes('Deno.env.get("TRANZAK_WEBHOOK_SECRET")'));
  assert.ok(edge.includes('Deno.env.get("TRANZAK_WEBHOOK_SECRET_LIVE")'));
  assert.ok(edge.includes('Deno.env.get("TRANZAK_WEBHOOK_SECRET_TEST")'));
  assert.ok(edge.includes("secrets.tranzak_webhook_secret_live"));
  assert.ok(edge.includes("secrets.tranzak_webhook_secret_test"));
});

test("shared Tranzak website webhook secret resolves the environment from the stored payment", () => {
  assert.match(edge, /async function environmentForPayment/);
  assert.match(edge, /buyer_wallet_topups/);
  assert.match(edge, /checkout_groups/);
  assert.match(edge, /bothEnvironmentsMatch/);
  assert.match(edge, /await environmentForPayment\(paymentId\)/);
  assert.match(edge, /Environnement du paiement Tranzak introuvable/);
  assert.match(edge, /never guess "live"/);
});

test("order checkout keeps the provider selection across repaint and supports Tranzak NatCash", () => {
  assert.match(checkout, /let provider = "kobara"/);
  assert.match(checkout, /let tranzakAvailable = false/);
  assert.match(checkout, /data-va-provider-selector="1"/);
  assert.match(checkout, /name="va-payment-provider"/);
  assert.match(checkout, /provider === "tranzak"\s*\?\s*\["moncash", "natcash"\]/);
  assert.match(checkout, /checkout_place_order_group_v2/);
  assert.match(checkout, /owned && owned\.provider === "tranzak" \? "valex-tranzak" : "valex-kobara"/);
  assert.match(checkout, /pending && pending\.groupId/);
});

test("Tranzak parses API decimal amounts without floating-point rounding", () => {
  assert.match(edge, /const \[whole, fraction = ""\] = raw\.split\("\."\)/);
  assert.match(edge, /Number\(whole\) \* 100 \+ Number\(\(fraction \+ "00"\)\.slice\(0, 2\)\)/);
});

test("Tranzak wallet support preserves the permanent +487 buyer identity", () => {
  assert.match(wallet, /my_buyer_wallet_identity/);
  assert.match(wallet, /IDENTIFIANT VALEX/);
  assert.match(wallet, /let \[w,t,top,wd,payout,identity\]/);
  assert.ok(wallet.includes("/^\\+487[0-9]{7}$/"));
  assert.match(wallet, /provider:provider/);
  assert.match(wallet, /valex-tranzak/);
  assert.match(wallet, /p\?\.method===\"natcash\"/);
});
