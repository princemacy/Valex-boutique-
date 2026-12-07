-- VAlex: a challenge may only reference a real published product from the
-- seller's active, approved, non-demo shop. Enforced by SECURITY DEFINER RPCs.

create or replace function public.challenge_create(
  p_shop uuid,
  p_title text,
  p_brief text,
  p_reward_cents bigint,
  p_max_creators integer,
  p_min_views integer,
  p_target_views integer,
  p_deadline timestamptz,
  p_product uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Connexion requise.'; end if;
  if not exists (
    select 1 from public.shops s
    where s.id = p_shop and s.owner_id = auth.uid()
      and s.status = 'approved' and s.is_active and not s.is_demo
  ) then
    raise exception 'La boutique doit vous appartenir et être approuvée, active et non démo.';
  end if;
  if p_product is not null and not exists (
    select 1 from public.products p
    where p.id = p_product and p.shop_id = p_shop
      and p.status = 'published' and not p.is_demo
  ) then
    raise exception 'Le produit doit être publié et appartenir à cette boutique.';
  end if;
  if p_deadline < now() + interval '3 days' then
    raise exception 'La date limite doit être dans au moins 3 jours.';
  end if;
  insert into public.influencer_challenges
    (shop_id,seller_id,title,brief,product_id,reward_cents,max_creators,min_views,target_views,deadline_at)
  values
    (p_shop,auth.uid(),p_title,p_brief,p_product,p_reward_cents,p_max_creators,p_min_views,p_target_views,p_deadline)
  returning id into v_id;
  insert into public.challenge_audit(challenge_id,actor,action)
  values(v_id,auth.uid(),'created');
  return v_id;
end;
$$;

create or replace function public.challenge_publish(p_challenge uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare c public.influencer_challenges; v_fee bigint; v_total bigint;
begin
  select * into c from public.influencer_challenges where id=p_challenge for update;
  if not found or c.seller_id <> auth.uid() then raise exception 'Défi introuvable.'; end if;
  if c.status <> 'draft' then raise exception 'Ce défi est déjà publié ou clos.'; end if;
  if not exists (
    select 1 from public.shops s
    where s.id=c.shop_id and s.owner_id=auth.uid()
      and s.status='approved' and s.is_active and not s.is_demo
  ) then
    raise exception 'La boutique doit rester approuvée et active pour publier un défi.';
  end if;
  if c.product_id is not null and not exists (
    select 1 from public.products p
    where p.id=c.product_id and p.shop_id=c.shop_id
      and p.status='published' and not p.is_demo
  ) then
    raise exception 'Le produit lié n’est plus publié ou disponible.';
  end if;
  if c.deadline_at < now()+interval '1 day' then raise exception 'La date limite est trop proche.'; end if;
  v_fee := (c.reward_cents*c.fee_bps)/10000;
  v_total := (c.reward_cents+v_fee)*c.max_creators;
  perform public.wallet_move(c.seller_id,v_total,'available','blocked','challenge:reserve:'||c.id,null,'Défi influenceur : budget réservé');
  update public.influencer_challenges set status='open',reserved_cents=v_total,published_at=now() where id=c.id;
  insert into public.challenge_audit(challenge_id,actor,action,detail)
  values(c.id,auth.uid(),'published',jsonb_build_object('reserved_cents',v_total,'fee_cents_per_creator',v_fee));
  return jsonb_build_object('reserved_cents',v_total,'fee_cents_per_creator',v_fee);
end;
$$;
