-- Lot 1 : publicités payées jamais examinées et cas en attente.
-- Ce fichier n'est pas encore appliqué à la base en production.
--
-- Cause : ad_purchase met la publicité en file « pending », et ad_tick ne lance
-- que les publicités « approved ». Personne n'était prévenu entre les deux.

-- 1) Remboursement unique d'une publicité payée avec le portefeuille.
create or replace function private.ad_refund_unlaunched(p_campaign uuid, p_note text)
returns boolean
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c public.ad_campaigns%rowtype;
begin
  select * into c from public.ad_campaigns where id = p_campaign for update;
  if c.id is null or c.status <> 'queued' or c.starts_at is not null
     or not c.paid_from_wallet then
    return false;
  end if;
  perform private.wallet_tx(
    public.ad_shop_owner(c.shop_id), 'ad-refund:' || c.id::text, 'refund', c.price_cents,
    'ad_refund', c.id::text, 'Publicité non diffusée : remboursement');
  update public.ad_campaigns
     set status = 'cancelled', moderation_status = 'rejected',
         moderation_note = left(p_note, 500), updated_at = now()
   where id = c.id;
  insert into public.ad_events(campaign_id, event_type, actor_id, detail)
  values (c.id, 'moderated', null,
    jsonb_build_object('status', 'refunded', 'automatic', true, 'note', left(p_note, 500)));
  perform public.notify_user(
    public.ad_shop_owner(c.shop_id), 'ad_refunded', 'Publicité remboursée', left(p_note, 500),
    'ad:' || c.id::text || ':refunded', jsonb_build_object('campaign_id', c.id, 'status', 'refunded'));
  return true;
end
$function$;
revoke all on function private.ad_refund_unlaunched(uuid, text) from public, anon, authenticated;

-- 2) Examen automatique. L'IA a déjà contrôlé chaque image avant de la rendre
--    publique (media_assets « approved »). Le texte ne doit contenir ni numéro
--    ni lien, et l'adresse doit rester sur VAlex. Un doute reste à l'équipe ;
--    après 24 heures sans décision, le vendeur est remboursé.
create or replace function private.ad_auto_review()
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c record;
  v_ok boolean;
  v_approved int := 0;
  v_refunded int := 0;
begin
  for c in
    select a.*, s.is_active as shop_active, s.status::text as shop_status
      from public.ad_campaigns a
      join public.shops s on s.id = a.shop_id
     where a.status = 'queued' and a.moderation_status = 'pending'
     order by a.queue_seq nulls last, a.id
     limit 50
     for update of a skip locked
  loop
    v_ok := c.shop_active and c.shop_status = 'approved'
      and c.title !~* '(https?:|www\.|\.(com|net|store|shop|ht)\M|whats?app|telegram|wa\.me)'
      and c.title !~ '([0-9][ .()-]*){8,}'
      and (c.target_url is null
           or c.target_url ~ '^(#/|/([^/\\]|$)|https://([a-z0-9-]+\.)?valexboutique\.store([/#?]|$))')
      and not exists (
        select 1
          from (select c.image_path as path
                union
                select m.storage_path from public.ad_campaign_media m where m.campaign_id = c.id) p
         where p.path is null or not exists (
           select 1 from public.media_assets ma
            where ma.shop_id = c.shop_id and ma.kind = 'image'
              and ma.status = 'approved' and ma.deleted_at is null
              and ma.bucket = 'product-images'
              and (ma.storage_path = p.path or 'product-images/' || ma.storage_path = p.path)));

    if v_ok then
      update public.ad_campaigns
         set moderation_status = 'approved',
             moderation_note = 'Contrôle automatique : image validée par l’IA, texte et lien conformes.',
             updated_at = now()
       where id = c.id;
      insert into public.ad_events(campaign_id, event_type, actor_id, detail)
      values (c.id, 'moderated', null, jsonb_build_object('status', 'approved', 'automatic', true));
      v_approved := v_approved + 1;
    elsif coalesce(c.queued_at, c.created_at) < now() - interval '24 hours' then
      if private.ad_refund_unlaunched(c.id,
        'Publicité non examinée en 24 heures. Votre argent est revenu dans votre portefeuille.') then
        v_refunded := v_refunded + 1;
      end if;
    end if;
  end loop;
  if v_approved > 0 then perform public.ad_tick(); end if;
  return jsonb_build_object('approved', v_approved, 'refunded', v_refunded);
end
$function$;
revoke all on function private.ad_auto_review() from public, anon, authenticated;

-- 3) Décision de la propriétaire (31 décembre) : rembourser les trois
--    publicités de 50 GDS jamais lancées, avant d'activer l'examen automatique.
do $do$
declare v_id uuid;
begin
  foreach v_id in array array[
    'b6541934-b450-4c06-826b-44b9ed9ca131',
    '9d5b434c-860e-46ff-b967-bafeb85bdba6',
    '9dc23e91-8af9-4ff8-b0a7-4ce3ffaba2c9']::uuid[]
  loop
    perform private.ad_refund_unlaunched(v_id,
      'Publicité jamais lancée à cause d’une panne. Votre argent est revenu dans votre portefeuille.');
  end loop;
end
$do$;

-- 4) Recharge MonCash de 500 GDS du 7 décembre : la propriétaire confirme que
--    l'argent n'est pas parti. Fermée sans aucun crédit.
update public.buyer_wallet_topups
   set status = 'failed'
 where id = '3f34e2f2-ce62-476a-be05-82ade99519e3'
   and status = 'review' and paid_at is null and provider_event_id is null;

-- 5) Examen toutes les deux minutes.
select cron.schedule('valex-ad-auto-review', '*/2 * * * *', $$select private.ad_auto_review();$$);

-- 6) Historique des tâches automatiques : garder 7 jours (accord du 31 décembre).
select cron.schedule('valex-cron-history-purge', '41 4 * * *',
  $$delete from cron.job_run_details where start_time < now() - interval '7 days';$$);

-- 7) Fausse alerte : une commande payée avec le portefeuille a bien son paiement,
--    enregistré dans buyer_wallet_transactions et non dans payments (VX-1066).
do $patch$
declare d text; n text;
begin
  select pg_get_functiondef('public.run_monitor()'::regprocedure) into d;
  if position('order-pay:' in d) > 0 then return; end if;
  n := replace(d,
    $a$      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id and p.status = 'completed')
    order by o.created_at$a$,
    $b$      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id and p.status = 'completed')
      and not exists (
        select 1 from public.buyer_wallet_transactions w
        where w.idempotency_key = 'order-pay:' || o.id::text
          and w.transaction_type = 'purchase' and w.status = 'posted'
          and w.amount_cents = o.total_cents)
    order by o.created_at$b$);
  if n = d then raise exception 'contrôle des commandes payées introuvable'; end if;
  execute n;
end
$patch$;
