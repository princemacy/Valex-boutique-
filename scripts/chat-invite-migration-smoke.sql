\set ON_ERROR_STOP on

DO $invite_smoke$
DECLARE
  v_created jsonb;
  v_token text;
  v_second_token text;
  v_third_token text;
  v_preview jsonb;
  v_thread uuid;
  v_retry uuid;
  v_members integer;
  v_rejected boolean;
BEGIN
  -- Alice creates a link. The raw value is returned only once to the client.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  v_created := public.chat_invite_create();
  v_token := v_created ->> 'token';

  IF v_token IS NULL OR v_token !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'La création doit retourner un jeton aléatoire hexadécimal de 256 bits';
  END IF;
  IF (v_created ->> 'expires_at')::timestamptz <= now() THEN
    RAISE EXCEPTION 'Une invitation doit expirer dans le futur';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.chat_invites
    WHERE token_hash = convert_to(v_token, 'UTF8')
  ) THEN
    RAISE EXCEPTION 'Le jeton en clair ne doit jamais être stocké';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chat_invites
    WHERE token_hash = extensions.digest(convert_to(v_token, 'UTF8'), 'sha256')
  ) THEN
    RAISE EXCEPTION 'Seule l’empreinte SHA-256 du jeton doit être stockée';
  END IF;

  -- Public preview returns only the inviter's display identity, never email or phone.
  PERFORM set_config('request.jwt.claim.sub', '', false);
  v_preview := public.chat_invite_preview(v_token);
  IF v_preview ->> 'display_name' <> 'Alice Sender' THEN
    RAISE EXCEPTION 'La prévisualisation publique doit afficher le nom de l’invitant';
  END IF;
  IF v_preview ? 'phone' OR v_preview ? 'email' OR v_preview ? 'id' THEN
    RAISE EXCEPTION 'La prévisualisation ne doit pas révéler de données privées';
  END IF;
  IF public.chat_invite_preview('not-a-token') IS NOT NULL THEN
    RAISE EXCEPTION 'Un jeton mal formé ne doit pas révéler de profil';
  END IF;

  -- Nina accepts. Both memberships must be active, and a retry by Nina is idempotent.
  -- This explicit invitation is allowed even though Nina disabled unsolicited first messages.
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  v_thread := public.chat_invite_accept(v_token);
  v_retry := public.chat_invite_accept(v_token);
  IF v_thread IS NULL OR v_retry IS DISTINCT FROM v_thread THEN
    RAISE EXCEPTION 'La même personne doit pouvoir reprendre sa conversation après acceptation';
  END IF;
  SELECT count(*) INTO v_members
  FROM public.chat_members
  WHERE thread_id = v_thread
    AND user_id IN (
      '11111111-1111-4111-8111-111111111111',
      '33333333-3333-4333-8333-333333333333'
    )
    AND accepted = true
    AND left_at IS NULL;
  IF v_members <> 2 THEN
    RAISE EXCEPTION 'Les deux participants doivent être membres actifs et acceptés';
  END IF;

  -- A different, unblocked account cannot reuse Nina's invitation.
  PERFORM set_config('request.jwt.claim.sub', '66666666-6666-4666-8666-666666666666', false);
  v_rejected := false;
  BEGIN
    PERFORM public.chat_invite_accept(v_token);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Un lien déjà accepté ne doit pas être réutilisable par un autre compte';
  END IF;

  -- Expired links cannot open a new conversation.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  v_created := public.chat_invite_create();
  v_second_token := v_created ->> 'token';
  UPDATE public.chat_invites
  SET expires_at = now() - interval '1 minute'
  WHERE token_hash = extensions.digest(convert_to(v_second_token, 'UTF8'), 'sha256');
  PERFORM set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', false);
  v_rejected := false;
  BEGIN
    PERFORM public.chat_invite_accept(v_second_token);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Un lien expiré ne doit pas ouvrir de conversation';
  END IF;

  -- Blocking either participant invalidates a still-unused invitation.
  PERFORM set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', false);
  v_created := public.chat_invite_create();
  v_third_token := v_created ->> 'token';
  INSERT INTO public.chat_blocks (blocker_id, blocked_id)
  VALUES (
    '33333333-3333-4333-8333-333333333333',
    '11111111-1111-4111-8111-111111111111'
  );
  PERFORM set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', false);
  v_rejected := false;
  BEGIN
    PERFORM public.chat_invite_accept(v_third_token);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_rejected := true;
  END;
  IF NOT v_rejected THEN
    RAISE EXCEPTION 'Un blocage existant doit invalider l’acceptation du lien';
  END IF;

  -- Client roles get only the RPCs they need, never direct table access.
  IF NOT has_function_privilege('authenticated', 'public.chat_invite_create()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.chat_invite_accept(text)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.chat_invite_preview(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Les droits RPC de l’invitation sont incomplets';
  END IF;
  IF has_function_privilege('anon', 'public.chat_invite_create()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.chat_invite_accept(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Le rôle anon ne doit pas créer ou accepter une invitation';
  END IF;
  IF has_table_privilege('anon', 'public.chat_invites', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_invites', 'SELECT')
     OR has_table_privilege('authenticated', 'public.chat_invites', 'INSERT')
     OR has_table_privilege('authenticated', 'public.chat_invites', 'UPDATE') THEN
    RAISE EXCEPTION 'Les clients ne doivent pas accéder directement aux invitations';
  END IF;
END
$invite_smoke$;

SELECT
  'Chat invitation migration smoke tests passed' AS result,
  count(*) AS invitations_created,
  (SELECT count(*) FROM public.chat_threads WHERE kind = 'direct') AS direct_threads_created
FROM public.chat_invites;
