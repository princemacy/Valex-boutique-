import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edge = await readFile(new URL("../supabase/functions/valex-tranzak/index.ts", import.meta.url), "utf8");
const kobara = await readFile(new URL("../supabase/functions/valex-kobara/index.ts", import.meta.url), "utf8");
const timeoutMigration = await readFile(new URL("../supabase/migrations/20261216102800_buyer_wallet_10_minute_timeout.sql", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261215213219_tranzak_live_integration_20261215.sql", import.meta.url), "utf8");
const feeConfig = await readFile(new URL("../supabase/migrations/20261215213622_tranzak_fee_configuration.sql", import.meta.url), "utf8");
const checkoutHtml = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
const checkoutCss = await readFile(new URL("../site/app.css", import.meta.url), "utf8");
const checkout = checkoutHtml.replace(/<link rel="stylesheet" href="\/app\.css\?v=[^"]+">/, '<style>' + checkoutCss + '</style>');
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

test("Tranzak recovers a missing checkout link from the same session without creating a duplicate", () => {
  assert.match(edge, /\/checkout-sessions\/" \+ encodeURIComponent\(initialSessionId\)/);
  assert.match(edge, /recoveredBySessionLookup/);
  assert.match(edge, /const initialSessionId = String\(created\.session_id \?\? ""\)/);
  assert.match(edge, /}, input\.idempotencyKey\)/);
  assert.match(edge, /hasRawPaymentUrl/);
  assert.match(edge, /paymentUrlHost/);
  assert.doesNotMatch(edge, /console\.(?:log|warn|error)\([^\n]*payment_url:\s*p\.payment_url/);
});

test("Tranzak accepts only official hosted checkout, exact MonCash, and exact NatCash redirect hosts", () => {
  assert.match(edge, /safeTranzakCheckout/);
  assert.match(edge, /safeMoncashRedirect/);
  assert.match(edge, /safeNatcashRedirect/);
  assert.match(edge, /host === "merchantpay\.natcom\.com\.ht"/);
  assert.match(edge, /u\.pathname === "\/" && u\.search\.length > 1/);
  assert.match(edge, /sandbox\.moncashbutton\.digicelgroup\.com/);
  assert.match(edge, /moncashbutton\.digicelgroup\.com/);
  assert.match(edge, /Moncash-middleware\/Payment\/Redirect/);
  assert.match(edge, /moncashTokens\.length === 1/);
  assert.match(edge, /!u\.username && !u\.password && !u\.port/);
});

test("Tranzak resumes a timed-out unlinked wallet attempt with the same topup and provider idempotency key", () => {
  assert.match(edge, /\.eq\("idempotency_key", idempotencyKey\)/);
  assert.match(edge, /const existing = sameIntent \?\? activeTopup/);
  assert.match(edge, /A local timeout happened before VAlex saved the gateway IDs/);
  assert.match(edge, /"valex-wallet-" \+ String\(topup\.id\)/);
  assert.match(edge, /sameIntent\.provider_payment_id/);
  assert.match(edge, /sameIntent\.provider_event_id/);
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

test("order checkout supports VAlex wallet and direct NatCash through Kobara", () => {
  const start = checkout.indexOf("V.checkout = async function");
  const end = checkout.indexOf("V.paymentReturn = async function", start);
  const ui = checkout.slice(start, end);
  assert.ok(ui.includes('sb.rpc("wallet_checkout"'));
  assert.ok(ui.includes('sb.rpc("my_buyer_wallet")'));
  assert.ok(ui.includes('name="valex-checkout-method" value="wallet"'));
  assert.ok(ui.includes('name="valex-checkout-method" value="natcash"'));
  assert.ok(ui.includes('sb.rpc("checkout_place_order_group_v2"'));
  assert.ok(ui.includes('p_method: "natcash"'));
  assert.ok(ui.includes('p_provider: "kobara"'));
  assert.ok(ui.includes('go("#/portefeuille")'), "solde insuffisant : renvoie vers le portefeuille");
  assert.ok(checkout.includes('owned && owned.provider === "tranzak" ? "valex-tranzak" : "valex-kobara"'), "les anciennes sessions restent lisibles");
});
test("public checkout never names payment providers and shows a timed animated wait state", () => {
  const start=checkout.indexOf("V.checkout = async function");
  const end=checkout.indexOf("V.paymentReturn = async function",start);
  const checkoutUi=checkout.slice(start,end);
  assert.ok(start>=0 && end>start);
  assert.ok(!checkoutUi.includes('data-va-provider-selector'));
  assert.ok(!checkoutUi.includes("<strong>Kobara"));
  assert.ok(!checkoutUi.includes("<strong>Tranzak"));
  assert.ok(!checkoutUi.includes("Prestataire"));
  assert.ok(checkoutUi.includes('id="va-checkout-wait"'));
  assert.ok(checkoutUi.includes("function startCheckoutWait()"));
  assert.ok(checkoutUi.includes("checkoutElapsed(checkoutWaitStart)"));
  assert.ok(checkoutUi.includes("Ne relancez pas"));
  assert.ok(checkout.includes("va-checkout-bounce"));
});

test("payment return page sanitizes gateway errors and shows elapsed confirmation time", () => {
  const start=checkout.indexOf("V.paymentReturn = async function");
  const paymentReturn=checkout.slice(start);
  assert.ok(paymentReturn.includes("safeCustomerPaymentText"));
  assert.ok(paymentReturn.includes('id="va-payment-return-time"'));
  assert.ok(paymentReturn.includes('id="va-payment-return-message"'));
  assert.ok(paymentReturn.includes("function startReturnWait()"));
  assert.ok(paymentReturn.includes("checkoutError(error"));
});

test("buyer wallet hides gateway names and external references from customer-facing views", () => {
  assert.ok(!wallet.includes("provider.toUpperCase()"));
  assert.ok(!wallet.includes("Prestataire"));
  assert.ok(!wallet.includes("provider_reference"));
  assert.ok(wallet.includes("ref:valexRef(x.id)"));
  assert.ok(wallet.includes("Référence VAlex"));
  assert.ok(wallet.includes('publicPaymentMessage(x.memo||"")'));
});

test("buyer wallet explains the three-minute timeout and continues polling provider status", () => {
  assert.ok(wallet.includes("function showPendingTopup"));
  assert.ok(wallet.includes("elapsedLabel(pending.created_at)"));
  assert.ok(wallet.includes("pending-refresh"));
  assert.ok(wallet.includes("function showPaymentProgress"));
  assert.ok(wallet.includes("payment-progress-time"));
  assert.ok(wallet.includes("Traitement en cours"));
  assert.ok(wallet.includes("Une recharge précédente"));
  assert.ok(wallet.includes("activeTopups"));
  assert.ok(wallet.includes('const timedOut=pending.status==="timeout"'));
  assert.ok(wallet.includes("Échec — délai de 3 minutes dépassé"));
  assert.ok(wallet.includes("Aucune confirmation de paiement n’a été reçue dans les 3 minutes."));
  assert.ok(wallet.includes("if(!timeoutRefreshStarted&&!timedOut&&age>=WALLET_TOPUP_TIMEOUT_MS)"));
  assert.ok(wallet.includes('showPendingTopup({...pending,status:"timeout"})'));
  assert.ok(wallet.includes('S.pendingTopup&&S.pendingTopup.status!=="timeout"'));
  assert.ok(wallet.includes("if(refreshButton)refreshButton.onclick"));
});

test("all buyer wallet top-ups use a three-minute visible timeout and preserve uncertain attempts against duplicates", () => {
  assert.ok(wallet.includes("const WALLET_TOPUP_TIMEOUT_MS=3*60*1000"));
  assert.ok(wallet.includes("latestAgeMs>=WALLET_TOPUP_TIMEOUT_MS"));
  assert.ok(wallet.includes("topupAgeMs>=WALLET_TOPUP_TIMEOUT_MS"));
  assert.ok(wallet.includes('status:timedOutUnconfirmed?"timeout":String(latestPending.status)'));
  assert.ok(wallet.includes("La tentative reste verrouillée jusqu’à la vérification du prestataire"));
  assert.ok(edge.includes("Date.now() - createdAt >= 3 * 60 * 1000"));
  assert.ok(edge.includes("expires_at: new Date(Date.now() + 3 * 60 * 1000).toISOString()"));
  const statusStart=edge.indexOf("async function topupStatus(");
  const statusEnd=edge.indexOf("const TREASURY_API",statusStart);
  const status=edge.slice(statusStart,statusEnd);
  assert.ok(status.includes("paymentById(cfg.apiKey, String(topup.provider_payment_id))"));
  assert.ok(status.includes('display_status:timedOutForDisplay ? "failed" : latest.status'));
  assert.ok(status.includes("stays pending/review internally"));
  assert.ok(status.includes("Ne relancez pas une deuxième recharge."));
  assert.doesNotMatch(status,/update\\(\\{\\s*status:\\s*"failed"\\s*\\}\\)/);
  assert.ok(kobara.includes("const WALLET_TOPUP_TIMEOUT_MS = 3 * 60 * 1000"));
  assert.ok(kobara.includes("display_status:timedOutForDisplay?\"failed\":latest.status"));
  assert.ok(kobara.includes("timeout_seconds:180"));
});
test("timed-out topups can only be credited later by a valid signed success event", () => {
  assert.ok(timeoutMigration.includes("t.status = 'failed'"));
  assert.ok(timeoutMigration.includes("t.provider_event_id IS NULL"));
  assert.ok(timeoutMigration.includes("t.provider_payment_id IS NOT NULL"));
  assert.ok(timeoutMigration.includes("p_event_type = 'payment.succeeded'"));
  assert.ok(timeoutMigration.includes("public.buyer_wallet_post"));
});

test("buyer wallet routes new deposits and withdrawals through Kobara and keeps historical Tranzak status reads", () => {
  assert.match(wallet, /valex-kobara/);
  assert.match(wallet, /buyer_wallet_topup_status/);
  assert.match(wallet, /buyer_wallet_topup_create/);
  assert.match(wallet, /kobaraAvailable/);
  assert.match(wallet, /valex-tranzak/);
  assert.match(wallet, /provider===["']tranzak["']/);
  assert.equal(wallet.includes('functions.invoke("valex-tranzak"'), false);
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

test("Tranzak parses API decimal amounts without floating-point rounding", () => {
  assert.match(edge, /const \[whole, fraction = ""\] = raw\.split\("\."\)/);
  assert.match(edge, /Number\(whole\) \* 100 \+ Number\(\(fraction \+ "00"\)\.slice\(0, 2\)\)/);
});

test("Tranzak wallet support preserves the permanent +487 buyer identity", () => {
  assert.match(wallet, /my_buyer_wallet_identity/);
  assert.match(wallet, /IDENTIFIANT VALEX/);
  assert.match(wallet, /\+\(\$\{esc\(S\.identifier\|\|"487"\)\}\) \$\{esc\(S\.identity\)\}/);
  assert.match(wallet, /placeholder="\+\(487\) 1234567 ou @nom"/);
  assert.match(wallet, /let \[w,t,top,wd,payout,identity\]/);
  assert.ok(wallet.includes("/^[1-9][0-9]{6}$/"));
  assert.match(wallet, /provider:provider/);
  assert.match(wallet, /valex-tranzak/);
  assert.match(wallet, /p\?\.method===\"natcash\"/);
});

test("Tranzak cannot create new advertising payments; only legacy ad status remains", async () => {
  const guard = edge.indexOf('["create", "buyer_wallet_topup_create", "buyer_wallet_withdraw_create", "ad_payment_create"]');
  const dispatch = edge.indexOf('if (body.action === "ad_payment_status")');
  assert.ok(guard >= 0 && dispatch > guard);
  assert.doesNotMatch(edge, /async function adPaymentCreate/);
  assert.doesNotMatch(edge, /body\.action === "ad_payment_create"\) return/);
  assert.match(edge, /async function adPaymentStatus/);
  assert.match(edge, /async function settleFromVerifiedPayment/);
  assert.match(kobara, /async function adPaymentCreate/);
  const ads = await readFile(new URL("../site/ads.js", import.meta.url), "utf8");
  assert.match(ads, /rpc\("ad_purchase"/);
  assert.doesNotMatch(ads, /functions\.invoke\("valex-tranzak"/);
});

test("Tranzak is paused for new payment creation but remains available for legacy status and signed webhooks", () => {
  assert.ok(edge.includes('const action = String(body.action ?? "")'));
  assert.match(edge, /buyer_wallet_topup_status/);
  assert.match(edge, /buyer_wallet_withdraw_status/);
  assert.match(edge, /ad_payment_create/);
  assert.match(edge, /ad_payment_status/);
  assert.match(edge, /Ce prestataire est en pause/);
  assert.ok(edge.includes("}, 410, origin)"));
  assert.match(edge, /async function orderStatus/);
  assert.match(edge, /async function topupStatus/);
  assert.match(edge, /async function webhook/);
});
