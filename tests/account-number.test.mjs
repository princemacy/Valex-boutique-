import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("VAlex uses a random seven-digit account number separate from identifier 487", () => {
  const migration = read("../supabase/migrations/20261217134000_valex_random_account_numbers.sql");
  assert.match(migration, /valex_identifier text NOT NULL DEFAULT '487'/i);
  assert.match(migration, /1000000 \+ floor\(random\(\) \* 9000000\)/i);
  assert.match(migration, /pg_advisory_xact_lock\(487, 1\)/i);
  assert.match(migration, /CHECK \(valex_number ~ '\^\[1-9\]\[0-9\]\{6\}\$'\)/i);
  assert.match(migration, /profiles_valex_number_key/i);
  assert.match(migration, /buyer_wallet_identities_valex_number_key/i);
  assert.match(migration, /'valex_identifier', current_identifier/i);
  assert.match(migration, /profiles_keep_valex_number_immutable/i);
  assert.match(migration, /ORDER BY created_at, id/i);
});

test("the wallet clearly separates identifier 487 and the account number", () => {
  const wallet = read("../site/buyer-wallet.js");
  const page = read("../site/buyer-wallet.html");
  assert.match(wallet, /rpc\("my_buyer_wallet_identity"\)/);
  assert.match(wallet, /identity\.data\?\.valex_identifier/);
  assert.match(wallet, /IDENTIFIANT VALEX/);
  assert.match(wallet, /NUMÉRO DE COMPTE/);
  assert.match(wallet, /esc\(S\.identifier/);
  assert.match(wallet, /esc\(S\.identity/);
  assert.ok(wallet.includes("/^[1-9][0-9]{6}$/"));
  assert.match(wallet, /placeholder="1234567 ou @nom"/);
  assert.ok(page.includes("buyer-wallet.js?v=20261217-account-number-random1"));
  assert.match(page, /\.identity-values\{/);
});

test("wallet transfers resolve recipients by the account number or username", () => {
  const originalMigration = read("../supabase/migrations/20261216005102_valex_account_number_487.sql");
  const wallet = read("../site/buyer-wallet.js");
  assert.match(originalMigration, /valex_number = recipient_key/i);
  assert.match(originalMigration, /lower\(username\) = lower\(regexp_replace\(recipient_key, '\^@', ''\)\)/i);
  assert.match(wallet, /Numéro VAlex ou nom d’utilisateur/);
  assert.match(wallet, /placeholder="1234567 ou @nom"/);
});

test("the embedded wallet and production smoke test use the new cache version", () => {
  const loader = read("../site/account-wallet.js");
  const page = read("../site/index.html");
  const smoke = read("../scripts/smoke-production.mjs");
  assert.ok(loader.includes("20261217-account-number-random1"));
  assert.ok(page.includes("account-wallet.js?v=20261217-account-number-random1"));
  assert.ok(smoke.includes("account-wallet.js?v=20261217-account-number-random1"));
});
