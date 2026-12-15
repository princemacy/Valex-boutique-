-- VAlex negotiated influencer/partner commissions.
-- Mirrors the already-applied production migration 20261215003533.
-- Rates are stored in basis points: 100 bps = 1%; 1000 bps = 10%.

alter table private.seller_partner_requests
  add column if not exists requested_commission_rate_bps integer not null default 500,
  add column if not exists counter_commission_rate_bps integer,
  add column if not exists counter_note text,
  add column if not exists countered_at timestamptz,
  add column if not exists responded_at timestamptz,
  add column if not exists final_commission_rate_bps integer,
  add column if not exists agreement_id uuid references public.seller_partner_agreements(id) on delete set null,
  add column if not exists requester_terms_version text not null default 'VALEX-PARTNER-NEGOTIATION-2.0',
  add column if not exists requester_terms_accepted_at timestamptz;

alter table private.seller_partner_requests drop constraint if exists seller_partner_requests_status_check;
alter table private.seller_partner_requests add constraint seller_partner_requests_status_check
  check (status in ('pending','countered','invited','accepted','declined','declined_by_requester','cancelled','expired'));

alter table private.seller_partner_requests drop constraint if exists seller_partner_requests_requested_commission_rate_bps_check;
alter table private.seller_partner_requests add constraint seller_partner_requests_requested_commission_rate_bps_check
  check (requested_commission_rate_bps between 0 and 1000);
alter table private.seller_partner_requests drop constraint if exists seller_partner_requests_counter_commission_rate_bps_check;
alter table private.seller_partner_requests add constraint seller_partner_requests_counter_commission_rate_bps_check
  check (counter_commission_rate_bps is null or counter_commission_rate_bps between 0 and 1000);
alter table private.seller_partner_requests drop constraint if exists seller_partner_requests_final_commission_rate_bps_check;
alter table private.seller_partner_requests add constraint seller_partner_requests_final_commission_rate_bps_check
  check (final_commission_rate_bps is null or final_commission_rate_bps between 0 and 1000);

drop index if exists private.seller_partner_requests_one_pending_idx;
create unique index seller_partner_requests_one_open_idx
  on private.seller_partner_requests(shop_id,requester_id) where status in ('pending','countered');

alter table public.seller_partner_agreements
  drop constraint if exists seller_partner_agreements_commission_rate_bps_check;
alter table public.seller_partner_agreements add constraint seller_partner_agreements_commission_rate_bps_check
  check (commission_rate_bps between 0 and 1000);

create table if not exists private.seller_partner_negotiation_events (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references private.seller_partner_requests(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in (
    'proposal_created','counteroffered','proposal_accepted','counter_accepted',
    'counter_declined','request_cancelled'
  )),
  commission_rate_bps integer check (commission_rate_bps between 0 and 1000),
  message text,
  created_at timestamptz not null default now()
);
create index if not exists seller_partner_negotiation_events_request_idx
  on private.seller_partner_negotiation_events(request_id,created_at,id);
alter table private.seller_partner_negotiation_events enable row level security;
revoke all on private.seller_partner_negotiation_events from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.block_seller_partner_negotiation_event_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
begin
  raise exception 'Les événements de négociation sont immuables.';
end;
$function$;

revoke all on function private.block_seller_partner_negotiation_event_mutation() from public,anon,authenticated;
drop trigger if exists seller_partner_negotiation_events_immutable on private.seller_partner_negotiation_events;
create trigger seller_partner_negotiation_events_immutable before update or delete
  on private.seller_partner_negotiation_events for each row
  execute function private.block_seller_partner_negotiation_event_mutation();

insert into private.seller_partner_negotiation_events(request_id,actor_id,event_type,commission_rate_bps,message,created_at)
select r.id,r.requester_id,'proposal_created',r.requested_commission_rate_bps,
  'Proposition initiale conservée lors de la migration.',r.created_at
from private.seller_partner_requests r
where not exists (select 1 from private.seller_partner_negotiation_events e where e.request_id=r.id);

CREATE OR REPLACE FUNCTION private.seller_partner_finalize_request(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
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

  if v_rate < 0 or v_rate > 1000 then raise exception 'Le taux enregistré est hors des limites du programme.'; end if;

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
    'VALEX-PARTNER-NEGOTIATION-2.0', v_rate, 365, 'active', '{}'::text[],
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

CREATE OR REPLACE FUNCTION public.seller_partner_request_create(p_shop_id uuid, p_commission_rate_bps integer, p_terms_accepted boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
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
  if v_rate is null or v_rate < 0 or v_rate > 1000 then
    raise exception 'La commission demandée doit être comprise entre 0 et 10 %%.'; 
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
  values (p_shop_id, v_seller, v_user, v_rate, 'VALEX-PARTNER-NEGOTIATION-2.0', now())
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

CREATE OR REPLACE FUNCTION public.seller_partner_request_create(p_shop_id uuid)
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
  select public.seller_partner_request_create(p_shop_id, 500, true);
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_request_accept(p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
begin
  return private.seller_partner_finalize_request(p_request_id);
end;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_request_counter(p_request_id uuid, p_counter_rate_bps integer, p_note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
  v_shop_name text;
  v_note text := nullif(left(trim(coalesce(p_note,'')), 400), '');
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if p_counter_rate_bps is null or p_counter_rate_bps < 0 or p_counter_rate_bps > 1000 then
    raise exception 'La contre-proposition doit être comprise entre 0 et 10 %%.'; 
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

CREATE OR REPLACE FUNCTION public.seller_partner_request_respond(p_request_id uuid, p_accept boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
  v_shop_name text;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if p_accept is null then raise exception 'Choisissez explicitement d’accepter ou de refuser.'; end if;
  if p_accept then return private.seller_partner_finalize_request(p_request_id); end if;

  select * into v_request from private.seller_partner_requests
  where id = p_request_id and requester_id = v_user for update;
  if v_request.id is null or v_request.status <> 'countered' then
    raise exception 'Aucune contre-proposition en attente pour ce compte.';
  end if;
  if v_request.expires_at <= now() then
    update private.seller_partner_requests
    set status = 'expired', decided_at = now(), responded_at = now(), updated_at = now()
    where id = v_request.id;
    raise exception 'Cette contre-proposition a expiré.';
  end if;

  select name into v_shop_name from public.shops where id = v_request.shop_id;
  update private.seller_partner_requests
  set status = 'declined_by_requester', decided_at = now(), responded_at = now(), updated_at = now()
  where id = v_request.id;

  insert into private.seller_partner_negotiation_events(
    request_id, actor_id, event_type, commission_rate_bps, message
  ) values (
    v_request.id, v_user, 'counter_declined', v_request.counter_commission_rate_bps,
    'Le partenaire a refusé la contre-proposition.'
  );

  perform public.notify_user(
    v_request.seller_id, 'influencer_partner_counter_declined', 'Contre-proposition refusée',
    'Le partenaire a refusé la contre-proposition pour « ' || coalesce(v_shop_name, 'votre boutique') || ' ». Aucun contrat n’a été activé.',
    'partner-counter-declined:' || v_request.id::text,
    jsonb_build_object('request_id', v_request.id, 'shop_id', v_request.shop_id)
  );
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_request_negotiation_list()
 RETURNS TABLE(request_id uuid, shop_id uuid, shop_name text, requester_display_name text, requester_username text, seller_display_name text, status text, expires_at timestamp with time zone, created_at timestamp with time zone, decided_at timestamp with time zone, side text, requested_commission_rate_bps integer, counter_commission_rate_bps integer, counter_note text, countered_at timestamp with time zone, responded_at timestamp with time zone, final_commission_rate_bps integer, agreement_id uuid, negotiation_history jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare v_user uuid := (select auth.uid());
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  return query
  select
    r.id, r.shop_id, s.name,
    nullif(trim(concat_ws(' ', rp.first_name, rp.last_name)), ''),
    rp.username, nullif(trim(concat_ws(' ', sp.first_name, sp.last_name)), ''),
    case when r.status in ('pending','countered') and r.expires_at <= now()
      then 'expired' else r.status end,
    r.expires_at, r.created_at, r.decided_at,
    case when r.requester_id = v_user then 'requester' else 'seller' end,
    r.requested_commission_rate_bps, r.counter_commission_rate_bps,
    r.counter_note, r.countered_at, r.responded_at,
    r.final_commission_rate_bps, r.agreement_id,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'event_type', e.event_type,
        'actor_side', case when e.actor_id = r.seller_id then 'seller'
          when e.actor_id = r.requester_id then 'requester' else 'system' end,
        'commission_rate_bps', e.commission_rate_bps,
        'message', e.message, 'created_at', e.created_at
      ) order by e.created_at, e.id)
      from private.seller_partner_negotiation_events e where e.request_id = r.id
    ), '[]'::jsonb)
  from private.seller_partner_requests r
  join public.shops s on s.id = r.shop_id
  left join public.profiles rp on rp.id = r.requester_id
  left join public.profiles sp on sp.id = r.seller_id
  where r.requester_id = v_user or r.seller_id = v_user
  order by r.created_at desc
  limit 100;
end;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_request_cancel(p_request_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  select * into v_request from private.seller_partner_requests
  where id = p_request_id and requester_id = v_user for update;
  if v_request.id is null or v_request.status not in ('pending','countered')
     or v_request.expires_at <= now() then return false; end if;

  update private.seller_partner_requests
  set status = 'cancelled', decided_at = now(), responded_at = now(), updated_at = now()
  where id = v_request.id;
  insert into private.seller_partner_negotiation_events(
    request_id, actor_id, event_type, commission_rate_bps, message
  ) values (v_request.id, v_user, 'request_cancelled', v_request.requested_commission_rate_bps,
    'Le partenaire a retiré sa demande.');
  perform public.notify_user(
    v_request.seller_id, 'influencer_partner_request_cancelled', 'Demande de partenariat retirée',
    'Le partenaire a retiré sa demande. Aucun contrat n’a été activé.',
    'partner-request-cancelled:' || v_request.id::text,
    jsonb_build_object('request_id', v_request.id, 'shop_id', v_request.shop_id)
  );
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.seller_partner_request_decide(p_request_id uuid, p_accept boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'private', 'pg_temp'
AS $function$
declare
  v_user uuid := (select auth.uid());
  v_request private.seller_partner_requests%rowtype;
  v_email text;
  v_invitation jsonb;
begin
  if v_user is null then raise exception 'Connectez-vous à VAlex.'; end if;
  if p_accept is null then raise exception 'Choisissez explicitement d’accepter ou de refuser.'; end if;
  select * into v_request from private.seller_partner_requests
  where id=p_request_id and seller_id=v_user for update;
  if v_request.id is null then raise exception 'Demande introuvable ou accès refusé.'; end if;
  if v_request.status<>'pending' then raise exception 'Cette demande a déjà été traitée.'; end if;
  if v_request.expires_at<=now() then
    update private.seller_partner_requests set status='expired',decided_at=now(),updated_at=now() where id=v_request.id;
    return jsonb_build_object('status','expired','request_id',v_request.id);
  end if;
  if not p_accept then
    update private.seller_partner_requests set status='declined',decided_at=now(),updated_at=now() where id=v_request.id;
    return jsonb_build_object('status','declined','request_id',v_request.id);
  end if;
  if not exists (
    select 1 from public.shops s
    where s.id=v_request.shop_id and s.owner_id=v_user
      and s.is_active=true and s.status::text='approved' and s.is_demo=false
  ) then
    raise exception 'Cette boutique n’est plus éligible aux nouveaux partenariats.';
  end if;
  select lower(u.email) into v_email
  from auth.users u join public.profiles p on p.id=u.id and p.is_blocked=false
  where u.id=v_request.requester_id and u.email_confirmed_at is not null;
  if v_email is null then raise exception 'Le candidat doit confirmer son adresse e-mail VAlex.'; end if;
  v_invitation := public.seller_partner_invite_create(v_request.shop_id,v_email);
  update private.seller_partner_requests
  set status='invited',decided_at=now(),invitation_id=(v_invitation->>'invitation_id')::uuid,updated_at=now()
  where id=v_request.id;
  return jsonb_build_object('status','invited','request_id',v_request.id,'invitation',v_invitation);
end;
$function$;


revoke all on function public.seller_partner_request_create(uuid,integer,boolean) from public,anon;
revoke all on function public.seller_partner_request_accept(uuid) from public,anon;
revoke all on function public.seller_partner_request_counter(uuid,integer,text) from public,anon;
revoke all on function public.seller_partner_request_respond(uuid,boolean) from public,anon;
revoke all on function public.seller_partner_request_negotiation_list() from public,anon;
revoke all on function public.seller_partner_request_cancel(uuid) from public,anon;
grant execute on function public.seller_partner_request_create(uuid,integer,boolean) to authenticated;
grant execute on function public.seller_partner_request_create(uuid) to authenticated;
grant execute on function public.seller_partner_request_accept(uuid) to authenticated;
grant execute on function public.seller_partner_request_counter(uuid,integer,text) to authenticated;
grant execute on function public.seller_partner_request_respond(uuid,boolean) to authenticated;
grant execute on function public.seller_partner_request_negotiation_list() to authenticated;
grant execute on function public.seller_partner_request_cancel(uuid) to authenticated;

comment on function public.seller_partner_request_create(uuid,integer,boolean) is
  'Creates a partner commission proposal selected by the requester from 0% to 10%, after acceptance of the published terms.';
comment on function public.seller_partner_request_counter(uuid,integer,text) is
  'Allows the boutique owner to send a counteroffer from 0% to 10%; no agreement is active until the requester accepts.';
comment on function public.seller_partner_request_accept(uuid) is
  'Allows the boutique owner to accept the requested commission and creates an agreement without automatic shop permissions.';
comment on function public.seller_partner_request_respond(uuid,boolean) is
  'Allows the requester to accept or decline the boutique owner counteroffer.';
comment on function public.seller_partner_request_negotiation_list() is
  'Returns negotiations and immutable history only to the two participants.';
