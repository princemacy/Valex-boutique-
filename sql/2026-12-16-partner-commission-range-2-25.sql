-- VAlex: negotiated seller/partner commissions may be agreed from 2% to 25%.
-- Basis points: 200 = 2%; 2500 = 25%. Existing fixed 5% influencer attribution
-- and the separate 5% public/private mission fee are intentionally unchanged.

alter table private.seller_partner_requests
  drop constraint if exists seller_partner_requests_requested_commission_rate_bps_check;
alter table private.seller_partner_requests
  add constraint seller_partner_requests_requested_commission_rate_bps_check
  check (requested_commission_rate_bps between 200 and 2500);

alter table private.seller_partner_requests
  drop constraint if exists seller_partner_requests_counter_commission_rate_bps_check;
alter table private.seller_partner_requests
  add constraint seller_partner_requests_counter_commission_rate_bps_check
  check (counter_commission_rate_bps is null or counter_commission_rate_bps between 200 and 2500);

alter table private.seller_partner_requests
  drop constraint if exists seller_partner_requests_final_commission_rate_bps_check;
alter table private.seller_partner_requests
  add constraint seller_partner_requests_final_commission_rate_bps_check
  check (final_commission_rate_bps is null or final_commission_rate_bps between 200 and 2500);

alter table public.seller_partner_agreements
  drop constraint if exists seller_partner_agreements_commission_rate_bps_check;
alter table public.seller_partner_agreements
  add constraint seller_partner_agreements_commission_rate_bps_check
  check (commission_rate_bps between 200 and 2500);

alter table private.seller_partner_negotiation_events
  drop constraint if exists seller_partner_negotiation_events_commission_rate_bps_check;
alter table private.seller_partner_negotiation_events
  add constraint seller_partner_negotiation_events_commission_rate_bps_check
  check (commission_rate_bps is null or commission_rate_bps between 200 and 2500);

create or replace function private.seller_partner_finalize_request(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
  v_shop public.shops%rowtype;
  v_rate integer;
  v_event text;
  v_other uuid;
  v_agreement uuid;
  v_launch timestamptz;
  v_commission_start timestamptz;
  v_commission_end timestamptz;
  v_email_confirmed boolean;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  select * into v_request from private.seller_partner_requests where id = p_request_id for update;
  if v_request.id is null then raise exception 'Demande de partenariat introuvable.'; end if;
  if v_user not in (v_request.seller_id, v_request.requester_id) then
    raise exception 'Vous ne pouvez pas accepter cette proposition.';
  end if;
  if v_request.status = 'accepted' and v_request.agreement_id is not null then
    return v_request.agreement_id;
  end if;
  if v_request.expires_at <= now() then
    update private.seller_partner_requests set status = 'expired', decided_at = now(), updated_at = now()
    where id = v_request.id;
    raise exception 'Cette demande a expiré.';
  end if;

  if v_user = v_request.seller_id and v_request.status = 'pending' then
    v_rate := v_request.requested_commission_rate_bps;
    v_event := 'proposal_accepted';
    v_other := v_request.requester_id;
  elsif v_user = v_request.requester_id and v_request.status = 'countered'
        and v_request.counter_commission_rate_bps is not null then
    v_rate := v_request.counter_commission_rate_bps;
    v_event := 'counter_accepted';
    v_other := v_request.seller_id;
  else
    raise exception 'Cette proposition ne peut plus être acceptée dans son état actuel.';
  end if;

  if v_rate is null or v_rate < 200 or v_rate > 2500 then
    raise exception 'Le taux enregistré doit être compris entre 2 et 25 %%.';
  end if;

  select * into v_shop from public.shops
  where id = v_request.shop_id and owner_id = v_request.seller_id
  for update;
  if v_shop.id is null or not v_shop.is_active or v_shop.status::text <> 'approved' or v_shop.is_demo then
    raise exception 'Cette boutique n’est plus éligible aux nouveaux partenariats.';
  end if;

  select (u.email_confirmed_at is not null) into v_email_confirmed
  from auth.users u join public.profiles p on p.id = u.id and p.is_blocked = false
  where u.id = v_request.requester_id;
  if not coalesce(v_email_confirmed, false) then
    raise exception 'Le partenaire doit conserver une adresse e-mail VAlex confirmée et un compte en règle.';
  end if;

  update public.seller_partner_agreements
  set status = 'expired', updated_at = now()
  where shop_id = v_request.shop_id and partner_id = v_request.requester_id
    and status = 'active' and ends_at <= now();
  if exists (
    select 1 from public.seller_partner_agreements a
    where a.shop_id = v_request.shop_id and a.partner_id = v_request.requester_id
      and a.status = 'active' and a.ends_at > now()
  ) then raise exception 'Un partenariat actif existe déjà pour ce compte et cette boutique.'; end if;

  v_launch := v_shop.launched_at;
  if v_launch is not null and v_launch + interval '12 months' <= now() then
    raise exception 'La période de commission de 12 mois de cette boutique est terminée.';
  end if;
  if v_launch is not null then
    v_commission_start := greatest(now(), v_launch);
    v_commission_end := v_launch + interval '12 months';
  else
    v_commission_start := null;
    v_commission_end := null;
  end if;

  insert into public.seller_partner_agreements(
    shop_id, seller_id, partner_id, contract_version, commission_rate_bps,
    term_days, status, permissions, accepted_terms, accepted_at, starts_at, ends_at,
    commission_launch_at, commission_starts_at, commission_ends_at
  ) values (
    v_request.shop_id, v_request.seller_id, v_request.requester_id,
    'VALEX-PARTNER-NEGOTIATION-2.1', v_rate, 365, 'active', '{}'::text[],
    true, now(), now(), now() + interval '365 days',
    v_launch, v_commission_start, v_commission_end
  )
  returning id into v_agreement;

  update private.seller_partner_requests
  set status = 'accepted', final_commission_rate_bps = v_rate,
      agreement_id = v_agreement, responded_at = now(), decided_at = now(), updated_at = now()
  where id = v_request.id;

  insert into private.seller_partner_negotiation_events(
    request_id, actor_id, event_type, commission_rate_bps, message
  ) values (
    v_request.id, v_user, v_event, v_rate,
    case when v_event = 'proposal_accepted'
      then 'Le vendeur a accepté le taux proposé.'
      else 'Le partenaire a accepté la contre-proposition du vendeur.' end
  );

  perform public.notify_user(
    v_other, 'influencer_partnership_accepted', 'Partenariat accepté',
    'Le partenariat avec « ' || v_shop.name || ' » est confirmé à ' ||
      to_char(v_rate::numeric / 100, 'FM990D00') || '%. Les autorisations de boutique restent à définir séparément.',
    'partner-accepted:' || v_request.id::text,
    jsonb_build_object('request_id', v_request.id, 'agreement_id', v_agreement,
      'shop_id', v_request.shop_id, 'commission_rate_bps', v_rate,
      'url', '/#/espace-partenaires/contracts')
  );
  return v_agreement;
end;
$function$;

revoke all on function private.seller_partner_finalize_request(uuid) from public,anon,authenticated;

create or replace function public.seller_partner_request_create(
  p_shop_id uuid, p_commission_rate_bps integer, p_terms_accepted boolean
)
returns uuid
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := (select auth.uid());
  v_seller uuid;
  v_shop_name text;
  v_rate integer := p_commission_rate_bps;
  v_id uuid;
  v_email_confirmed boolean;
  v_display_name text;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if v_rate is null or v_rate < 200 or v_rate > 2500 then
    raise exception 'La commission demandée doit être comprise entre 2 et 25 %%.'; 
  end if;
  if p_terms_accepted is distinct from true then
    raise exception 'Confirmez les règles du partenariat avant d’envoyer la demande.';
  end if;

  select (u.email_confirmed_at is not null) into v_email_confirmed
  from auth.users u where u.id = v_user;
  if not coalesce(v_email_confirmed,false) then
    raise exception 'Confirmez votre adresse e-mail VAlex.';
  end if;

  perform private.take_limit('seller_partner_request_create', 5, interval '1 hour');

  select s.owner_id, s.name into v_seller, v_shop_name
  from public.shops s
  join private.seller_partner_directory_settings d on d.user_id = s.owner_id and d.is_visible = true
  join public.profiles p on p.id = s.owner_id and p.is_blocked = false
  where s.id = p_shop_id and s.is_active = true and s.status::text = 'approved' and s.is_demo = false
  for update of s;

  if v_seller is null then raise exception 'Cette boutique n’accepte pas de demandes depuis l’annuaire.'; end if;
  if v_seller = v_user then raise exception 'Vous ne pouvez pas demander à rejoindre votre propre boutique.'; end if;
  if exists (
    select 1 from public.seller_partner_agreements a
    where a.shop_id = p_shop_id and a.partner_id = v_user and a.status = 'active' and a.ends_at > now()
  ) then raise exception 'Vous êtes déjà partenaire actif de cette boutique.'; end if;

  update private.seller_partner_requests
  set status = 'expired', updated_at = now()
  where shop_id = p_shop_id and requester_id = v_user
    and status in ('pending','countered') and expires_at <= now();

  if exists (
    select 1 from private.seller_partner_requests r
    where r.shop_id = p_shop_id and r.requester_id = v_user
      and r.status in ('pending','countered') and r.expires_at > now()
  ) then raise exception 'Une demande ou une contre-proposition est déjà en cours pour cette boutique.'; end if;

  select nullif(trim(concat_ws(' ', p.first_name, p.last_name)), '')
  into v_display_name from public.profiles p where p.id = v_user;

  insert into private.seller_partner_requests(
    shop_id, seller_id, requester_id, requested_commission_rate_bps,
    requester_terms_version, requester_terms_accepted_at
  )
  values (p_shop_id, v_seller, v_user, v_rate, 'VALEX-PARTNER-NEGOTIATION-2.1', now())
  returning id into v_id;

  insert into private.seller_partner_negotiation_events(
    request_id, actor_id, event_type, commission_rate_bps, message
  ) values (v_id, v_user, 'proposal_created', v_rate, 'Proposition initiale envoyée par le partenaire.');

  perform public.notify_user(
    v_seller, 'influencer_partnership_request', 'Nouvelle demande de partenariat',
    coalesce(v_display_name, 'Un partenaire VAlex') || ' propose ' ||
      to_char(v_rate::numeric / 100, 'FM990D00') || '% pour la boutique « ' ||
      coalesce(v_shop_name, 'VAlex') || ' ».',
    'partner-request:' || v_id::text,
    jsonb_build_object('request_id', v_id, 'shop_id', p_shop_id, 'commission_rate_bps', v_rate,
      'url', '/#/espace-partenaires/gestion/requests')
  );
  return v_id;
end;
$function$;

create or replace function public.seller_partner_request_counter(
  p_request_id uuid, p_counter_rate_bps integer, p_note text default null::text
)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'private', 'pg_temp'
as $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
  v_shop_name text;
  v_note text := nullif(left(trim(coalesce(p_note,'')), 400), '');
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if p_counter_rate_bps is null or p_counter_rate_bps < 200 or p_counter_rate_bps > 2500 then
    raise exception 'La contre-proposition doit être comprise entre 2 et 25 %%.'; 
  end if;
  select * into v_request from private.seller_partner_requests
  where id = p_request_id and seller_id = v_user for update;
  if v_request.id is null then raise exception 'Demande introuvable ou accès refusé.'; end if;
  if v_request.status <> 'pending' then raise exception 'Cette demande a déjà été traitée ou négociée.'; end if;
  if v_request.expires_at <= now() then
    update private.seller_partner_requests set status = 'expired', decided_at = now(), updated_at = now()
    where id = v_request.id;
    raise exception 'Cette demande a expiré.';
  end if;
  if p_counter_rate_bps = v_request.requested_commission_rate_bps then
    raise exception 'Ce taux est déjà celui demandé. Utilisez « Accepter le taux proposé ».';
  end if;
  if not exists (
    select 1 from public.shops s
    where s.id = v_request.shop_id and s.owner_id = v_user
      and s.is_active = true and s.status::text = 'approved' and s.is_demo = false
  ) then raise exception 'Cette boutique n’est plus éligible aux nouveaux partenariats.'; end if;

  select name into v_shop_name from public.shops where id = v_request.shop_id;
  update private.seller_partner_requests
  set status = 'countered', counter_commission_rate_bps = p_counter_rate_bps,
      counter_note = v_note, countered_at = now(), updated_at = now()
  where id = v_request.id;

  insert into private.seller_partner_negotiation_events(
    request_id, actor_id, event_type, commission_rate_bps, message
  ) values (v_request.id, v_user, 'counteroffered', p_counter_rate_bps, v_note);

  perform public.notify_user(
    v_request.requester_id, 'influencer_partner_counteroffer', 'Nouvelle contre-proposition',
    'Le vendeur de « ' || coalesce(v_shop_name, 'votre boutique partenaire') ||
      ' » propose ' || to_char(p_counter_rate_bps::numeric / 100, 'FM990D00') ||
      '% au lieu de votre taux initial. Examinez l’offre dans vos demandes.',
    'partner-counter:' || v_request.id::text,
    jsonb_build_object('request_id', v_request.id, 'shop_id', v_request.shop_id,
      'commission_rate_bps', p_counter_rate_bps, 'url', '/#/espace-partenaires/requests')
  );
  return true;
end;
$function$;

comment on function private.seller_partner_finalize_request(uuid) is
  'Finalizes a mutually accepted seller/partner commission agreement between 2% and 25%, with no shop permissions granted automatically.';
comment on function public.seller_partner_request_create(uuid,integer,boolean) is
  'Creates a partner commission proposal selected by the requester from 2% to 25%, after acceptance of the published terms.';
comment on function public.seller_partner_request_counter(uuid,integer,text) is
  'Allows the boutique owner to send a counteroffer from 2% to 25%; no agreement is active until the requester accepts.';

notify pgrst, 'reload schema';
