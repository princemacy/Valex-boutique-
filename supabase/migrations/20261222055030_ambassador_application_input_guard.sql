create or replace function private.ambassador_application_guard()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $fn$
declare
  d jsonb := new.application_data;
  v_digits text;
  k record;
begin
  if d is null or not (d ? 'phone') then
    return new;
  end if;

  v_digits := regexp_replace(coalesce(d->>'phone',''), '[\s().-]', '', 'g');
  if v_digits !~ '^(\+?509)?[0-9]{8}$' then
    raise exception 'Numéro de téléphone invalide : +509 suivi de 8 chiffres.';
  end if;

  for k in select * from (values
    ('content_description', 20, 'Décrivez votre activité en au moins 20 caractères (les espaces répétés ne comptent pas).'),
    ('collaboration_goal', 30, 'Expliquez votre objectif en au moins 30 caractères (les espaces répétés ne comptent pas).'),
    ('store_content_plan', 40, 'Décrivez vos contenus prévus en au moins 40 caractères (les espaces répétés ne comptent pas).')
  ) as t(field, min_len, msg)
  loop
    if char_length(btrim(regexp_replace(coalesce(d->>k.field,''), '[\s\u00a0\u200b]+', ' ', 'g'))) < k.min_len then
      raise exception '%', k.msg;
    end if;
  end loop;

  new.application_data := jsonb_set(d, '{phone}', to_jsonb('+509' || right(v_digits, 8)));
  return new;
end
$fn$;

drop trigger if exists ambassador_application_guard on public.influencer_ambassador_applications;
create trigger ambassador_application_guard
  before insert or update of application_data on public.influencer_ambassador_applications
  for each row execute function private.ambassador_application_guard();
