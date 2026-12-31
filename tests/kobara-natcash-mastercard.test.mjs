import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edge = await readFile(new URL("../supabase/functions/valex-kobara/index.ts", import.meta.url), "utf8");
const tranzak = await readFile(new URL("../supabase/functions/valex-tranzak/index.ts", import.meta.url), "utf8");
const tranzakPauseMigration = await readFile(new URL("../supabase/migrations/20261215143500_set_tranzak_live_mode_keep_disabled.sql", import.meta.url), "utf8");
const wallet = await readFile(new URL("../site/buyer-wallet.js", import.meta.url), "utf8");
const walletHtml = await readFile(new URL("../site/buyer-wallet.html", import.meta.url), "utf8");
const checkoutHelper = await readFile(new URL("../site/checkout-payment-method.js", import.meta.url), "utf8");
const orders = await readFile(new URL("../site/orders.js", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261228055959_valex_payment_receipts_and_wallet_split.sql", import.meta.url), "utf8");
const checkoutGrant = await readFile(new URL("../supabase/migrations/20261228062050_valex_natcash_checkout_authenticated_grant.sql", import.meta.url), "utf8");
const receipt = await readFile(new URL("../site/payment-receipt.js", import.meta.url), "utf8");
const sw = await readFile(new URL("../site/sw.js", import.meta.url), "utf8");
const worker = await readFile(new URL("../site/_worker.js", import.meta.url), "utf8");

test("NatCash is the default direct order method while VAlex wallet stays available", () => {
  assert.match(checkoutHelper, /window\.VAlexVideoApp/);
  assert.match(checkoutHelper, /V\.checkout/);
  assert.match(checkoutHelper, /valex-checkout-method"\]\[value="natcash"/);
  assert.match(checkoutHelper, /dispatchEvent\(new Event\("change", \{ bubbles: true \}\)\)/);
  assert.match(orders, /import "\.\/checkout-payment-method\.js";/);
  assert.match(orders, /import "\.\/payment-receipt\.js\?v=20261227-receipt2";/);
});

test("Kobara order payment opens the official URL returned by the NatCash API", () => {
  const start = edge.indexOf("async function create(req");
  const end = edge.indexOf("async function status(", start);
  const create = edge.slice(start, end);
  assert.match(create, /!\["moncash","natcash"\]\.includes\(method\)/);
  assert.match(create, /provider:method/);
  assert.match(create, /paymentRedirectUrl\(payment\)/);
  assert.match(edge, /payment\?\.payment_url/);
  assert.match(edge, /checkout_group_settle_with_receipt/);
  assert.match(edge, /Kobara-Signature/);
  assert.match(edge, /crypto\.subtle/);
});

test("new wallet top-ups route MonCash and NatCash through Kobara while keeping card authorization gated", () => {
  const start = edge.indexOf("async function walletTopupCreate");
  const end = edge.indexOf("async function walletTopupStatus", start);
  const create = edge.slice(start, end);
  assert.ok(create.includes('const method=String(b.method??"") as TopupMethod'));
  assert.match(create, /!\["moncash","natcash","card"\]\.includes\(method\)/);
  assert.match(create, /if\(method==="card"\)/);
  assert.match(create, /kobara_card_enabled/);
  assert.match(create, /provider:method/);
  assert.match(create, /paymentResponseDetails\(raw,method\)/);
  assert.match(create, /PAYMENT_METHOD_NOT_ENABLED/);
  assert.match(edge, /function validNatcashPaymentUrl/);
  assert.match(edge, /provider==="natcash"&&key==="payment_url"&&validNatcashPaymentUrl\(value\)/);
  assert.match(edge, /u\.protocol!==\"https:\"\|\|u\.username\|\|u\.password\|\|u\.port/);
  assert.ok(edge.includes('/^(?:\\d{1,3}\\.){3}\\d{1,3}$/'));
  assert.match(edge, /paymentResponseDetails\(replayRaw,method\)/);
  assert.match(edge, /customer:\{name:replayName,email:replayAuth\.user\.email,phone:replayPhone\}/);
  assert.match(wallet, /topup_id:pending\.id,[\s\S]*success_url:walletReturn\(\"success\"\),[\s\S]*cancel_url:walletReturn\(\"cancel\"\)/);
  assert.match(edge, /buyer_wallet_topup_settle_with_receipt/);
  assert.match(edge, /buyer_wallet_topup_settle_card/);
  assert.match(edge, /rawProvider\.startsWith\("moncash"\)/);
  assert.match(edge, /rawProvider\.startsWith\("natcash"\)/);
});

test("buyer wallet shows MonCash and NatCash for top-ups and marks other methods as coming soon", () => {
  assert.match(wallet, /method=m==='out'&&S\.payout\?S\.payout\.method:'moncash'/);
  assert.match(wallet, /data-m="moncash"/);
  assert.match(wallet, /data-m="natcash"/);
  assert.match(wallet, /\["moncash","natcash"\]\.includes\(method\)/);
  assert.match(wallet, /<span>Mastercard<\/span><small>Bientôt<\/small>/);
  assert.match(wallet, /<span>PayPal<\/span><small>Bientôt<\/small>/);
  assert.match(wallet, /<span>Google Pay<\/span><small>Bientôt<\/small>/);
  assert.match(wallet, /wallet-payment-option--soon" disabled aria-disabled="true"/);
  assert.match(walletHtml, /buyer-wallet\.js\?v=20261231-wallet-fee-grid1/);
});

test("card wallet top-ups remain disabled until Kobara merchant authorization exists", () => {
  assert.match(edge, /kobara_card_enabled/);
  assert.match(edge, /cardFlag\?\.value!=="on"/);
  assert.match(migration, /VALUES \('kobara_card_enabled','off'\)/);
  assert.match(wallet, /if\(isIn&&method==="card"&&!kobaraCardAvailable\)/);
  assert.match(wallet, /wallet-payment-option--soon/);
  assert.doesNotMatch(wallet, /data-m="card"/);
  assert.match(edge, /if\(method==="card"\)/);
});test("signed card settlement verifies quote, currency, exchange rate, processor fee and credits only net HTG", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.buyer_wallet_topup_settle_card");
  const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_get", start);
  const fn = migration.slice(start, end);
  assert.match(fn, /p_original_quote_cents <> t\.charge_amount_cents/);
  assert.match(fn, /upper\(p_currency\)='USD'/);
  assert.match(fn, /p_exchange_rate_htg_per_usd/);
  assert.match(fn, /p_fee_minor \+ p_net_minor <> p_amount_minor/);
  assert.match(fn, /t\.net_amount_cents/);
  assert.match(fn, /private\.wallet_topup_receipt_create\(t\.id\)/);
  assert.match(fn, /RETURN 'duplicate_paid'/);
});

test("NatCash checkout RPC is executable by signed-in buyers but never anonymous users", () => {
  assert.match(checkoutGrant, /REVOKE ALL ON FUNCTION public\.checkout_place_order_group_v2\(jsonb,uuid,text,text,text\)/);
  assert.match(checkoutGrant, /FROM PUBLIC, anon, authenticated/);
  assert.match(checkoutGrant, /GRANT EXECUTE ON FUNCTION public\.checkout_place_order_group_v2\(jsonb,uuid,text,text,text\)/);
  assert.match(checkoutGrant, /TO authenticated, service_role/);
});

test("NatCash group checkout receives its own buyer-owned receipt after signed settlement", () => {
  assert.match(migration, /p_method not in \(''moncash'',''natcash''\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.checkout_group_create_v2/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.checkout_place_order_group_v2/);
  assert.ok(migration.includes("p_provider='tranzak' and p_method<>'moncash'"));
  assert.doesNotMatch(migration, /p_provider='kobara' and p_method<>'moncash'/);
  assert.match(migration, /public\.checkout_group_settle_with_receipt/);
  assert.match(migration, /g\.method<>'natcash'/);
  assert.match(migration, /'payment_channel','NatCash'/);
  assert.match(migration, /CASE WHEN o\.delivered_by='valex' THEN COALESCE\(o\.commission_cents,0\) ELSE 0 END/);
  assert.match(migration, /v_provider_fee<>p_fee_cents/);
  assert.match(migration, /wallet_payment_receipt_group_get/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.wallet_payment_receipt_group_get\(uuid\) TO authenticated/);
});

test("NatCash and card top-ups are rendered as detailed payment receipts", () => {
  assert.match(receipt, /details\.transaction_type === \"wallet_topup\"/);
  assert.match(receipt, /Détail du rechargement/);
  assert.match(receipt, /Retenue VAlex \(3 %\)/);
  assert.match(receipt, /Crédit net ajouté au portefeuille/);
  assert.match(receipt, /Frais de traitement du prestataire/);
  assert.match(receipt, /provider_currency/);
  assert.match(receipt, /exchange_rate_htg_per_usd/);
});

test("Kobara wallet top-ups reconcile confirmed states at the three-minute deadline", () => {
  const statusStart=edge.indexOf("async function walletTopupStatus");
  const statusEnd=edge.indexOf("async function adPaymentCreate",statusStart);
  const status=edge.slice(statusStart,statusEnd);
  assert.match(edge,/const WALLET_TOPUP_TIMEOUT_MS = 3 \* 60 \* 1000/);
  assert.match(edge,/expires_at:new Date\(Date\.now\(\)\+WALLET_TOPUP_TIMEOUT_MS\)/);
  assert.match(status,/Date\.now\(\)-createdAt>=WALLET_TOPUP_TIMEOUT_MS/);
  assert.match(status,/\/payments\/\"\+encodeURIComponent\(String\(initial\.provider_payment_id\)\)/);
  assert.match(status,/paymentStatus===\"succeeded\"\?\"payment\.succeeded\"/);
  assert.match(status,/paymentStatus===\"failed\"\?\"payment\.failed\"/);
  assert.match(status,/paymentStatus===\"expired\"\?\"payment\.expired\"/);
  assert.match(status,/buyer_wallet_topup_settle_with_receipt/);
  assert.match(status,/display_status:timedOutForDisplay\?\"failed\":latest\.status/);
  assert.match(status,/timeout_seconds:180/);
});

test("Kobara checks the merchant payment list before releasing a timed-out top-up after direct 404", () => {
  const readerStart=edge.indexOf("async function readKobaraWalletPayment");
  const readerEnd=edge.indexOf("async function walletTopupStatus",readerStart);
  const reader=edge.slice(readerStart,readerEnd);
  const statusStart=edge.indexOf("async function walletTopupStatus");
  const statusEnd=edge.indexOf("async function adPaymentCreate",statusStart);
  const status=edge.slice(statusStart,statusEnd);
  assert.ok(reader.includes('c.base+"/payments/"+encodeURIComponent(paymentId)'));
  assert.ok(reader.includes("direct.status!==404"));
  assert.ok(reader.includes('c.base+"/payments?limit=100"'));
  assert.ok(reader.includes("Array.isArray(raw?.data)"));
  assert.ok(reader.includes('String(item?.id??"")===paymentId'));
  assert.ok(reader.includes('state:"not_found"'));
  assert.ok(status.includes('providerRead.state==="not_found"'));
  assert.ok(status.includes('.update({status:"failed"})'));
  assert.ok(status.includes('.eq("provider_payment_id",String(initial.provider_payment_id))'));
  assert.ok(status.includes('.in("status",["created","pending","review"])'));
  assert.ok(status.includes('.is("paid_at",null)'));
  assert.ok(status.includes('.is("provider_event_id",null)'));
  assert.ok(status.includes("KOBARA_WALLET_TOPUP_PROVIDER_PAYMENT_NOT_FOUND_CLOSED"));
  assert.ok(!status.includes("response.status===404"));
});

test("Kobara sends enough gross withdrawal value to cover its 5% retention", () => {
  const start=edge.indexOf("async function walletWithdrawCreate");
  const end=edge.indexOf("async function readKobaraWalletPayment",start);
  const withdrawal=edge.slice(start,end);
  assert.ok(withdrawal.includes("Math.ceil(requestedAmountCents/0.95)"));
  assert.ok(withdrawal.includes("amount:Number((providerAmountCents/100).toFixed(2))"));
  assert.ok(withdrawal.includes("Kobara retient 5% du montant brut envoyé"));
  assert.ok(withdrawal.includes("p_amount_cents:amountCents"));
});

test("Kobara top-ups reject amounts above 75,000 GDS and surface the daily limit", () => {
  const start=edge.indexOf("async function walletTopupCreate");
  const end=edge.indexOf("async function readKobaraWalletPayment",start);
  const topup=edge.slice(start,end);
  assert.ok(topup.includes("amountCents>7500000"));
  assert.ok(topup.includes("100 à 75 000 GDS par opération"));
  assert.ok(topup.includes('^Limite atteinte\\s*:'));
  assert.ok(topup.includes('},429,req.headers.get("origin"))'));
});

test("Tranzak is paused for new operations while old payment statuses remain readable", () => {
  const start = tranzak.indexOf("async function activeConfig()");
  const end = tranzak.indexOf("async function userFrom", start);
  const activeConfig = tranzak.slice(start, end);
  assert.match(activeConfig, /data\.active !== true/);
  assert.match(tranzakPauseMigration, /active = false[\s\S]*where code = 'tranzak'/);
  assert.match(tranzak, /async function configForExisting\(env: Env\)/);
  const statusStart = tranzak.indexOf("async function topupStatus");
  const statusEnd = tranzak.indexOf("const TREASURY_API", statusStart);
  const legacyStatus = tranzak.slice(statusStart, statusEnd);
  assert.match(legacyStatus, /configForExisting\(/);
  assert.doesNotMatch(legacyStatus, /activeConfig\(\)/);
});

test("uncertain wallet top-ups remain recoverable until a signed provider event", () => {
  assert.ok(wallet.includes('.filter(x=>["created","pending","review"].includes(String(x.status)))'),
    "only active attempts block a new recharge");
  assert.ok(wallet.includes('st:timedOut||["failed","expired"].includes(x.status)?"ko"'),
    "failed or expired attempts remain visible as failed history");
  const statusStart=edge.indexOf("async function walletTopupStatus");
  const statusEnd=edge.indexOf("async function adPaymentCreate",statusStart);
  const status=edge.slice(statusStart,statusEnd);
  assert.doesNotMatch(status,/Date\.now\(\).*10\*60\*1000/);
  assert.match(status,/Pending\/review attempts[\s\S]*verified provider webhook/);
  assert.match(edge,/customer:\{name:replayName,email:replayAuth\.user\.email,phone:replayPhone\}/);
  assert.match(edge,/paymentResponseDetails\(raw,method\)/);
  assert.match(edge,/paymentResponseDetails\(replayRaw,method\)/);
  assert.match(edge,/provider_payment_id:paymentId/);
  assert.match(wallet,/id="pending-resume"/);
  assert.match(wallet,/topup_id:b\.topup_id/);
  assert.match(wallet,/topup_id:pending\.id/);
  assert.match(walletHtml,/buyer-wallet\.js\?v=20261231-wallet-fee-grid1/);
});
test("receipt and checkout modules are in the new PWA and Cloudflare Worker cache", () => {
  assert.match(sw, /valex-static-v124/);
  assert.match(sw, /\/checkout-payment-method\.js/);
  assert.match(sw, /\/payment-receipt\.js/);
  assert.match(worker, /valex-static-v124/);
  assert.match(worker, /checkout-payment-method\.js/);
});
