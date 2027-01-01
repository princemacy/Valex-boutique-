import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const sql = read("supabase/migrations/20270101030000_money_proof_and_receipt_attempts.sql");

test("retrait et transfert exigent une preuve dans la base", () => {
  for (const t of ["buyer_wallet_withdrawals", "withdrawal_requests", "buyer_wallet_transfers"])
    assert.match(sql, new RegExp("create trigger require_wallet_proof before insert on public\\." + t));
  assert.match(sql, /interval '2 minutes'/);
  assert.match(sql, /revoke all on function private\.wallet_secret_check\(uuid, text\) from public, anon, authenticated/);
});

test("un mauvais code de réception reste compté", () => {
  const branch = sql.slice(sql.indexOf("INSERT INTO private.receipt_code_attempts"), sql.indexOf("RETURN 'code_incorrect'"));
  assert.ok(branch.length > 100);
  assert.doesNotMatch(branch, /RAISE EXCEPTION/i);
  const page = read("site/index.html");
  assert.equal(page.split("receiptKeyMessage(error,orderReply)").length - 1, 3);
});

test("les écrans demandent la preuve avant d'envoyer", () => {
  const wallet = read("site/buyer-wallet.js");
  assert.ok(wallet.indexOf("proveOperation('withdrawal',a*100)") < wallet.indexOf("call('/withdrawals'"));
  assert.ok(wallet.indexOf("await proveOperation('transfer'") < wallet.indexOf("await call('/transfer'"));
  const influencer = read("site/influencer-program.js");
  assert.ok(influencer.indexOf('rpc("wallet_proof_create"') < influencer.indexOf('rpc("withdrawal_request"'));
});
