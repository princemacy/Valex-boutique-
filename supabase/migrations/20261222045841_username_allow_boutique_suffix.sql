-- Allow "boutique" as a qualified username suffix (for example dave.boutique).
-- Keep the exact reserved handle "boutique" blocked and preserve every other reserved-name rule.
CREATE OR REPLACE FUNCTION private.username_problem(p_name text, p_uid uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'private', 'pg_temp'
AS $function$
declare
  n text := private.normalize_username(p_name);
begin
  if length(n) < 3 or length(n) > 24 then
    return 'Le nom doit contenir de 3 a 24 caracteres.';
  end if;
  if n !~ '^[a-z0-9._]+$' then
    return 'Utilisez seulement des lettres, des chiffres, des points et des tirets bas.';
  end if;
  if n ~ '\.\.' or n ~ '^\.' or n ~ '\.$' or n ~ '^_' or n ~ '_$' then
    return 'Pas de separateur au debut, a la fin ou en double.';
  end if;
  if position('valex' in n) > 0 then
    return 'Ce nom est reserve.';
  end if;
  if exists (
    select 1
    from public.username_reserved r
    where r.name = any (regexp_split_to_array(n, '[._]'))
      and not (r.name = 'boutique' and n <> 'boutique')
  ) then
    return 'Ce nom est reserve.';
  end if;
  if exists (select 1 from public.profiles where username = n and id is distinct from p_uid) then
    return 'Ce nom est deja pris.';
  end if;
  if exists (select 1 from public.username_history h where h.old_username = n and h.released_until > now() and h.user_id is distinct from p_uid) then
    return 'Ce nom est reserve temporairement.';
  end if;
  return null;
end
$function$;
