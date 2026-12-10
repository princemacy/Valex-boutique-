-- Favorites are private account data. The UI only queries them after Auth.
-- Remove the anonymous table-level read privilege as defense in depth.
REVOKE SELECT ON TABLE public.favorites FROM anon;
