-- Require the VAlex administrator to record a verified TikTok publication date.
CREATE OR REPLACE FUNCTION public.admin_challenge_review(
 p_participation uuid,p_views bigint,p_is_public boolean,
 p_published_at timestamptz,p_owner_matches boolean,p_note text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
declare v_actor uuid:=auth.uid(); v_status text;
begin
 if not public.is_admin() then raise exception 'Accès réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
 if p_views is null or p_views<0 or p_views>10000000000 then raise exception 'Nombre de vues invalide.'; end if;
 if p_published_at is null then raise exception 'La date de publication doit être vérifiée et renseignée.'; end if;
 if length(coalesce(p_note,''))>500 then raise exception 'La note ne peut dépasser 500 caractères.'; end if;
 v_status:=public.challenge_record_views(p_participation,p_views,p_is_public,p_published_at,p_owner_matches);
 update public.challenge_participations set review_note=nullif(trim(coalesce(p_note,'')),'')
 where id=p_participation and status<>'paid' and coalesce(trim(p_note),'')<>'';
 insert into public.challenge_audit(challenge_id,participation_id,actor,action,detail)
 select challenge_id,id,v_actor,'manual_review',jsonb_build_object('views',p_views,'is_public',p_is_public,
 'published_at',p_published_at,'owner_matches',p_owner_matches,'result',v_status,'note',nullif(trim(coalesce(p_note,'')),''))
 from public.challenge_participations where id=p_participation;
 return jsonb_build_object('status',v_status,'manual_review',true);
end $function$;
