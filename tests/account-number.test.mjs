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

test("the wallet displays the exact VAlex format +(487) followed by the account number", () => {
  const wallet = read("../site/buyer-wallet.js");
  const page = read("../site/buyer-wallet.html");
  assert.match(wallet, /rpc\("my_buyer_wallet_identity"\)/);
  assert.match(wallet, /identity\.data\?\.valex_identifier/);
  assert.match(wallet, /IDENTIFIANT VALEX/);
  assert.match(wallet, /\+\(\$\{esc\(S\.identifier\|\|"487"\)\}\) \$\{esc\(S\.identity\)\}/);
  assert.ok(wallet.includes("/^[1-9][0-9]{6}$/"));
  assert.match(wallet, /placeholder="\+\(487\) 1234567 ou @nom"/);
  assert.ok(page.includes("buyer-wallet.js?v=20261228-wallet-3-minute-timeout1"));
  assert.match(page, /\.identity-values\{/);
});

test("wallet transfers resolve recipients by the full +(487) number, seven-digit number, or username", () => {
  const displayMigration = read("../supabase/migrations/20261217150000_valex_identifier_display_format.sql");
  const wallet = read("../site/buyer-wallet.js");
  assert.ok(displayMigration.includes("^[+][(]487[)][[:space:]]*"));
  assert.ok(displayMigration.includes("account_number_key := regexp_replace"));
  assert.ok(displayMigration.includes("valex_number = account_number_key"));
  assert.ok(displayMigration.includes("lower(username) = lower(regexp_replace(recipient_key, '^@', ''))"));
  assert.match(wallet, /Numéro VAlex ou nom d’utilisateur/);
  assert.match(wallet, /placeholder="\+\(487\) 1234567 ou @nom"/);
});

test("profile and wallet-identity rows are constrained to the same VAlex identifier and number", () => {
  const migration = read("../supabase/migrations/20261217150000_valex_identifier_display_format.sql");
  assert.match(migration, /profiles_valex_identity_number_unique_idx/i);
  assert.match(migration, /buyer_wallet_identities_profile_identity_fk/i);
  assert.match(migration, /FOREIGN KEY \(user_id, valex_identifier, valex_number\)/i);
});

test("the embedded wallet and production smoke test use the new cache version", () => {
  const loader = read("../site/account-wallet.js");
  const page = read("../site/index.html");
  const smoke = read("../scripts/smoke-production.mjs");
  assert.ok(loader.includes("20261219-two-balances"));
  assert.ok(page.includes("account-wallet.js?v=20261219-two-balances"));
  assert.ok(smoke.includes("account-wallet.js?v=20261219-two-balances"));
});

test("an existing buyer opens a seller shop with the same VAlex account and no second profile", () => {
  const page = read("../site/index.html");
  const shopMigration = read("../supabase/migrations/20261217133000_allow_duplicate_shop_display_names_and_lock_slug_generation.sql");
  const identityMigration = read("../supabase/migrations/20261217134000_valex_random_account_numbers.sql");
  const displayMigration = read("../supabase/migrations/20261217150000_valex_identifier_display_format.sql");

  // The signed-in path skips the personal/account signup steps and reuses S.user.
  assert.match(page, /if\(S\.user\)wiz\.open\('shop-only'\); else wiz\.open\('seller'\)/);
  assert.match(page, /this\.role==='shop-only'\?\['boutique','fin'\]/);
  assert.match(page, /if\(this\.role==='shop-only'\|\|\(this\.role==='seller'&&S\.user\)\)this\.finish\(\)/);

  // Shop creation is scoped to the authenticated profile, never to a new client-supplied ID.
  assert.match(page, /sb\.rpc\('create_shop'/);
  assert.match(shopMigration, /me uuid := auth\.uid\(\)/i);
  assert.match(shopMigration, /insert into public\.shops\([\s\S]*?owner_id[\s\S]*?\) values \([\s\S]*?me,/i);
  assert.doesNotMatch(shopMigration, /insert into public\.profiles/i);
  assert.doesNotMatch(shopMigration, /update public\.profiles/i);

  // The same profile keeps its fixed 487 identifier and immutable seven-digit account suffix.
  assert.match(identityMigration, /NEW\.valex_identifier := '487'/i);
  assert.match(identityMigration, /NEW\.valex_number := public\.next_valex_account_number\(\)/i);
  assert.match(identityMigration, /Le numéro VAlex est permanent et ne peut pas être modifié|L’identifiant et le numéro VAlex sont permanents/i);
  assert.match(identityMigration, /profiles_valex_number_key/i);
  assert.match(displayMigration, /buyer_wallet_identities_profile_identity_fk/i);
});
