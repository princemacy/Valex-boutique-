-- Keep Data API grants aligned with the existing RLS policies.
GRANT SELECT ON TABLE public.reviews, public.shop_reviews TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.reviews, public.shop_reviews TO authenticated;

-- Anonymous users may not write to username history.
REVOKE INSERT, UPDATE, DELETE ON TABLE public.username_history FROM PUBLIC, anon;
