import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const edge = await readFile(new URL("../supabase/functions/valex-kobara/index.ts", import.meta.url), "utf8");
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

test("new VAlex wallet top-ups use card checkout only; old MonCash/NatCash webhooks remain supported", () => {
  const start = edge.indexOf("async function walletTopupCreate");
  const end = edge.indexOf("async function walletTopupStatus", start);
  const create = edge.slice(start, end);
  assert.match(create, /method=String\(b\.method\?\?\"card\"\)/);
  assert.match(create, /if\(method!==\"card\"\)/);
  assert.match(create, /kobara_card_enabled/);
  assert.match(create, /payment_methods:\[\"card\"\]/);
  assert.match(edge, /buyer_wallet_topup_settle_with_receipt/);
  assert.match(edge, /buyer_wallet_topup_settle_card/);
  assert.match(edge, /rawProvider\.startsWith\(\"moncash\"\)/);
  assert.match(edge, /rawProvider\.startsWith\(\"natcash\"\)/);
});

test("buyer wallet displays Mastercard for top-ups and keeps NatCash/MonCash for withdrawals", () => {
  assert.match(wallet, /card:'Carte bancaire'/);
  assert.match(wallet, /method=m==='out'&&S\.payout\?S\.payout\.method:'card'/);
  assert.match(wallet, /data-m=\"moncash\"[^>]*\$\{isIn\?'hidden'/);
  assert.match(wallet, /data-m=\"natcash\"[^>]*\$\{isIn\?'hidden'/);
  assert.match(wallet, /data-m=\"card\"/);
  assert.match(wallet, /method!==\"card\"/);
  assert.match(wallet, /kobaraCardAvailable/);
  assert.match(wallet, /openKobaraCardModal/);
  assert.match(wallet, /const methods=await instance\.paymentMethods\.list\(\)/);
  assert.match(wallet, /method\.id==="card"/);
  assert.match(wallet, /cardMethod\.options\.includes\("card"\)/);
  assert.match(wallet, /await instance\.payments\.start\(\{method:cardMethod\.id\}\)/);
  assert.match(walletHtml, /buyer-wallet\.js\?v=20261228-card-activation-guard1/);
});

test("card top-up is not enabled until Kobara merchant authorization exists", () => {
  assert.match(edge, /kobara_card_enabled/);
  assert.match(edge, /cardFlag\?\.value!==\"on\"/);
  assert.match(migration, /VALUES \('kobara_card_enabled','off'\)/);
  assert.match(wallet, /Carte bancaire · activation Kobara requise/);
  assert.match(wallet, /const cardActivationRequired=isIn&&kobaraAvailable&&!kobaraCardAvailable/);
  assert.match(wallet, /id="card-gate" role="status" aria-live="polite"/);
  assert.match(wallet, /disabled aria-disabled="true"/);
  assert.match(wallet, /Activation marchande requise/);
  assert.match(walletHtml, /buyer-wallet\.js\?v=20261228-card-activation-guard1/);
});

test("signed card settlement verifies quote, currency, exchange rate, processor fee and credits only net HTG", () => {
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

test("failed wallet top-ups remain historical and do not block the next recharge", () => {
  assert.ok(wallet.includes('.filter(x=>["created","pending","review"].includes(String(x.status)))'),
    "only created, pending and review attempts block a new recharge");
  assert.ok(wallet.includes('st:["failed","expired"].includes(x.status)?"ko"'),
    "failed or expired attempts remain visible as failed history, not pending");
  assert.match(edge, /const timedOut=Number\.isFinite\(createdAt\)&&Date\.now\(\)-createdAt>=10\*60\*1000/);
});

test("receipt and checkout modules are in the new PWA and Cloudflare Worker cache", () => {
  assert.match(sw, /valex-static-v116/);
  assert.match(sw, /\/checkout-payment-method\.js/);
  assert.match(sw, /\/payment-receipt\.js/);
  assert.match(worker, /valex-static-v116/);
  assert.match(worker, /checkout-payment-method\.js/);
});
