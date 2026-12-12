-- Restore the intended invoker security mode on the public catalog view.
-- The original migration declared this option, but production currently has reloptions=NULL.
-- Underlying tables already grant SELECT to anon/authenticated and enforce their RLS policies.
ALTER VIEW public.catalog_products SET (security_invoker = true);
