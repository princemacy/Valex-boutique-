create or replace function public.ad_payment_prepare(
  p_user uuid,
  p_shop uuid,
  p_tier text,
  p_duration_hours integer,
  p_title text,
  p_image_path text,
  p_target_url text,
  p_method text,
  p_environment text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_owner uuid;
  v_active boolean;
  v_shop_status text;
  v_price bigint;
  v_campaign uuid;
  v_attempt public.ad_payment_attempts%rowtype;
begin
  if p_user is null or p_shop is null then raise exception 'Utilisateur ou boutique invalide.'; end if;
  if p_method not in ('moncash','natcash') then raise exception 'Moyen Tranzak invalide.'; end if;
  if p_environment not in ('live','test') then raise exception 'Environnement de paiement invalide.'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key))<12 then raise exception 'Clé de paiement invalide.'; end if;
  if p_title is null or length(trim(p_title))<3 then raise exception 'Titre de publicité requis.'; end if;
  if p_image_path is null or length(trim(p_image_path))<3 then raise exception 'Image de publicité requise.'; end if;

  perform pg_advisory_xact_lock(hashtextextended('ad-payment:'||trim(p_idempotency_key),0));

  select * into v_attempt from public.ad_payment_attempts where idempotency_key=trim(p_idempotency_key);
  if found then
    if v_attempt.user_id<>p_user or v_attempt.payment_method<>p_method or v_attempt.environment<>p_environment then
      raise exception 'Cette clé est déjà liée à une autre opération publicitaire.';
    end if;
    return jsonb_build_object('campaign_id',v_attempt.campaign_id,'attempt_id',v_attempt.id,
      'amount_cents',v_attempt.amount_cents,'status',v_attempt.status,'provider_payment_id',v_attempt.provider_payment_id,
      'provider_reference',v_attempt.provider_reference,'checkout_url',v_attempt.checkout_url,'reused',true);
  end if;

  select owner_id,is_active,status::text into v_owner,v_active,v_shop_status
  from public.shops where id=p_shop for update;
  if not found then raise exception 'Boutique introuvable.'; end if;
  if v_owner<>p_user then raise exception 'Accès refusé.'; end if;
  if not coalesce(v_active,false) or v_shop_status<>'approved' then
    raise exception 'La boutique doit être active et approuvée.';
  end if;

  v_price:=public.ad_price(p_tier,p_duration_hours);
  if v_price is null or v_price<=0 then raise exception 'Formule publicitaire invalide.'; end if;

  insert into public.ad_campaigns(
    shop_id,queue_seq,tier,duration_hours,price_cents,title,image_path,target_url,
    status,moderation_status,idempotency_key
  ) values (
    p_shop,nextval('public.ad_campaigns_queue_seq_seq'),p_tier,p_duration_hours,v_price,
    trim(p_title),nullif(trim(p_image_path),''),nullif(trim(p_target_url),''),
    'pending_payment','pending',trim(p_idempotency_key)
  ) returning id into v_campaign;

  insert into public.ad_payment_attempts(
    campaign_id,user_id,provider,checkout_method,payment_method,environment,amount_cents,
    status,idempotency_key,expires_at
  ) values (
    v_campaign,p_user,'tranzak','tranzak',p_method,p_environment,v_price,
    'created',trim(p_idempotency_key),now()+interval '20 minutes'
  ) returning * into v_attempt;

  return jsonb_build_object('campaign_id',v_campaign,'attempt_id',v_attempt.id,
    'amount_cents',v_price,'status',v_attempt.status,'reused',false);
end;
$$;

revoke all on function public.ad_payment_prepare(uuid,uuid,text,integer,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.ad_payment_prepare(uuid,uuid,text,integer,text,text,text,text,text,text) to service_role;
