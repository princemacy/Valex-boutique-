create or replace function public.guard_product_description_language()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $function$
begin
  if new.status = 'published'
     and new.description is not null
     and btrim(new.description) <> ''
     and (tg_op = 'INSERT' or new.description is distinct from old.description or old.status is distinct from 'published')
     and auth.uid() is not null
  then
    if public.ht_language_guess(new.description) = 'en' and not public.is_admin() then
      raise exception 'La description du produit doit être écrite en français ou en kreyòl ayisyen. Deskripsyon an dwe ekri an fransè oswa an kreyòl ayisyen.'
        using hint = 'description_not_french_or_creole';
    end if;
  end if;
  return new;
end
$function$;
