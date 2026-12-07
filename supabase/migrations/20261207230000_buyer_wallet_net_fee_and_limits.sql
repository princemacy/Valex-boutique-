-- Correct buyer wallet recharge: user pays the entered amount; VAlex fee is deducted,
-- and only the net amount is credited. Legacy rows keep their historical credited amount.
alter table public.buyer_wallet_topups
  add column if not exists net_amount_cents bigint;
update public.buyer_wallet_topups
  set net_amount_cents=amount_cents
  where net_amount_cents is null;
alter table public.buyer_wallet_topups
  alter column net_amount_cents set not null;
alter table public.buyer_wallet_topups
  drop constraint if exists buyer_wallet_topups_amount_cents_check;
alter table public.buyer_wallet_topups
  add constraint buyer_wallet_topups_amount_cents_check
  check(amount_cents between 10000 and 100000000);
alter table public.buyer_wallet_topups
  add constraint buyer_wallet_topups_net_amount_check
  check(net_amount_cents between 1 and amount_cents);
create or replace function public.buyer_wallet_topup_settle(
 p_topup_id uuid,p_environment text,p_event_id text,p_event_type text,p_payment_id text,
 p_reference text,p_method text,p_amount_cents bigint,p_provider text default 'kobara'
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.buyer_wallet_topups%rowtype;
begin
 if p_provider<>'kobara' or p_event_id is null or length(trim(p_event_id))<4 then raise exception 'Événement de paiement invalide.'; end if;
 select * into t from public.buyer_wallet_topups where id=p_topup_id for update;
 if not found then raise exception 'Rechargement acheteur inconnu.'; end if;
 if t.environment<>p_environment or t.method<>p_method or
    (t.provider_payment_id is not null and t.provider_payment_id<>p_payment_id) then
   raise exception 'Le webhook ne correspond pas à la session.';
 end if;
 if t.status='paid' then return 'duplicate_paid'; end if;
 if t.status not in ('created','pending','review') then return t.status; end if;
 if p_event_type='payment.failed' then update public.buyer_wallet_topups set status='failed',provider_event_id=p_event_id where id=t.id; return 'failed'; end if;
 if p_event_type='payment.expired' then update public.buyer_wallet_topups set status='expired',provider_event_id=p_event_id where id=t.id; return 'expired'; end if;
 if p_event_type<>'payment.succeeded' or p_amount_cents<>t.charge_amount_cents then raise exception 'Événement ou montant de paiement invalide.'; end if;
 perform public.buyer_wallet_post(t.user_id,'kobara-topup:'||t.id::text,'topup',t.net_amount_cents,'wallet_funding',t.id::text,'kobara',p_event_id,'Recharge acheteur confirmée après retenue des frais VAlex');
 update public.buyer_wallet_topups set status='paid',provider_event_id=p_event_id,provider_reference=coalesce(provider_reference,p_reference),paid_at=now() where id=t.id;
 return 'paid';
end $$;
revoke all on function public.buyer_wallet_topup_settle(uuid,text,text,text,text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.buyer_wallet_topup_settle(uuid,text,text,text,text,text,text,bigint,text) to service_role;
