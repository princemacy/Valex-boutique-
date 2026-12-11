-- Allow MFA-protected administrators to reject invalid creator submissions.
CREATE OR REPLACE FUNCTION public.admin_challenge_reject(p_participation uuid,p_note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $function$
declare v_actor uuid:=auth.uid(); p public.challenge_participations%rowtype;
begin
 if not public.is_admin() then raise exception 'Accès réservé à l’administration VAlex avec MFA.' using errcode='42501'; end if;
 if length(trim(coalesce(p_note,'')))<5 or length(p_note)>500 then
  raise exception 'Un motif de refus de 5 à 500 caractères est obligatoire.';
 end if;
 select * into p from public.challenge_participations where id=p_participation for update;
 if not found or p.status not in ('submitted','verified','disputed') then
  raise exception 'Cette participation ne peut pas être refusée dans son état actuel.';
 end if;
 update public.challenge_participations set status='rejected',review_note=trim(p_note) where id=p.id;
 insert into public.challenge_audit(challenge_id,participation_id,actor,action,detail)
 values(p.challenge_id,p.id,v_actor,'rejected',jsonb_build_object('review_mode','manual_admin','note',trim(p_note)));
 return jsonb_build_object('status','rejected','manual_review',true);
end $function$;
REVOKE ALL ON FUNCTION public.admin_challenge_reject(uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_challenge_reject(uuid,text) TO authenticated;
