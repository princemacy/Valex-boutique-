import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../supabase/migrations/20261228055959_valex_payment_receipts_and_wallet_split.sql", import.meta.url),
  "utf8",
);
const receiptUi = await readFile(new URL("../site/payment-receipt.js", import.meta.url), "utf8");
const ordersModule = await readFile(new URL("../site/orders.js", import.meta.url), "utf8");
const serviceWorker = await readFile(new URL("../site/sw.js", import.meta.url), "utf8");
const appShell = await readFile(new URL("../site/index.html", import.meta.url), "utf8");

test("payment receipt is a private, server-owned immutable purchase snapshot", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS private\.wallet_payment_receipts/);
  assert.match(migration, /ALTER TABLE private\.wallet_payment_receipts ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE private\.wallet_payment_receipts FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /REVOKE ALL ON TABLE private\.wallet_payment_receipts FROM service_role/);
  assert.ok(migration.includes("REVOKE ALL ON SEQUENCE private.valex_wallet_payment_receipt_seq FROM PUBLIC, anon, authenticated, service_role;"));
  assert.match(migration, /UNIQUE \(buyer_id, idempotency_key\)/);
  assert.match(migration, /receipt_number text NOT NULL UNIQUE/);
  assert.match(migration, /details jsonb NOT NULL/);
  assert.match(migration, /ledger_transaction_ids uuid\[\]/);
});

test("existing wallet checkouts are backfilled as historical receipts without rewriting money", () => {
  assert.match(migration, /WHERE receipt_id IS NULL/);
  assert.match(migration, /result->>'ok' = 'true'/);
  assert.match(migration, /private\.wallet_receipt_orders\(v_order_ids, true\)/);
  assert.match(migration, /historical_snapshot', true/);
  assert.match(migration, /UPDATE public\.wallet_checkouts\s+SET receipt_id = v_receipt_id/);
  assert.match(migration, /UPDATE public\.orders\s+SET wallet_receipt_id = v_receipt_id/);
  assert.doesNotMatch(migration, /UPDATE public\.wallet_accounts\s+SET available_cents\s*=/i);
});

test("checkout balances the buyer debit against blocked seller net and blocked Valex fee", () => {
  assert.match(migration, /v_seller_net := o\.total_cents - v_platform_fee/i);
  assert.match(migration, /p_seller_net \+ p_platform_fee <> p_amount/);
  assert.match(migration, /'bucket', 'available', 'amount_cents', -p_amount/);
  assert.match(migration, /'bucket', 'blocked', 'amount_cents', p_seller_net/);
  assert.match(migration, /'bucket', 'blocked', 'amount_cents', p_platform_fee/);
  assert.match(migration, /'seller_blocked_cents'/);
  assert.match(migration, /'platform_fee_cents'/);
  assert.match(migration, /v_total <> v_seller_blocked_total \+ v_platform_fee_total/);
  assert.match(migration, /wallet_payment_receipt_get\(p_receipt_id uuid\)/);
});

test("the seller hold and Valex fee are released together only after confirmed reception", () => {
  const releaseStart = migration.indexOf("CREATE OR REPLACE FUNCTION private.wallet_release_hold");
  const refundStart = migration.indexOf("CREATE OR REPLACE FUNCTION private.wallet_refund_order", releaseStart);
  assert.ok(releaseStart >= 0 && refundStart > releaseStart);
  const release = migration.slice(releaseStart, refundStart);
  assert.match(release, /'blocked', 'amount_cents', -h\.amount_cents/);
  assert.match(release, /'available', 'amount_cents', h\.amount_cents/);
  assert.match(release, /'blocked', 'amount_cents', -v_platform_fee/);
  assert.match(release, /'available', 'amount_cents', v_platform_fee/);
  assert.match(release, /status = 'released'/);
});

test("a pre-release refund returns the full amount actually debited to the buyer", () => {
  const refundStart = migration.indexOf("CREATE OR REPLACE FUNCTION private.wallet_refund_order");
  const checkoutStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.wallet_checkout", refundStart);
  assert.ok(refundStart >= 0 && checkoutStart > refundStart);
  const refund = migration.slice(refundStart, checkoutStart);
  assert.match(refund, /v_buyer_paid := COALESCE\(h\.buyer_paid_cents, h\.amount_cents\)/);
  assert.match(refund, /v_buyer_paid <> h\.amount_cents \+ v_platform_fee/);
  assert.match(refund, /'bucket', 'available', 'amount_cents', v_buyer_paid/);
  assert.match(refund, /'bucket', 'blocked', 'amount_cents', -v_platform_fee/);
  assert.match(refund, /'order-refund:' \|\| p_order::text/);
  assert.match(refund, /status = 'refunded'/);
  assert.match(refund, /UPDATE private\.wallet_payment_receipts r[\s\S]*?'partially_refunded'[\s\S]*?'refunded'/);
});

test("multi-shop checkout returns one receipt reference and preserves a 24-hour seller acceptance deadline", () => {
  const checkoutStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.wallet_checkout");
  const receiptGetStart = migration.indexOf("CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_get", checkoutStart);
  assert.ok(checkoutStart >= 0 && receiptGetStart > checkoutStart);
  const checkout = migration.slice(checkoutStart, receiptGetStart);
  assert.match(checkout, /CREATE OR REPLACE FUNCTION public\.wallet_checkout/);
  assert.match(checkout, /wallet_receipt_id = v_receipt_id/);
  assert.match(checkout, /payment_status = 'received'/);
  assert.match(checkout, /fulfillment_state = 'paid'/);
  assert.match(checkout, /v_result := jsonb_build_object\([\s\S]*?'receipt_id', v_receipt_id/);
  assert.match(checkout, /'receipt_number', v_receipt_number/);
  assert.match(checkout, /accept_by/);
  assert.match(checkout, /balance_before_cents/);
  assert.match(checkout, /balance_after_cents/);
});

test("receipt snapshot preserves the exact paid_at and accept_by values set on the order", () => {
  const snapshotStart = migration.indexOf("CREATE OR REPLACE FUNCTION private.wallet_receipt_orders");
  const backfillStart = migration.indexOf("-- Conversion des anciens checkout", snapshotStart);
  assert.ok(snapshotStart >= 0 && backfillStart > snapshotStart);
  const snapshot = migration.slice(snapshotStart, backfillStart);
  assert.ok(snapshot.includes("'paid_at', CASE"));
  assert.ok(snapshot.includes("ELSE COALESCE(o.paid_at, now())"));
  assert.ok(snapshot.includes("'accept_by', CASE"));
  assert.ok(snapshot.includes("ELSE COALESCE(o.accept_by, COALESCE(o.paid_at, now()) + interval '24 hours')"));
});

test("receipt RPC checks ownership and returns refund state from the linked holds", () => {
  const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.wallet_payment_receipt_get");
  assert.ok(start >= 0);
  const receiptGet = migration.slice(start);
  assert.match(receiptGet, /auth\.uid\(\)/);
  assert.match(receiptGet, /r\.buyer_id <> me/);
  assert.match(receiptGet, /FROM public\.wallet_holds h\s+WHERE h\.receipt_id = r\.id/);
  assert.match(receiptGet, /'partially_refunded'/);
  assert.match(receiptGet, /'refunded_cents', v_refunded_cents/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.wallet_payment_receipt_get\(uuid\) TO authenticated/);
});

test("existing order module loads the receipt feature without rewriting the main HTML shell", () => {
  assert.match(ordersModule, /import "\.\/payment-receipt\.js\?v=20261231-receipt1";/);
  assert.match(receiptUi, /PENDING_RECEIPT_KEY/);
  assert.match(receiptUi, /captureWalletCheckoutReceipt/);
  assert.match(receiptUi, /wallet_checkout/);
  assert.match(receiptUi, /location\.hash = "#\/paiement-recu\//);
  assert.match(receiptUi, /wallet_receipt_id/);
  assert.match(receiptUi, /refreshBuyerOrderStates/);
});

test("main SPA router reserves the payment receipt route and avoids the checkout fallback", () => {
  assert.match(appShell, /sessionStorage\.getItem\("valex_pending_wallet_receipt"\)\) return/);
  assert.ok(appShell.includes('/^#\\/paiement-recu\\/[0-9a-f-]{36}$/i.test(routePath)'));
  assert.match(appShell, /if \(routePath === "#\/commandes"\)/);
});

test("receipt UI is sourced from the ownership-checked RPC and supports printable PDF", () => {
  assert.match(receiptUi, /wallet_payment_receipt_get/);
  assert.match(receiptUi, /p_receipt_id: receiptId/);
  assert.match(receiptUi, /window\.print\(\)/);
  assert.match(receiptUi, /Copier la référence/);
  assert.match(receiptUi, /Solde avant opération/);
  assert.match(receiptUi, /Solde après opération/);
  assert.match(receiptUi, /Répartition comptable/);
  assert.match(receiptUi, /Détail des commandes/);
  assert.match(receiptUi, /historical_snapshot/);
});

test("receipt module is included in the versioned offline shell cache", () => {
  assert.match(serviceWorker, /valex-static-v135/);
  assert.match(serviceWorker, /\/payment-receipt\.js\?v=20261231-receipt1/);
});
