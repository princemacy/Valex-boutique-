-- Chaque achat de publicité échouait : queue_seq est une identité ALWAYS, elle ne doit pas être fournie.
do $m$
declare def text; new_def text;
begin
  def := pg_get_functiondef('public.ad_payment_prepare(uuid,uuid,text,integer,text,text,text,text,text,text)'::regprocedure);
  new_def := replace(replace(def,
      'shop_id, queue_seq, tier', 'shop_id, tier'),
      'p_shop, nextval(''public.ad_campaigns_queue_seq_seq''), p_tier', 'p_shop, p_tier');
  if new_def = def or new_def ~ 'queue_seq' then
    raise exception 'ad_payment_prepare a changé : correction à revoir.';
  end if;
  execute new_def;
end $m$;

-- Sans tâche planifiée, une pub expirée n'était remplacée par la suivante qu'au prochain achat.
select cron.schedule('valex-ad-tick', '*/5 * * * *', 'select public.ad_tick();');
