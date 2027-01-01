-- Désabonnement des emails d'information VAlex (voeux, nouveautés, offres).
-- Le choix est gardé dans notification_preferences, type « marketing », canal email.
-- Les emails de commande, de paiement et de sécurité ne sont pas concernés.

create table if not exists private.marketing_email_tokens (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table private.marketing_email_tokens enable row level security;
revoke all on private.marketing_email_tokens from public, anon, authenticated;

-- Seule liste à utiliser pour un envoi d'information : les personnes désabonnées n'y sont jamais.
create or replace function public.marketing_email_audience()
returns table(user_id uuid, email text, first_name text, page_url text, one_click_url text)
language plpgsql security definer set search_path to ''
as $$
begin
  insert into private.marketing_email_tokens(user_id)
  select u.id from auth.users u join public.profiles p on p.id = u.id
  where u.deleted_at is null and u.email_confirmed_at is not null
  on conflict do nothing;

  return query
  select u.id, u.email::text, p.first_name::text,
    'https://valexboutique.store/desabonnement?t=' || t.token,
    'https://amigpgmtbyfobbcjlave.supabase.co/functions/v1/valex-unsubscribe?t=' || t.token
  from auth.users u
  join public.profiles p on p.id = u.id
  join private.marketing_email_tokens t on t.user_id = u.id
  where u.deleted_at is null
    and u.email_confirmed_at is not null
    and (u.banned_until is null or u.banned_until <= now())
    and not coalesce(p.is_blocked, false)
    -- Comptes de démonstration et de test.
    and u.id::text not like '00000000-%'
    and u.email !~* '(test|example|@valex\.ht$|@valexboutique\.)'
    and not exists (
      select 1 from public.notification_preferences n
      where n.user_id = u.id and n.kind in ('marketing', '*') and not n.email_enabled
    );
end;
$$;

-- Vrai si le lien est reconnu. Rejouer le même choix ne change rien.
create or replace function public.marketing_email_choice(p_token uuid, p_subscribed boolean)
returns boolean
language plpgsql security definer set search_path to ''
as $$
declare v_user uuid;
begin
  if p_subscribed is null then return false; end if;
  select t.user_id into v_user from private.marketing_email_tokens t where t.token = p_token;
  if v_user is null then return false; end if;
  insert into public.notification_preferences(user_id, kind, email_enabled)
  values (v_user, 'marketing', p_subscribed)
  on conflict (user_id, kind) do update
    set email_enabled = excluded.email_enabled, updated_at = now();
  return true;
end;
$$;

revoke all on function public.marketing_email_audience() from public, anon, authenticated;
revoke all on function public.marketing_email_choice(uuid, boolean) from public, anon, authenticated;
grant execute on function public.marketing_email_audience() to service_role;
grant execute on function public.marketing_email_choice(uuid, boolean) to service_role;
