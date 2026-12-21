-- VAlex: la vue publique du catalogue applique maintenant les droits (RLS) de l'appelant.
-- Efface l'alerte critique Supabase "security_definer_view" sur public.catalog_products.
-- Teste avant application: memes lignes et meme contenu pour anon et authenticated.
-- Retour arriere: ALTER VIEW public.catalog_products RESET (security_invoker);
ALTER VIEW public.catalog_products SET (security_invoker = true);
