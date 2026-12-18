-- Securely dispatch the VAlex shop-review queue every minute.
-- Keep the dispatch key in Supabase Vault; never commit the key itself.
DO $block$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name='valex_shop_review_dispatch_key') THEN
    PERFORM vault.create_secret(
      encode(extensions.gen_random_bytes(32),'hex'),
      'valex_shop_review_dispatch_key',
      'Private authentication key for the scheduled VAlex AI shop-review dispatcher'
    );
  END IF;
END;
$block$;

UPDATE private.shop_ai_review_jobs q
   SET deadline_at=now()+interval '12 hours',
       next_attempt_at=now(),
       updated_at=now()
  FROM public.shops s
 WHERE s.id=q.shop_id
   AND s.status='pending'
   AND s.is_demo=false
   AND q.state='pending';

SELECT cron.unschedule(jobid)
  FROM cron.job
 WHERE jobname='valex-shop-ai-review';

SELECT cron.schedule(
  'valex-shop-ai-review',
  '* * * * *',
  $job$
    SELECT net.http_post(
      url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='project_url')
        || '/functions/v1/valex-shop-review',
      headers := jsonb_build_object(
        'Content-Type','application/json',
        'apikey',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='publishable_key'),
        'Authorization','Bearer '||(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='publishable_key'),
        'x-valex-shop-review-key',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='valex_shop_review_dispatch_key')
      ),
      body := jsonb_build_object('action','sweep','limit',5),
      timeout_milliseconds := 55000
    );
  $job$
) AS shop_ai_review_cron_job_id;
