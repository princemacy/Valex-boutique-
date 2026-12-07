alter table public.buyer_wallet_transactions drop constraint if exists buyer_wallet_transactions_transaction_type_check;
alter table public.buyer_wallet_transactions add constraint buyer_wallet_transactions_transaction_type_check check (transaction_type = any (array['topup','purchase','refund','adjustment','withdrawal']::text[]));
create table if not exists public.buyer_wallet_withdrawals (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 idempotency_key text not null unique, amount_cents bigint not null check(amount_cents>=50000 and amount_cents<=100000000),
 fee_cents bigint not null default 0 check(fee_cents>=0), method text not null check(method in ('moncash','natcash')),
 phone text not null check(phone ~ '^\\+509[0-9]{8}$'), status text not null default 'requested' check(status in ('requested','processing','paid','rejected','cancelled')),
 provider_reference text, admin_note text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(), paid_at timestamptz
);
create index if not exists buyer_wallet_withdrawals_user_created on public.buyer_wallet_withdrawals(user_id,created_at desc);
alter table public.buyer_wallet_withdrawals enable row level security;
drop policy if exists "buyer reads own withdrawal requests" on public.buyer_wallet_withdrawals;
create policy "buyer reads own withdrawal requests" on public.buyer_wallet_withdrawals for select to authenticated using (auth.uid()=user_id);
revoke all on public.buyer_wallet_withdrawals from anon,authenticated;
grant select on public.buyer_wallet_withdrawals to authenticated; grant all on public.buyer_wallet_withdrawals to service_role;
create or replace function public.buyer_wallet_withdraw_create(p_user uuid,p_key text,p_amount_cents bigint,p_method text,p_phone text,p_fee_cents bigint default 0)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w public.buyer_wallets%rowtype; x public.buyer_wallet_withdrawals%rowtype; total bigint; newbal bigint;
begin
 if p_user is null or p_key is null or length(trim(p_key))<8 then raise exception 'Identifiant de demande invalide'; end if;
 if p_amount_cents is null or p_amount_cents<50000 or p_amount_cents>100000000 then raise exception 'Montant de retrait invalide'; end if;
 if p_method not in ('moncash','natcash') or p_phone !~ '^\\+509[0-9]{8}$' then raise exception 'Moyen ou numéro de retrait invalide'; end if;
 if p_fee_cents is null or p_fee_cents<0 or p_fee_cents>p_amount_cents/10 then raise exception 'Frais invalides'; end if;
 select * into x from public.buyer_wallet_withdrawals where idempotency_key=p_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'request_id',x.id,'reference',x.id::text,'status',x.status); end if;
 insert into public.buyer_wallets(user_id) values(p_user) on conflict(user_id) do nothing;
 select * into w from public.buyer_wallets where user_id=p_user for update; total:=p_amount_cents+p_fee_cents;
 if w.balance_cents<total then raise exception 'Solde acheteur insuffisant pour ce retrait et ses frais'; end if;
 newbal:=w.balance_cents-total; update public.buyer_wallets set balance_cents=newbal,updated_at=now() where user_id=p_user;
 insert into public.buyer_wallet_transactions(user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,purpose,reference_id,provider,memo)
 values(p_user,'buyer-withdrawal:'||p_key,'withdrawal',total,newbal,'wallet_withdrawal',p_key,p_method,'Demande de retrait portefeuille acheteur');
 insert into public.buyer_wallet_withdrawals(user_id,idempotency_key,amount_cents,fee_cents,method,phone) values(p_user,p_key,p_amount_cents,p_fee_cents,p_method,p_phone) returning * into x;
 return jsonb_build_object('ok',true,'duplicate',false,'request_id',x.id,'reference',x.id::text,'status',x.status,'balance_cents',newbal);
end $$;
revoke all on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint) from public,anon,authenticated;
grant execute on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint) to service_role;