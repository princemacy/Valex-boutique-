create or replace function public.withdrawal_request(
  p_amount_cents bigint,
  p_provider text,
  p_destination text,
  p_idempotency_key text
)
returns uuid
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  me uuid := auth.uid();
  v_fee bigint;
  v_net bigint;
  v_existing uuid;
  v_id uuid;
  v_acct uuid;
  v_clear uuid;
  v_lines jsonb;
  v_rev uuid;
begin
  if me is null then
    raise exception 'Connectez-vous pour demander un retrait.';
  end if;
  if not exists(select 1 from public.shops where owner_id=me)
     and not exists (
       select 1 from public.influencer_commissions
       where influencer_id=me
         and status='available'
         and ledger_tx_id is not null
     ) then
    raise exception 'Un retrait est reserve aux vendeurs et aux influenceurs ayant une commission disponible.';
  end if;

  perform private.take_limit('withdrawal_request',3,interval '1 hour');
  if p_amount_cents is null or p_amount_cents < 1000 then
    raise exception 'Montant de retrait minimal : 10 GDS.';
  end if;
  if p_provider not in ('moncash','natcash') then
    raise exception 'Fournisseur de retrait inconnu.';
  end if;
  if p_destination is null or length(regexp_replace(p_destination,'\D','','g')) < 8 then
    raise exception 'Numero de retrait invalide.';
  end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 8 then
    raise exception 'Cle d''idempotence invalide.';
  end if;

  select id into v_existing
  from public.withdrawal_requests
  where idempotency_key=p_idempotency_key;
  if v_existing is not null then return v_existing; end if;

  v_fee := (public.fee_quote('withdrawal',p_amount_cents,false,false)->>'total_fee_cents')::bigint;
  v_net := greatest(p_amount_cents-v_fee,0);
  v_acct := public.wallet_account_for(me);
  v_clear := public.platform_account('withdrawal_clearing');

  v_lines := jsonb_build_array(
    jsonb_build_object('account_id',v_acct,'bucket','available','amount_cents',-p_amount_cents),
    jsonb_build_object('account_id',v_clear,'bucket','available','amount_cents',v_net),
    jsonb_build_object('account_id',public.platform_account('valex_revenue'),'bucket','available','amount_cents',v_fee)
  );

  v_rev := public.ledger_post(
    'withdrawal:'||p_idempotency_key,'withdrawal',p_amount_cents,v_lines,
    null,null,'Demande de retrait '||p_provider,me
  );

  insert into public.withdrawal_requests(
    user_id,amount_cents,fee_cents,net_cents,provider,
    destination_masked,idempotency_key
  ) values (
    me,p_amount_cents,v_fee,v_net,p_provider,
    '****'||right(regexp_replace(p_destination,'\D','','g'),4),
    p_idempotency_key
  ) returning id into v_id;

  return v_id;
end;
$$;
