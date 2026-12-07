-- Kobara webhook settlement for separate buyer-wallet funding.
create table if not exists public.buyer_wallet_topups (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 amount_cents bigint not null check(amount_cents between 50000 and 100000000),
 environment text not null check(environment in ('live','test')),
 method text not null check(method in ('moncash','natcash')),
 status text not null default 'created' check(status in ('created','pending','paid','failed','expired','review')),
 provider_payment_id text unique,
 provider_reference text,
 checkout_url text,
 provider_event_id text unique,
 expires_at timestamptz not null default now()+interval '20 minutes',
 created_at timestamptz not null default now(),
 paid_at timestamptz
);
create index if not exists buyer_wallet_topups_user_created_idx on public.buyer_wallet_topups(user_id,created_at desc);
alter table public.buyer_wallet_topups enable row level security;
drop policy if exists buyer_wallet_topups_read_own on public.buyer_wallet_topups;
create policy buyer_wallet_topups_read_own on public.buyer_wallet_topups for select to authenticated using(user_id=auth.uid());
revoke all on public.buyer_wallet_topups from anon,authenticated;
grant select on public.buyer_wallet_topups to authenticated;
create or replace function public.buyer_wallet_topup_settle(
 p_topup_id uuid,p_environment text,p_event_id text,p_event_type text,p_payment_id text,
 p_reference text,p_method text,p_amount_cents bigint,p_provider text default 'kobara'
) returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare t public.buyer_wallet_topups%rowtype;
begin
 if p_provider<>'kobara' or p_event_id is null or length(trim(p_event_id))<4 then raise exception 'Événement de paiement invalide.'; end if;
 select * into t from public.buyer_wallet_topups where id=p_topup_id for update;
 if not found then raise exception 'Rechargement acheteur inconnu.'; end if;
 if t.environment<>p_environment or t.method<>p_method or (t.provider_payment_id is not null and t.provider_payment_id<>p_payment_id) then raise exception 'Le webhook ne correspond pas à la session.'; end if;
 if t.status='paid' then return 'duplicate_paid'; end if;
 if t.status not in ('created','pending','review') then return t.status; end if;
 if p_event_type='payment.failed' then update public.buyer_wallet_topups set status='failed',provider_event_id=p_event_id where id=t.id; return 'failed'; end if;
 if p_event_type='payment.expired' then update public.buyer_wallet_topups set status='expired',provider_event_id=p_event_id where id=t.id; return 'expired'; end if;
 if p_event_type<>'payment.succeeded' or p_amount_cents<>t.amount_cents then raise exception 'Événement ou montant de recharge invalide.'; end if;
 perform public.buyer_wallet_post(t.user_id,'kobara-topup:'||t.id::text,'topup',t.amount_cents,'wallet_funding',t.id::text,'kobara',p_event_id,'Recharge acheteur confirmée');
 update public.buyer_wallet_topups set status='paid',provider_event_id=p_event_id,provider_reference=coalesce(provider_reference,p_reference),paid_at=now() where id=t.id;
 return 'paid';
end $$;
revoke all on function public.buyer_wallet_topup_settle(uuid,text,text,text,text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.buyer_wallet_topup_settle(uuid,text,text,text,text,text,text,bigint,text) to service_role;
