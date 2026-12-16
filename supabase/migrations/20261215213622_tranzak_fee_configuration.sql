-- Tranzak provider processing fees; keep values configurable in the QG.
insert into public.app_settings(key,value,updated_at) values
 ('tranzak_moncash_fee_bps','450',now()),
 ('tranzak_natcash_fee_bps','450',now()),
 ('tranzak_natcash_min_fee_cents','2000',now())
on conflict (key) do nothing;
