-- Exception au quota quotidien de photos pour certaines boutiques (décision de la propriétaire, 2 janvier 2027).
-- Les autres boutiques gardent la limite commune de storage_quota_policies.
create table if not exists private.storage_quota_exceptions (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  max_images_per_day integer not null check (max_images_per_day between 1 and 2000),
  reason text not null,
  created_at timestamptz not null default now()
);
alter table private.storage_quota_exceptions enable row level security;
revoke all on private.storage_quota_exceptions from public, anon, authenticated;

-- 15 passages par jour x 5 produits x 4 photos = 300.
insert into private.storage_quota_exceptions (shop_id, max_images_per_day, reason)
select id, 300, 'Boutique officielle VAlex : 5 produits par passage, 15 passages par jour, 4 photos au plus.'
from public.shops where id = 'c1cb9fda-730c-4b60-834f-393dfc25cab5'
on conflict (shop_id) do update set max_images_per_day = excluded.max_images_per_day, reason = excluded.reason;

do $migration$
declare
  v_def text := pg_get_functiondef('public.storage_claim(uuid,uuid,text,text,text,bigint,text,integer,integer,integer)'::regprocedure);
  v_old constant text := 'v_usage.images_count>=pol.max_images_per_day';
begin
  if position('storage_quota_exceptions' in v_def) = 0 then
    if position(v_old in v_def) = 0 then raise exception 'storage_claim : repère introuvable'; end if;
    execute replace(v_def, v_old,
      'v_usage.images_count>=coalesce((SELECT x.max_images_per_day FROM private.storage_quota_exceptions x WHERE x.shop_id=p_shop),pol.max_images_per_day)');
  end if;
end
$migration$;
