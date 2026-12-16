import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("every VAlex profile receives a permanent +487 account number in the database", () => {
  const migration = read("../supabase/migrations/20261216005102_valex_account_number_487.sql");
  assert.match(migration, /CREATE SEQUENCE IF NOT EXISTS public\.valex_account_number_seq/i);
  assert.ok(migration.includes("RETURN '+487' || lpad(v_number::text, 7, '0')"));
  assert.match(migration, /profiles_assign_valex_number_before_insert/i);
  assert.match(migration, /BEFORE INSERT ON public\.profiles/i);
  assert.match(migration, /profiles_keep_valex_number_immutable/i);
  assert.match(migration, /profiles_valex_number_format_check/i);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS profiles_valex_number_key/i);
  assert.match(migration, /public\.my_buyer_wallet_identity\(\)/i);
});

test("buyer wallet shows its real account number beside the VAlex logo", () => {
  const wallet = read("../site/buyer-wallet.js");
  const page = read("../site/buyer-wallet.html");
  assert.match(wallet, /rpc\("my_buyer_wallet_identity"\)/);
  assert.match(wallet, /IDENTIFIANT VALEX/);
  assert.match(wallet, /esc\(S\.identity\)/);
  assert.ok(wallet.includes("/^\\+487[0-9]{7}$/"));
  assert.match(page, /buyer-wallet\.js\?v=20261216-account-number4871/);
  assert.match(page, /\.identity-mark\{/);
});

test("wallet transfers resolve recipients by +487 number or existing username", () => {
  const migration = read("../supabase/migrations/20261216005102_valex_account_number_487.sql");
  const wallet = read("../site/buyer-wallet.js");
  assert.match(migration, /valex_number = recipient_key/i);
  assert.match(migration, /lower\(username\) = lower\(regexp_replace\(recipient_key, '\^@', ''\)\)/i);
  assert.match(wallet, /Numéro VAlex ou nom d’utilisateur/);
  assert.match(wallet, /placeholder="\+4870000001 ou @nom"/);
  assert.match(wallet, /fee=Math\.round\(a\*500\)\/10000/);
});
