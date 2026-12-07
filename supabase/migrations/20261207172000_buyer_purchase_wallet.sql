-- Independent cash balance for buyers. Seller proceeds remain in wallet_accounts.
create table if not exists public.buyer_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  currency text not null default 'HTG' check(currency='HTG'),
  balance_cents bigint not null default 0 check(balance_cents>=0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.buyer_wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  idempotency_key text not null unique,
  transaction_type text not null check(transaction_type in ('topup','purchase','refund','adjustment')),
  amount_cents bigint not null check(amount_cents>0),
  balance_after_cents bigint not null check(balance_after_cents>=0),
  status text not null default 'posted' check(status in ('pending','posted','failed','reversed')),
  purpose text not null,
  reference_id text,
  provider text,
  provider_event_id text unique,
  memo text,
  created_at timestamptz not null default now()
);
create index if not exists buyer_wallet_tx_user_created_idx on public.buyer_wallet_transactions(user_id,created_at desc);
alter table public.buyer_wallets enable row level security;
alter table public.buyer_wallet_transactions enable row level security;
drop policy if exists buyer_wallet_read_own on public.buyer_wallets;
create policy buyer_wallet_read_own on public.buyer_wallets for select to authenticated using(user_id=auth.uid());
drop policy if exists buyer_wallet_transactions_read_own on public.buyer_wallet_transactions;
create policy buyer_wallet_transactions_read_own on public.buyer_wallet_transactions for select to authenticated using(user_id=auth.uid());
revoke all on public.buyer_wallets from anon, authenticated;
grant select on public.buyer_wallets to authenticated;
revoke all on public.buyer_wallet_transactions from anon, authenticated;
grant select on public.buyer_wallet_transactions to authenticated;
create or replace function public.my_buyer_wallet()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare me uuid:=auth.uid(); b public.buyer_wallets%rowtype;
begin
 if me is null then raise exception 'Connectez-vous.'; end if;
 select * into b from public.buyer_wallets where user_id=me;
 return jsonb_build_object('currency','HTG','balance_cents',coalesce(b.balance_cents,0),'balance_gds',coalesce(b.balance_cents,0)::numeric/100);
end $$;
revoke all on function public.my_buyer_wallet() from public, anon;
grant execute on function public.my_buyer_wallet() to authenticated;
create or replace function public.buyer_wallet_post(
 p_user uuid,p_key text,p_type text,p_amount_cents bigint,p_purpose text,
 p_reference_id text default null,p_provider text default null,p_provider_event_id text default null,p_memo text default null
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.buyer_wallets%rowtype; old public.buyer_wallet_transactions%rowtype; newbal bigint;
begin
 if p_user is null or p_key is null or length(trim(p_key))<8 or p_amount_cents is null or p_amount_cents<=0 then raise exception 'Paramètres transaction invalides.'; end if;
 if p_type not in ('topup','purchase','refund','adjustment') then raise exception 'Type transaction invalide.'; end if;
 if p_type='topup' and (p_provider is distinct from 'kobara' or p_provider_event_id is null) then raise exception 'Rechargement doit être confirmé par le prestataire.'; end if;
 select * into old from public.buyer_wallet_transactions where idempotency_key=p_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'balance_cents',old.balance_after_cents); end if;
 insert into public.buyer_wallets(user_id) values(p_user) on conflict(user_id) do nothing;
 select * into w from public.buyer_wallets where user_id=p_user for update;
 if p_type='purchase' then
   if w.balance_cents<p_amount_cents then raise exception 'Solde du portefeuille acheteur insuffisant.'; end if;
   newbal:=w.balance_cents-p_amount_cents;
 else newbal:=w.balance_cents+p_amount_cents;
 end if;
 update public.buyer_wallets set balance_cents=newbal,updated_at=now() where user_id=p_user;
 insert into public.buyer_wallet_transactions(user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,purpose,reference_id,provider,provider_event_id,memo)
 values(p_user,p_key,p_type,p_amount_cents,newbal,p_purpose,p_reference_id,p_provider,p_provider_event_id,p_memo);
 return jsonb_build_object('ok',true,'duplicate',false,'balance_cents',newbal);
end $$;
revoke all on function public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.buyer_wallet_post(uuid,text,text,bigint,text,text,text,text,text) to service_role;
