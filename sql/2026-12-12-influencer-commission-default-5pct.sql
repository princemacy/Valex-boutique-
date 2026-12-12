ALTER TABLE public.influencer_program_config
  ALTER COLUMN seller_commission_rate_bps SET DEFAULT 500;
NOTIFY pgrst, 'reload schema';