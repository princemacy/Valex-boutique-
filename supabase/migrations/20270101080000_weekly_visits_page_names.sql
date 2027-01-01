-- Noms lisibles des pages dans le résumé de la semaine.
create or replace function private.page_label(p text) returns text
language sql immutable set search_path = pg_catalog, pg_temp as $$
  select coalesce('{"home":"l’accueil","product":"la fiche produit","catalogue":"le catalogue","search":"la recherche","discover":"Explorer","shop":"la page boutique","cart":"le panier","checkout":"la commande","payment":"le paiement","order_done":"la confirmation","account":"le compte","messages":"les messages","video":"les vidéos","favorites":"les favoris","become_seller":"Devenir vendeur","assistant":"l’assistant","support":"l’assistance","help":"l’aide","orders":"les commandes","order_view":"le suivi de commande","addresses":"les adresses","wallet":"le portefeuille","seller_dashboard":"l’espace vendeur","page_404":"une adresse inexistante"}'::jsonb ->> p, p, 'une page inconnue')
$$;
revoke all on function private.page_label(text) from public, anon, authenticated;
do $m$
declare d text := pg_get_functiondef('private.build_weekly_visit_report(timestamptz,timestamptz)'::regprocedure);
begin
  if position('page_label' in d) > 0 then return; end if;
  if position('      r.route, r.n, case' in d) = 0 or position('en moyenne.'', r.route, r.s)' in d) = 0
     or position('coalesce(route,''page inconnue'') route' in d) = 0 then raise exception 'repère introuvable'; end if;
  d := replace(d, '      r.route, r.n, case', '      private.page_label(r.route), r.n, case');
  d := replace(d, 'en moyenne.'', r.route, r.s)', 'en moyenne.'', private.page_label(r.route), r.s)');
  d := replace(d, 'coalesce(route,''page inconnue'') route', 'route');
  execute d;
end $m$;
