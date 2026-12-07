-- VAlex: route challenge/influencer events through the existing transactional email outbox.
-- No duplicate queue, no credentials in SQL, no immediate email is sent by this migration.

create or replace function private.is_transactional_notification_kind(p_kind text)
returns boolean
language sql
immutable
set search_path = pg_catalog, pg_temp
as $$
  select coalesce(
    p_kind in ('order','money','support','security','ads','storage')
    or p_kind ~ '^(order_|money_|payment_|withdrawal_|refund_|dispute_|support_|security_|ad_|storage_|challenge_|influencer_)',
    false
  );
$$;

create or replace function public.notify_challenge_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public, private, pg_temp
as $$
declare
  v_seller uuid;
  v_title text;
  v_kind text;
  v_heading text;
  v_body text;
  v_recipient uuid;
  v_dedupe text;
  v_data jsonb;
begin
  if tg_table_name = 'challenge_participations' then
    select c.seller_id, c.title
      into v_seller, v_title
      from public.influencer_challenges c
      where c.id = new.challenge_id;

    if not found then return new; end if;

    if tg_op = 'INSERT' then
      if new.status = 'accepted' then
        perform public.notify_user(
          v_seller,
          'challenge_application',
          'Nouvelle candidature à un défi',
          'Un créateur vient de rejoindre votre défi « ' || left(coalesce(v_title,'Défi VAlex'),100) || ' ». Consultez les participations dans VAlex.',
          'challenge:participation:' || new.id::text || ':applied',
          jsonb_build_object('url','/#/defis-influenceur','challenge_id',new.challenge_id,'participation_id',new.id)
        );
      end if;
      return new;
    end if;

    if old.status is not distinct from new.status then return new; end if;

    v_data := jsonb_build_object('url','/#/defis-influenceur','challenge_id',new.challenge_id,'participation_id',new.id);
    if new.status = 'submitted' then
      v_recipient := v_seller;
      v_kind := 'challenge_submission';
      v_heading := 'Nouvelle vidéo soumise';
      v_body := 'Un créateur a soumis une vidéo pour votre défi « ' || left(coalesce(v_title,'Défi VAlex'),100) || ' ». La vérification est effectuée côté VAlex.';
      v_dedupe := 'challenge:participation:' || new.id::text || ':submitted';
    elsif new.status = 'verified' then
      v_recipient := new.creator_id;
      v_kind := 'challenge_verified';
      v_heading := 'Vues vérifiées — période de maintien';
      v_body := 'Les vues requises ont été constatées. La vidéo doit encore respecter la durée minimale de visibilité publique avant le versement.';
      v_dedupe := 'challenge:participation:' || new.id::text || ':verified';
    elsif new.status = 'paid' then
      v_recipient := new.creator_id;
      v_kind := 'challenge_reward_paid';
      v_heading := 'Récompense de défi créditée';
      v_body := 'La vérification du défi est terminée et la récompense a été créditée à votre portefeuille VAlex.';
      v_dedupe := 'challenge:participation:' || new.id::text || ':paid';
    elsif new.status = 'disputed' then
      v_recipient := new.creator_id;
      v_kind := 'challenge_disputed';
      v_heading := 'Votre participation nécessite une vérification';
      v_body := 'La vidéo soumise ne peut pas être validée automatiquement. Consultez le statut et les informations de votre défi dans VAlex.';
      v_dedupe := 'challenge:participation:' || new.id::text || ':disputed';
    elsif new.status = 'expired' then
      v_recipient := new.creator_id;
      v_kind := 'challenge_expired';
      v_heading := 'Participation arrivée à échéance';
      v_body := 'La période de participation à ce défi est terminée. Consultez votre espace influenceur VAlex pour le statut final.';
      v_dedupe := 'challenge:participation:' || new.id::text || ':expired';
    else
      return new;
    end if;

    perform public.notify_user(v_recipient,v_kind,v_heading,v_body,v_dedupe,v_data);
    return new;
  end if;

  if tg_table_name = 'influencer_challenges' then
    if old.status is not distinct from new.status then return new; end if;
    if new.status = 'open' then
      perform public.notify_user(
        new.seller_id,
        'challenge_published',
        'Votre défi est publié',
        'Votre défi « ' || left(coalesce(new.title,'Défi VAlex'),100) || ' » est publié. Le budget prévu est réservé dans le portefeuille VAlex.',
        'challenge:' || new.id::text || ':published',
        jsonb_build_object('url','/#/defis-influenceur','challenge_id',new.id)
      );
    elsif new.status = 'closed' then
      perform public.notify_user(
        new.seller_id,
        'challenge_closed',
        'Votre défi est clôturé',
        'Le défi « ' || left(coalesce(new.title,'Défi VAlex'),100) || ' » est clôturé. Le budget non utilisé est libéré selon le registre VAlex.',
        'challenge:' || new.id::text || ':closed',
        jsonb_build_object('url','/#/defis-influenceur','challenge_id',new.id)
      );
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.notify_challenge_lifecycle() from public, anon, authenticated;

drop trigger if exists challenge_participation_notifications on public.challenge_participations;
create trigger challenge_participation_notifications
after insert or update on public.challenge_participations
for each row execute function public.notify_challenge_lifecycle();

drop trigger if exists challenge_lifecycle_notifications on public.influencer_challenges;
create trigger challenge_lifecycle_notifications
after update on public.influencer_challenges
for each row execute function public.notify_challenge_lifecycle();
