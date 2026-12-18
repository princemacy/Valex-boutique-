
alter table public.buyer_wallet_withdrawals
  add column if not exists provider_withdrawal_id text,
  add column if not exists provider_status text;

create or replace function public.buyer_wallet_withdraw_create(
  p_user uuid,
  p_key text,
  p_amount_cents bigint,
  p_method text,
  p_phone text,
  p_fee_cents bigint default 0
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  w public.buyer_wallets%rowtype;
  x public.buyer_wallet_withdrawals%rowtype;
  pending_id uuid;
  total bigint;
  newbal bigint;
  v_fee bigint;
begin
  if p_user is null or p_key is null or length(trim(p_key))<12 then
    raise exception 'Identifiant de demande invalide.';
  end if;
  if p_amount_cents is null or p_amount_cents<50000 or p_amount_cents>7500000 then
    raise exception 'Montant de retrait invalide. Limite : 500 à 75 000 HTG.';
  end if;
  if p_method not in ('moncash','natcash')
     or p_phone !~ '^[+]509[0-9]{8}$' then
    raise exception 'Moyen ou numéro de retrait invalide.';
  end if;

  select * into x
  from public.buyer_wallet_withdrawals
  where idempotency_key=p_key;
  if found then
    if x.user_id is distinct from p_user then
      raise exception 'Clé de demande déjà utilisée.';
    end if;
    return jsonb_build_object(
      'ok',true,'duplicate',true,'request_id',x.id,'reference',x.id::text,
      'status',x.status,'fee_cents',x.fee_cents,
      'provider_reference',x.provider_reference,
      'provider_withdrawal_id',x.provider_withdrawal_id,
      'provider_status',x.provider_status
    );
  end if;

  insert into public.buyer_wallets(user_id)
  values(p_user)
  on conflict(user_id) do nothing;

  select * into w
  from public.buyer_wallets
  where user_id=p_user
  for update;

  -- Recheck after locking the wallet so concurrent retries cannot create two requests.
  select * into x
  from public.buyer_wallet_withdrawals
  where idempotency_key=p_key;
  if found then
    if x.user_id is distinct from p_user then
      raise exception 'Clé de demande déjà utilisée.';
    end if;
    return jsonb_build_object(
      'ok',true,'duplicate',true,'request_id',x.id,'reference',x.id::text,
      'status',x.status,'fee_cents',x.fee_cents,
      'provider_reference',x.provider_reference,
      'provider_withdrawal_id',x.provider_withdrawal_id,
      'provider_status',x.provider_status
    );
  end if;

  select id into pending_id
  from public.buyer_wallet_withdrawals
  where user_id=p_user and status in ('requested','processing')
  order by created_at desc
  limit 1;

  if pending_id is not null then
    raise exception 'Une demande de retrait est déjà en cours. Attendez sa résolution avant d’en créer une autre.';
  end if;

  -- VAlex retains its existing 5% wallet withdrawal service fee.
  v_fee := round(p_amount_cents * 500 / 10000.0)::bigint;
  total := p_amount_cents + v_fee;

  if w.balance_cents<total then
    raise exception 'Solde VAlex insuffisant pour le retrait et les frais de service de 5 %%.';
  end if;

  newbal := w.balance_cents-total;
  update public.buyer_wallets
  set balance_cents=newbal,updated_at=now()
  where user_id=p_user;

  insert into public.buyer_wallet_transactions(
    user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,
    purpose,reference_id,provider,memo
  ) values (
    p_user,'buyer-withdrawal:'||p_key,'withdrawal',total,newbal,
    'wallet_withdrawal',p_key,p_method,
    'Demande de retrait portefeuille acheteur · frais VAlex 5 % inclus'
  );

  insert into public.buyer_wallet_withdrawals(
    user_id,idempotency_key,amount_cents,fee_cents,method,phone
  ) values (
    p_user,p_key,p_amount_cents,v_fee,p_method,p_phone
  ) returning * into x;

  return jsonb_build_object(
    'ok',true,'duplicate',false,'request_id',x.id,'reference',x.id::text,
    'status',x.status,'balance_cents',newbal,
    'amount_cents',p_amount_cents,'fee_cents',v_fee,'total_debited_cents',total
  );
end;
$$;

revoke all on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)
  from public,anon,authenticated;
grant execute on function public.buyer_wallet_withdraw_create(uuid,text,bigint,text,text,bigint)
  to service_role;

create or replace function public.buyer_wallet_withdraw_settle(
  p_id uuid,
  p_status text,
  p_provider_withdrawal_id text default null,
  p_provider_reference text default null,
  p_provider_status text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  w public.buyer_wallet_withdrawals%rowtype;
  v_refund_total bigint;
  v_balance bigint;
  v_refund_key text;
  v_note text := left(trim(coalesce(p_note,'')),500);
  v_provider_id text := nullif(left(trim(coalesce(p_provider_withdrawal_id,'')),120),'');
  v_provider_ref text := nullif(left(trim(coalesce(p_provider_reference,'')),120),'');
  v_provider_state text := nullif(left(trim(coalesce(p_provider_status,'')),80),'');
begin
  if p_id is null or p_status not in ('processing','paid','rejected') then
    raise exception 'Mise à jour de retrait invalide.';
  end if;

  select * into w
  from public.buyer_wallet_withdrawals
  where id=p_id
  for update;

  if not found then
    raise exception 'Demande de retrait introuvable.';
  end if;

  if w.status in ('paid','rejected','cancelled') then
    if w.status=p_status then
      return jsonb_build_object(
        'ok',true,'duplicate',true,'id',w.id,'status',w.status,
        'provider_reference',w.provider_reference
      );
    end if;
    raise exception 'Cette demande de retrait est déjà clôturée.';
  end if;

  if p_status='paid' and v_provider_id is null and v_provider_ref is null then
    raise exception 'Une référence du prestataire est obligatoire pour confirmer le paiement.';
  end if;

  if p_status='rejected' then
    v_refund_total := w.amount_cents + w.fee_cents;
    v_refund_key := 'buyer-withdrawal-refund:'||w.id::text;

    insert into public.buyer_wallets(user_id,currency,balance_cents)
    values(w.user_id,'HTG',0)
    on conflict(user_id) do nothing;

    select balance_cents into v_balance
    from public.buyer_wallets
    where user_id=w.user_id
    for update;

    -- Share the same refund key as the QG reconciliation function.
    -- The wallet credit and its ledger row are committed atomically.
    if not exists (
      select 1 from public.buyer_wallet_transactions
      where idempotency_key=v_refund_key
    ) then
      update public.buyer_wallets
      set balance_cents=balance_cents+v_refund_total,updated_at=now()
      where user_id=w.user_id
      returning balance_cents into v_balance;

      insert into public.buyer_wallet_transactions(
        user_id,idempotency_key,transaction_type,amount_cents,balance_after_cents,
        purpose,reference_id,provider,memo
      ) values (
        w.user_id,v_refund_key,'refund',v_refund_total,v_balance,
        'wallet_withdrawal_refund',w.id::text,w.method,
        coalesce(nullif(v_note,''),'Retrait refusé par le prestataire · restitution intégrale')
      );
    end if;
  end if;

  update public.buyer_wallet_withdrawals
  set status=p_status,
      provider_withdrawal_id=coalesce(v_provider_id,provider_withdrawal_id),
      provider_reference=coalesce(v_provider_ref,provider_reference),
      provider_status=coalesce(v_provider_state,provider_status),
      admin_note=coalesce(nullif(v_note,''),admin_note),
      paid_at=case when p_status='paid' then now() else null end,
      updated_at=now()
  where id=w.id;

  return jsonb_build_object(
    'ok',true,'duplicate',false,'id',w.id,'status',p_status,
    'refunded_cents',case when p_status='rejected' then v_refund_total else 0 end,
    'balance_cents',v_balance,
    'provider_reference',coalesce(v_provider_ref,w.provider_reference)
  );
end;
$$;

revoke all on function public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text)
  from public,anon,authenticated;
grant execute on function public.buyer_wallet_withdraw_settle(uuid,text,text,text,text,text)
  to service_role;
