-- Idempotency for buyer wallet top-ups: a retry must reuse the same
-- provider checkout session instead of creating a second charge.
ALTER TABLE public.buyer_wallet_topups
  ADD COLUMN IF NOT EXISTS idempotency_key text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.buyer_wallet_topups'::regclass
      AND conname = 'buyer_wallet_topups_idempotency_key_format'
  ) THEN
    ALTER TABLE public.buyer_wallet_topups
      ADD CONSTRAINT buyer_wallet_topups_idempotency_key_format
      CHECK (
        idempotency_key IS NULL OR
        (length(idempotency_key) BETWEEN 12 AND 120
         AND idempotency_key ~ '^[A-Za-z0-9_-]+$')
      ) NOT VALID;
  END IF;
END $$;

ALTER TABLE public.buyer_wallet_topups
  VALIDATE CONSTRAINT buyer_wallet_topups_idempotency_key_format;

CREATE UNIQUE INDEX IF NOT EXISTS buyer_wallet_topups_user_idempotency_key_uq
  ON public.buyer_wallet_topups(user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

COMMENT ON COLUMN public.buyer_wallet_topups.idempotency_key IS
  'Client request idempotency key; unique per user to prevent duplicate Kobara wallet top-ups.';
