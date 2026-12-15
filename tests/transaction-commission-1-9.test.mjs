import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync(new URL("../supabase/migrations/20261215010000_valex_transaction_commission_1_9.sql", import.meta.url), "utf8");
const wallet = readFileSync(new URL("../site/buyer-wallet.js", import.meta.url), "utf8");

test("1.90% is configured independently for seller sales and recipient transfers", () => {
  assert.match(migration, /\('seller_sale_commission',[\s\S]*?190,'seller','product_subtotal',ARRAY\['sale'\]/);
  assert.match(migration, /\('recipient_transfer_commission',[\s\S]*?190,'recipient','transaction_amount',ARRAY\['internal_transfer'\]/);
});

test("internal transfers calculate the fee from the server-side fee configuration", () => {
  assert.match(migration, /fee_quote\('internal_transfer', p_gross_cents, false, false\)/);
  assert.match(migration, /recipient_commission_cents/);
  assert.match(migration, /commission bénéficiaire 1,90 % retenue/);
  assert.doesNotMatch(migration, /fee := round\(p_gross_cents \* 500/);
});

test("seller deliveries use 1.90%; VAlex-delivered orders retain the configured 25%", () => {
  assert.match(migration, /if r\.delivered_by='valex' then[\s\S]*?commission_cents[\s\S]*?else[\s\S]*?fee_quote\('sale',v_base,false,false\)/);
});

test("the transfer preview and history display 1.90% consistently", () => {
  assert.match(wallet, /Commission VAlex \(1,90 %\)/);
  assert.match(wallet, /fee=Math\.round\(a\*190\)\/10000/);
  assert.match(wallet, /Math\.round\(x\.amt\*0\.019\*100\)\/100/);
  assert.doesNotMatch(wallet, /Commission VAlex \(0,50 %\)/);
});

test("wallet top-ups and withdrawals keep their separate 5% fee", () => {
  assert.match(wallet, /const TOPUP_FEE_BPS=500/);
  assert.match(wallet, /Retenue VAlex \(5 %\)/);
  assert.match(migration, /valex_wallet_fee/);
  assert.match(migration, /v_global_bps - v_valex_bps - v_sale_bps - v_transfer_bps/);
});
