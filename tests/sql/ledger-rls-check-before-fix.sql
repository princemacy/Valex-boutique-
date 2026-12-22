\set ON_ERROR_STOP on
SELECT set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false);
SET ROLE authenticated;
BEGIN;
SELECT public.wallet_test_purchase('wallet-ledger-rls-before-fix',5000);
COMMIT;
