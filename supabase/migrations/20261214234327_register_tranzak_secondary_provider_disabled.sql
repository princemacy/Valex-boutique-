-- Register Tranzak as the secondary payment provider, but leave it disabled.
-- Payments cannot use this provider until the dedicated Tranzak Edge Function,
-- server-side verification and settlement routines are deployed and tested.
-- Existing Kobara rows keep provider='kobara' through the new default.

alter table public.checkout_groups
  drop constraint if exists checkout_groups_provider_check;

alter table public.checkout_groups
  add constraint checkout_groups_provider_check
  check (provider = any (array['kobara'::text, 'tranzak'::text]));

alter table public.buyer_wallet_topups
  add column if not exists provider text not null default 'kobara';

alter table public.buyer_wallet_topups
  drop constraint if exists buyer_wallet_topups_provider_check;

alter table public.buyer_wallet_topups
  add constraint buyer_wallet_topups_provider_check
  check (provider = any (array['kobara'::text, 'tranzak'::text]));

insert into public.payment_providers(code, name, mode, active)
select 'tranzak', 'Tranzak', 'test', false
where not exists (
  select 1 from public.payment_providers where code = 'tranzak'
);

insert into public.wallet_accounts(user_id, account_code, currency, available_cents, blocked_cents, allow_negative)
select null, 'tranzak_processing_fee', 'HTG', 0, 0, true
where not exists (
  select 1 from public.wallet_accounts where account_code = 'tranzak_processing_fee'
);
