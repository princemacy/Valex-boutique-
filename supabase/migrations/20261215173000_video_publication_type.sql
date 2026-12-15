begin;

-- L’intention est conservée en base : vidéo de produit ou vidéo générale.
-- Elle est contrôlée ici afin que le fil, l’IA et les vues produit partagent la même source de vérité.
-- Les publications existantes deviennent des vidéos générales par défaut.
alter table public.video_posts
  add column if not exists publication_type text not null default 'general';

alter table public.video_posts
  drop constraint if exists video_posts_publication_type_check;

alter table public.video_posts
  add constraint video_posts_publication_type_check
  check (publication_type in ('product', 'general'));

-- L’auteur choisit l’intention à la création. Elle ne peut pas être changée
-- par un client après insertion ; le service de modération conserve ce droit.
create or replace function public.video_posts_guard_publication_type()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_service_role boolean := coalesce(
    current_setting('request.jwt.claim.role', true) = 'service_role',
    false
  );
  v_admin boolean := coalesce(public.is_admin(), false);
begin
  if new.publication_type is null
     or new.publication_type not in ('product', 'general') then
    raise exception 'Type de publication vidéo invalide.'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE'
     and new.publication_type is distinct from old.publication_type
     and not v_service_role
     and not v_admin then
    raise exception 'Le type d’une publication vidéo ne peut pas être modifié après sa création.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.video_posts_guard_publication_type()
  from public, anon, authenticated;

drop trigger if exists video_posts_guard_publication_type on public.video_posts;
create trigger video_posts_guard_publication_type
before insert or update of publication_type
on public.video_posts
for each row
execute function public.video_posts_guard_publication_type();

commit;
