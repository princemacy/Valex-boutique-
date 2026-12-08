-- Persist the buyer's first withdrawal destination and support fee-bearing internal transfers.
create table if not exists public.buyer_wallet_payout_methods(
 user_id uuid primary key references auth.users(id) on delete cascade,
 method text not null check(method in ('moncash','natcash')),
 phone text not null check(phone ~ '^\\+509[0-9]{8}$'),
 created_at timestamptz not null default now()
);
alter table public.buyer_wallet_payout_methods enable row level security;
revoke all on public.buyer_wallet_payout_methods from anon,authenticated;
grant all on public.buyer_wallet_payout_methods to service_role;

create or replace function public.buyer_wallet_payout_get()
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare me uuid:=auth.uid(); p public.buyer_wallet_payout_methods%rowtype;
begin
 if me is null then raise exception 'Connectez-vous.'; end if;
 select * into p from public.buyer_wallet_payout_methods where user_id=me;
 if not found then return jsonb_build_object('configured',false); end if;
 return jsonb_build_object('configured',true,'method',p.method,'phone_masked','+509 ••••'||right(p.phone,4),'created_at',p.created_at);
end $$;
revoke all on function public.buyer_wallet_payout_get() from public,anon;
grant execute on function public.buyer_wallet_payout_get() to authenticated;

create or replace function public.buyer_wallet_payout_set(p_method text,p_phone text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare me uuid:=auth.uid(); p public.buyer_wallet_payout_methods%rowtype;
begin
 if me is null then raise exception 'Connectez-vous.'; end if;
 if p_method not in ('moncash','natcash') or p_phone !~ '^\\+509[0-9]{8}$' then raise exception 'Moyen ou numéro invalide.'; end if;
 insert into public.buyer_wallet_payout_methods(user_id,method,phone) values(me,p_method,p_phone)
 on conflict(user_id) do nothing;
 select * into p from public.buyer_wallet_payout_methods where user_id=me;
 if p.method<>p_method or p.phone<>p_phone then
   raise exception 'Un numéro de retrait est déjà enregistré pour ce compte. Contactez le support pour une modification sécurisée.';
 end if;
 return jsonb_build_object('configured',true,'method',p.method,'phone_masked','+509 ••••'||right(p.phone,4),'created_at',p.created_at);
end $$;
revoke all on function public.buyer_wallet_payout_set(text,text) from public,anon;
grant execute on function public.buyer_wallet_payout_set(text,text) to authenticated;

create table if not exists public.buyer_wallet_transfers(
 id uuid primary key default gen_random_uuid(),
 idempotency_key text not null unique,
 sender_id uuid not null references auth.users(id),
 recipient_id uuid not null references auth.users(id),
 gross_cents bigint not null check(gross_cents>0),
 fee_cents bigint not null check(fee_cents>=0),
 net_cents bigint not null check(net_cents>0),
 status text not null default 'completed' check(status in ('completed','reversed')),
 created_at timestamptz not null default now(),
 check(sender_id<>recipient_id),
 check(gross_cents=fee_cents+net_cents)
);
create index if not exists buyer_wallet_transfers_sender_created on public.buyer_wallet_transfers(sender_id,created_at desc);
create index if not exists buyer_wallet_transfers_recipient_created on public.buyer_wallet_transfers(recipient_id,created_at desc);
alter table public.buyer_wallet_transfers enable row level security;
create policy buyer_wallet_transfers_read_participant on public.buyer_wallet_transfers for select to authenticated using(auth.uid()=sender_id or auth.uid()=recipient_id);
grant select on public.buyer_wallet_transfers to authenticated;
revoke insert,update,delete on public.buyer_wallet_transfers from anon,authenticated;
grant all on public.buyer_wallet_transfers to service_role;

create table if not exists public.valex_internal_transfer_fees(
 transfer_id uuid primary key references public.buyer_wallet_transfers(id),
 fee_cents bigint not null check(fee_cents>=0),
 currency text not null default 'HTG' check(currency='HTG'),
 created_at timestamptz not null default now()
);
alter table public.valex_internal_transfer_fees enable row level security;
revoke all on public.valex_internal_transfer_fees from anon,authenticated;
grant all on public.valex_internal_transfer_fees to service_role;

alter table public.buyer_wallet_transactions drop constraint if exists buyer_wallet_transactions_transaction_type_check;
alter table public.buyer_wallet_transactions add constraint buyer_wallet_transactions_transaction_type_check
 check(transaction_type in ('topup','purchase','refund','adjustment','withdrawal','transfer_sent','transfer_received'));

create or replace function public.buyer_wallet_internal_transfer(p_sender uuid,p_recipient_username text,p_gross_cents bigint,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare sender uuid:=auth.uid(); recipient uuid; uname text; fee bigint; net bigint; sb bigint; rb bigint; tid uuid; existing public.buyer_wallet_transfers%rowtype;
begin
 if sender is null or p_sender is distinct from sender then raise exception 'Authentification invalide.'; end if;
 if p_gross_cents is null or p_gross_cents<100 or p_gross_cents>100000000 then raise exception 'Transfert autorisé de 1 à 1 000 000 HTG.'; end if;
 if p_idempotency_key is null or length(trim(p_idempotency_key))<12 then raise exception 'Référence de transfert invalide.'; end if;
 select * into existing from public.buyer_wallet_transfers where idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'transfer_id',existing.id,'gross_cents',existing.gross_cents,'fee_cents',existing.fee_cents,'net_cents',existing.net_cents); end if;
 select id,username into recipient,uname from public.profiles where lower(username)=lower(trim(p_recipient_username)) and coalesce(is_blocked,false)=false limit 1;
 if recipient is null then raise exception 'Compte destinataire introuvable ou indisponible.'; end if;
 if recipient=sender then raise exception 'Vous ne pouvez pas vous envoyer de l’argent à vous-même.'; end if;
 fee:=round(p_gross_cents*440/10000.0)::bigint; net:=p_gross_cents-fee;
 if net<=0 then raise exception 'Montant net invalide.'; end if;
 insert into public.buyer_wallets(user_id) values(sender),(recipient) on conflict(user_id) do nothing;
 perform 1 from public.buyer_wallets where user_id in (sender,recipient) order by user_id for update;
 select balance_cents into sb from public.buyer_wallets where user_id=sender;
 select balance_cents into rb from public.buyer_wallets where user_id=recipient;
 if sb<p_gross_cents then raise exception 'Solde insuffisant pour le transfert et la commission VAlex.'; end if;
 update public.buyer_wallets set balance_cents=balance_cents-p_gross_cents,updated_at=now() where user_id=sender;
 update public.buyer_wallets set balance_cents=balance_cents+net,updated_at=now() where user_id=recipient;
 insert into public.buyer_wallet_transfers(idempotency_key,sender_id,recipient_id,gross_cents,fee_cents,net_cents) values(p_idempotency_key,sender,recipient,p_gross_cents,fee,net) returning id into tid;
 insert into public.valex_internal_transfer_fees(transfer_id,fee_cents) values(tid,fee);
 insert into public.buyer_wallet_transactions(user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,purpose,reference_id,memo)
 values(sender,'wallet-transfer-out:'||tid::text,'transfer_sent',p_gross_cents,sb-p_gross_cents,'internal_transfer',tid::text,'Transfert interne VAlex · commission 4,4 % retenue'),
 (recipient,'wallet-transfer-in:'||tid::text,'transfer_received',net,rb+net,'internal_transfer',tid::text,'Transfert reçu via VAlex · montant net');
 return jsonb_build_object('ok',true,'duplicate',false,'transfer_id',tid,'gross_cents',p_gross_cents,'fee_cents',fee,'net_cents',net);
end $$;
revoke all on function public.buyer_wallet_internal_transfer(uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.buyer_wallet_internal_transfer(uuid,text,bigint,text) to service_role;
