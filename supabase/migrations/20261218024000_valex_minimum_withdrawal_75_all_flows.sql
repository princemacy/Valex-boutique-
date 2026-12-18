-- Align all seller/influencer commission withdrawals with the VALEX 75 GDS minimum.
ALTER TABLE public.withdrawal_requests
  DROP CONSTRAINT IF EXISTS withdrawal_requests_min_amount_check;
ALTER TABLE public.withdrawal_requests
  ADD CONSTRAINT withdrawal_requests_min_amount_check CHECK (amount_cents >= 7500);
CREATE OR REPLACE FUNCTION public.withdrawal_request(p_amount_cents bigint, p_provider text, p_destination text, p_idempotency_key text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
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
  v_commission public.influencer_commissions%rowtype;
  v_reserved bigint;
  v_available bigint;
  v_take bigint;
  v_remaining bigint;
begin
  if me is null then
    raise exception 'Connectez-vous pour demander un retrait.';
  end if;
  if not exists(select 1 from public.shops where owner_id=me)
     and not exists (
       select 1 from public.influencer_commissions
       where influencer_id=me and status in ('available','pending')
     ) then
    raise exception 'Un retrait est reserve aux vendeurs et aux influenceurs ayant gagne une commission.';
  end if;

  perform private.take_limit('withdrawal_request',3,interval '1 hour');
  if p_amount_cents is null or p_amount_cents < 7500 then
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
  from public.withdrawal_requests where idempotency_key=p_idempotency_key;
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

  -- Reserve influencer commissions used by this withdrawal, FIFO.
  v_remaining := p_amount_cents;
  for v_commission in
    select * from public.influencer_commissions
    where influencer_id=me and status='available' and ledger_tx_id is not null
    order by available_at,created_at
    for update
  loop
    exit when v_remaining<=0;
    select coalesce(sum(amount_cents),0) into v_reserved
    from public.influencer_commission_payout_allocations
    where commission_id=v_commission.id and status in ('reserved','paid');
    v_available := greatest(
      v_commission.amount_cents-v_commission.reversed_cents-
      v_commission.offset_cents-v_reserved,0
    );
    v_take := least(v_available,v_remaining);
    if v_take>0 then
      insert into public.influencer_commission_payout_allocations(
        withdrawal_id,commission_id,influencer_id,amount_cents
      ) values (v_id,v_commission.id,me,v_take);
      v_remaining := v_remaining-v_take;
    end if;
  end loop;

  return v_id;
end;
$function$;
