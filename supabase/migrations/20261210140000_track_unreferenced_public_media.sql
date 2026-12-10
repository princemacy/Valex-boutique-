create table if not exists public.media_orphan_quarantine (
  id uuid primary key default gen_random_uuid(),
  source_bucket text not null check (source_bucket in ('product-images','shop-logos')),
  storage_path text not null,
  owner_id uuid,
  mime text,
  bytes bigint not null default 0,
  original_created_at timestamptz,
  quarantined_at timestamptz not null default now(),
  unique (source_bucket, storage_path)
);
alter table public.media_orphan_quarantine enable row level security;
revoke all on public.media_orphan_quarantine from public,anon,authenticated;
grant all on public.media_orphan_quarantine to service_role;

create or replace function public.list_unreferenced_public_media()
returns table(source_bucket text, storage_path text, owner_id uuid, mime text, bytes bigint, original_created_at timestamptz)
language sql
security definer
set search_path=public,storage,pg_temp
as $$
  select o.bucket_id,
         o.name,
         case when split_part(o.name,'/',1) ~* '^[0-9a-f-]{36}$'
              then split_part(o.name,'/',1)::uuid else null end,
         coalesce(o.metadata->>'mimetype','application/octet-stream'),
         coalesce(nullif(o.metadata->>'size','')::bigint,0),
         o.created_at
  from storage.objects o
  where o.bucket_id in ('product-images','shop-logos')
    and not exists (
      select 1 from public.media_assets m
      where m.bucket=o.bucket_id and m.storage_path=o.name
    )
    and not exists (
      select 1 from public.product_images p
      where p.storage_path=o.name or p.storage_path=o.bucket_id||'/'||o.name
    )
    and not exists (
      select 1 from public.shops s
      where s.logo_url=o.name or s.banner_url=o.name
    )
    and not exists (
      select 1 from public.profiles p
      where p.avatar_url=o.name or p.avatar_url=o.bucket_id||'/'||o.name
    )
    and not exists (
      select 1 from public.ad_campaigns a
      where a.image_path=o.name or a.image_path=o.bucket_id||'/'||o.name
    )
    and not exists (
      select 1 from public.media_orphan_quarantine q
      where q.source_bucket=o.bucket_id and q.storage_path=o.name
    );
$$;
revoke all on function public.list_unreferenced_public_media() from public,anon,authenticated;
grant execute on function public.list_unreferenced_public_media() to service_role;
