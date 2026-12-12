CREATE OR REPLACE FUNCTION public.run_monitor()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'net', 'pg_temp'
AS $function$
declare
  v_open integer := 0;
  v_checks integer := 0;
  v_ready integer := 0;
  v_telegram text := 'aucun';
  v_msg text := '';
  v_used bigint := 0;
  v_limit bigint := 1073741824;
  v_pct numeric := 0;
begin
  -- Une seule surveillance à la fois, même si un passage traîne.
  if not pg_try_advisory_xact_lock(918273645) then
    return jsonb_build_object('ok', false, 'why', 'deja_en_cours');
  end if;

  drop table if exists pg_temp._monitor_checks;
  create temp table _monitor_checks (
    check_key text primary key,
    severity text not null default 'red',
    title text not null,
    details jsonb not null
  ) on commit drop;

  -- 3 a. Paiement en ligne en attente depuis plus de 30 minutes.
  insert into _monitor_checks(check_key, title, details)
  select 'payments_pending',
         'Paiements en attente depuis plus de 30 minutes',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'payment_id', id,
             'order_id', order_id,
             'reference', reference,
             'amount_htg', amount_htg,
             'created_at', created_at) order by created_at), '[]'::jsonb))
  from (
    select id, order_id, reference, amount_htg, created_at
    from public.payments
    where status = 'pending'
      and created_at < now() - interval '30 minutes'
    order by created_at
    limit 20
  ) q
  having count(*) > 0;

  -- 3 b. Commande en ligne marquée payée sans paiement terminé.
  insert into _monitor_checks(check_key, title, details)
  select 'paid_order_without_payment',
         'Commandes en ligne payées sans paiement terminé',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'order_id', id,
             'number', number,
             'total_cents', total_cents,
             'payment_status', payment_status,
             'created_at', created_at) order by created_at), '[]'::jsonb))
  from (
    select o.id, o.number, o.total_cents, o.payment_status, o.created_at
    from public.orders o
    where o.payment_method = 'online'
      and o.payment_status = 'received'
      and not exists (
        select 1 from public.payments p
        where p.order_id = o.id and p.status = 'completed')
    order by o.created_at
    limit 20
  ) q
  having count(*) > 0;

  -- 3 c. Paiement terminé alors que la commande n'est pas marquée payée.
  insert into _monitor_checks(check_key, title, details)
  select 'completed_payment_order_unpaid',
         'Paiements terminés sur des commandes non marquées payées',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'payment_id', p.id,
             'order_id', o.id,
             'number', o.number,
             'payment_amount_htg', p.amount_htg,
             'order_total_cents', o.total_cents) order by p.created_at), '[]'::jsonb))
  from (
    select p.id, p.order_id, p.amount_htg, p.created_at
    from public.payments p
    join public.orders o on o.id = p.order_id
    where p.status = 'completed'
      and o.payment_status is distinct from 'received'
    order by p.created_at
    limit 20
  ) q
  join public.payments p on p.id = q.id
  join public.orders o on o.id = q.order_id
  having count(*) > 0;

  -- 3 d. Montant reçu différent du montant dû.
  insert into _monitor_checks(check_key, title, details)
  select 'payment_amount_mismatch',
         'Montant reçu différent du montant dû',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'payment_id', p.id,
             'order_id', o.id,
             'number', o.number,
             'payment_amount_htg', p.amount_htg,
             'order_total_cents', o.total_cents) order by p.created_at), '[]'::jsonb))
  from (
    select p.id, p.order_id, p.amount_htg, p.created_at
    from public.payments p
    join public.orders o on o.id = p.order_id
    where p.status = 'completed'
      and p.amount_htg * 100 <> o.total_cents
    order by p.created_at
    limit 20
  ) q
  join public.payments p on p.id = q.id
  join public.orders o on o.id = q.order_id
  having count(*) > 0;

  -- 3 e. Mouvement de paiement sans commande (la clé étrangère devrait
  -- l'empêcher ; ce contrôle sert de filet de sécurité).
  insert into _monitor_checks(check_key, title, details)
  select 'payment_without_order',
         'Paiements sans commande',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'payment_id', p.id,
             'order_id', p.order_id,
             'reference', p.reference,
             'amount_htg', p.amount_htg) order by p.created_at), '[]'::jsonb))
  from (
    select p.id, p.order_id, p.reference, p.amount_htg, p.created_at
    from public.payments p
    left join public.orders o on o.id = p.order_id
    where o.id is null
    order by p.created_at
    limit 20
  ) q
  join public.payments p on p.id = q.id
  having count(*) > 0;

  -- 3 f. Assistant IA marqué indisponible par une panne ou une limite.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'service_ai_unavailable', 'red',
         'Assistant IA momentanément indisponible',
         jsonb_build_object('raison', reason, 'source', source, 'nouvel_essai', retry_at)
  from public.service_status
  where service = 'ai'
    and status = 'unavailable'
    and source <> 'admin'
    and (retry_at is null or retry_at > now());

  -- 3 g. Recharges de portefeuille sans confirmation du prestataire.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'wallet_topups_stale',
         case when min(created_at) < now() - interval '24 hours' then 'red' else 'orange' end,
         'Recharges de portefeuille sans confirmation',
         jsonb_build_object(
           'nombre', count(*),
           'plus_ancienne', min(created_at),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'topup_id', id, 'method', method, 'status', status,
             'amount_cents', amount_cents, 'provider_payment_id', provider_payment_id,
             'created_at', created_at, 'expires_at', expires_at
           ) order by created_at), '[]'::jsonb))
  from (
    select id, method, status, amount_cents, provider_payment_id, created_at, expires_at
    from public.buyer_wallet_topups
    where status in ('pending','review')
      and created_at < now() - interval '30 minutes'
    order by created_at
    limit 20
  ) q
  having count(*) > 0;

  -- 3 h. Tickets support ouverts sans première réponse.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'support_unanswered',
         case when min(created_at) < now() - interval '72 hours'
                   or count(*) filter (where sla_due_at < now()) > 0
              then 'red' else 'orange' end,
         'Tickets support sans première réponse',
         jsonb_build_object(
           'nombre', count(*),
           'sla_depassee', count(*) filter (where sla_due_at < now()),
           'plus_ancien', min(created_at),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'ticket_id', id, 'subject', subject, 'priority', priority,
             'created_at', created_at, 'sla_due_at', sla_due_at, 'source', source
           ) order by created_at), '[]'::jsonb))
  from (
    select id, subject, priority, created_at, sla_due_at, source
    from public.support_tickets
    where status = 'open'
      and first_response_at is null
    order by created_at
    limit 20
  ) q
  having count(*) > 0;

  -- 3 i. Retours clients faibles non traités.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'feedback_unanswered',
         case when min(created_at) < now() - interval '72 hours'
                   or count(*) filter (where rating <= 2) > 0
              then 'red' else 'orange' end,
         'Avis clients sans traitement',
         jsonb_build_object(
           'nombre', count(*),
           'notes_faibles', count(*) filter (where rating <= 2),
           'plus_ancien', min(created_at),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'feedback_id', id, 'rating', rating, 'kind', kind,
             'page', page, 'created_at', created_at
           ) order by created_at), '[]'::jsonb))
  from (
    select id, rating, kind, page, created_at
    from public.feedback
    where status = 'new'
      and created_at < now() - interval '24 hours'
    order by created_at
    limit 20
  ) q
  having count(*) > 0;

  -- 3 j. Intégrité des médias : empêcher le retour des images publiques non modérées.
  insert into _monitor_checks(check_key, severity, title, details)
  select 'media_pending_public', 'red',
         'Média en attente encore présent dans un bucket public',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'media_id', id, 'bucket', bucket, 'storage_path', storage_path,
             'created_at', created_at) order by created_at), '[]'::jsonb))
  from (
    select id, bucket, storage_path, created_at
    from public.media_assets
    where bucket in ('product-images','shop-logos')
      and status='pending' and deleted_at is null
    order by created_at limit 20
  ) q
  having count(*) > 0;

  insert into _monitor_checks(check_key, severity, title, details)
  select 'media_unreferenced_public', 'red',
         'Objet image public sans référence ni registre de média',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'bucket', source_bucket, 'storage_path', storage_path,
             'bytes', bytes) order by source_bucket, storage_path), '[]'::jsonb))
  from (
    select source_bucket, storage_path, bytes
    from public.list_unreferenced_public_media()
    order by source_bucket, storage_path limit 20
  ) q
  having count(*) > 0;

  insert into _monitor_checks(check_key, severity, title, details)
  select 'media_staged_object_missing', 'red',
         'Média en attente sans fichier correspondant dans le stockage privé',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'media_id', id, 'storage_path', storage_path,
             'created_at', created_at) order by created_at), '[]'::jsonb))
  from (
    select m.id, m.storage_path, m.created_at
    from public.media_assets m
    where m.bucket='media-staging'
      and m.status in ('pending','quarantined')
      and m.deleted_at is null
      and not exists (
        select 1 from storage.objects o
        where o.bucket_id='media-staging' and o.name=m.storage_path
      )
    order by m.created_at limit 20
  ) q
  having count(*) > 0;

  insert into _monitor_checks(check_key, severity, title, details)
  select 'media_untracked_staging_object', 'orange',
         'Fichier privé sans registre de média',
         jsonb_build_object(
           'nombre', count(*),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'storage_path', storage_path, 'bytes', bytes) order by storage_path), '[]'::jsonb))
  from (
    select o.name as storage_path,
           coalesce(nullif(o.metadata->>'size','')::bigint,0) as bytes
    from storage.objects o
    where o.bucket_id='media-staging'
      and not exists (
        select 1 from public.media_assets m
        where m.bucket='media-staging' and m.storage_path=o.name
      )
      and not exists (
        select 1 from public.media_orphan_quarantine q
        where q.storage_path=o.name
      )
    order by o.name limit 20
  ) q
  having count(*) > 0;

  insert into _monitor_checks(check_key, severity, title, details)
  select 'media_pending_stale',
         case when min(created_at) < now() - interval '72 hours' then 'red' else 'orange' end,
         'Médias en attente de modération depuis trop longtemps',
         jsonb_build_object(
           'nombre', count(*),
           'plus_ancien', min(created_at),
           'exemples', coalesce(jsonb_agg(jsonb_build_object(
             'media_id', id, 'shop_id', shop_id, 'storage_path', storage_path,
             'created_at', created_at) order by created_at), '[]'::jsonb))
  from (
    select id, shop_id, storage_path, created_at
    from public.media_assets
    where bucket='media-staging'
      and status='pending'
      and deleted_at is null
      and created_at < now() - interval '24 hours'
    order by created_at limit 20
  ) q
  having count(*) > 0;

  -- 3 h. Stockage : alerte à 80 %, envoi de vidéos coupé à 95 %.
  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0)
    into v_used
  from storage.objects;

  select coalesce(nullif(value, '')::bigint, 1073741824)
    into v_limit
  from public.app_settings
  where key = 'storage_limit_bytes';

  if v_limit is null or v_limit < 1 then
    v_limit := 1073741824;
  end if;

  v_pct := round(100.0 * v_used / v_limit, 1);

  if v_pct >= 80 then
    insert into _monitor_checks(check_key, severity, title, details)
    values ('storage_high', 'orange', 'Stockage bientôt plein',
      jsonb_build_object('pourcent', v_pct, 'utilise_octets', v_used, 'limite_octets', v_limit));
  end if;

  if v_pct >= 95 then
    insert into _monitor_checks(check_key, severity, title, details)
    values ('storage_critical', 'red', 'Stockage presque plein : envoi de vidéos coupé',
      jsonb_build_object('pourcent', v_pct, 'utilise_octets', v_used, 'limite_octets', v_limit));

    insert into public.service_status(service, status, reason, source, retry_at, details, updated_at)
    values ('video_upload', 'unavailable',
      'Stockage à ' || v_pct || ' % : envoi de vidéos coupé.', 'monitor', null,
      jsonb_build_object('pourcent', v_pct, 'utilise_octets', v_used, 'limite_octets', v_limit), now())
    on conflict (service) do update set
      status = 'unavailable',
      reason = excluded.reason,
      source = 'monitor',
      retry_at = null,
      details = excluded.details,
      updated_at = now();
  else
    update public.service_status
       set status = 'ok',
           reason = null,
           source = 'monitor',
           retry_at = null,
           details = '{}'::jsonb,
           updated_at = now()
     where service = 'video_upload'
       and source = 'monitor'
       and status = 'unavailable';

    if found then
      insert into public.admin_logs(admin_id, action, target_type, details)
      values (null, 'service_restored', 'service',
        jsonb_build_object('service', 'video_upload', 'raison', 'stockage redescendu'));
    end if;
  end if;

  select count(*) into v_checks from _monitor_checks;

  -- 4. OUVERTURE ET REMISE À ZÉRO
  with up as (
    insert into public.monitor_alerts as a
      (check_key, severity, title, details, status, first_seen, last_seen, occurrences, last_notified_at, resolved_at)
    select check_key, severity, title, details, 'open', now(), now(), 1, null, null
    from _monitor_checks
    on conflict (check_key) do update set
      severity = excluded.severity,
      title = excluded.title,
      details = excluded.details,
      status = 'open',
      last_seen = now(),
      occurrences = a.occurrences + 1,
      resolved_at = null
    returning a.check_key, a.severity, a.title, a.details, (xmax = 0) as is_new
  )
  insert into public.admin_logs(admin_id, action, target_type, details)
  select null,
         'monitor_alert',
         'monitor',
         jsonb_build_object('check_key', check_key, 'title', title, 'severity', severity, 'details', details)
  from up
  where is_new;

  with down as (
    update public.monitor_alerts a
       set status = 'resolved',
           resolved_at = now()
     where a.status = 'open'
       and not exists (select 1 from _monitor_checks m where m.check_key = a.check_key)
    returning a.check_key, a.title
  )
  insert into public.admin_logs(admin_id, action, target_type, details)
  select null,
         'monitor_resolved',
         'monitor',
         jsonb_build_object('check_key', check_key, 'title', title)
  from down;

  -- 5. Push natif vers les administrateurs : le moniteur ne depend pas de Telegram.
  INSERT INTO public.notifications (user_id, kind, title, body, data, dedupe_key)
  SELECT
    p.id,
    'monitor_alert',
    'VAlex — ' || a.title,
    left(
      a.title || ' — ' || coalesce(a.details->>'nombre', '1') ||
      ' élément(s) à vérifier. Ouvrez le QG pour examiner l’alerte.',
      400
    ),
    jsonb_build_object(
      'url', '/#/qg',
      'tag', 'monitor-' || a.check_key,
      'check_key', a.check_key,
      'severity', a.severity
    ),
    'monitor:' || a.check_key || ':' || p.id::text || ':' ||
      to_char(a.first_seen AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS')
  FROM public.monitor_alerts a
  JOIN public.profiles p ON p.role = 'admin'
  WHERE a.status = 'open'
  ON CONFLICT (dedupe_key) DO NOTHING;

  UPDATE public.monitor_alerts a
     SET last_notified_at = COALESCE(a.last_notified_at, now())
   WHERE a.status = 'open'
     AND EXISTS (
       SELECT 1
       FROM public.profiles p
       JOIN public.notifications n ON n.user_id = p.id
       WHERE p.role = 'admin'
         AND n.dedupe_key = 'monitor:' || a.check_key || ':' || p.id::text || ':' ||
           to_char(a.first_seen AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS')
     );

  select count(*) into v_open from public.monitor_alerts where status = 'open';

  -- 5. TELEGRAM : premier envoi immédiat, puis rappel toutes les 15 minutes.
  if v_open > 0 then
    select count(*) into v_ready
    from public.monitor_alerts
    where status = 'open'
      and (last_notified_at is null or last_notified_at < now() - interval '15 minutes');

    if v_ready > 0 then
      select coalesce(string_agg(title || ' (' || occurrences || ' fois)', chr(10) order by first_seen), '')
        into v_msg
      from public.monitor_alerts
      where status = 'open';

      v_telegram := private.notify_telegram('VAlex surveillance' || chr(10) || v_msg);

      if v_telegram = 'envoye' then
        update public.monitor_alerts
           set last_notified_at = now()
         where status = 'open'
           and (last_notified_at is null or last_notified_at < now() - interval '15 minutes');
      end if;
    else
      v_telegram := 'deja_notifie';
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'checks', v_checks,
    'open', v_open,
    'telegram', v_telegram,
    'storage_percent', v_pct,
    'at', now());
end
$function$;
