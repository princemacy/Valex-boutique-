# VAlex Boutique

Place de marché haïtienne : boutiques examinées avant publication, checkout centralisé configuré en mode live, code de réception, messagerie privée et VAlex Intelligence.
Le checkout est activé dans la configuration de production ; aucune transaction réelle n'a été lancée pendant cet audit, donc le parcours paiement-webhook reste à confirmer par un test contrôlé.

Ce dépôt est la source officielle de publication du site. Le dépôt privé
`princemacy/Valex-boutique` reste privé et ne sert jamais de source de
publication.

## Architecture de publication

Le site est publié sur **Cloudflare Workers Static Assets**.

- `site/` contient les fichiers publics : page principale, modules JavaScript,
  images, manifeste et service worker. Les pages d’information sont isolées sur
  leurs sous-domaines dédiés (dont apropos.valexboutique.store) ; la FAQ reste sur le site principal.
- `site/_worker.js` est le **point d'entrée serveur** déclaré par
  `wrangler.toml` (`main`). Il rend les pages produit et boutique lisibles par
  Google et les aperçus WhatsApp, génère `sitemap.xml` et `robots.txt`,
  applique les en-têtes de sécurité et les pages d'erreur 400 à 503.
- `site/.assetsignore` exclut `_worker.js` et `_headers` des assets publics.
  Le code serveur est déployé comme Worker, jamais servi comme fichier.

### Correction de l'erreur `_worker.js`

La publication échouait avec :

```
Uploading a Pages _worker.js file as an asset.
This could expose your private server-side code to the public Internet.
```

Cause réelle : le dossier `site/` était traité comme un dossier d'assets et
`site/_worker.js` était envoyé comme fichier public. La correction conserve le
Worker comme composant serveur et l'exclut des assets avec
`site/.assetsignore` :

```
_worker.js
_headers
.assetsignore
```

La configuration `wrangler.toml` déclare explicitement :

```toml
main = "site/_worker.js"

[assets]
directory = "./site"
binding = "ASSETS"
run_worker_first = true
not_found_handling = "none"
```

`run_worker_first = true` garantit que le Worker applique les en-têtes de
sécurité et le rendu SEO avant de servir un asset. Aucune protection de
sécurité n'a été désactivée.

## Publication

Le déploiement de production est assuré par **Cloudflare Workers Builds**,
relié au dépôt public `princemacy/Valex-boutique-` et à la branche `main`.
Après un merge ou un push sur `main`, Cloudflare construit et déploie le
Worker `valexboutique`. Les branches de travail et les pull requests ne
déploient jamais la production.

Le workflow `.github/workflows/verify.yml` ne publie pas. Il vérifie :

- `npm run check` : aucun secret, hash CSP synchronisé, syntaxe ;
- `npm test` : tests unitaires ;
- `npm run dry-run` : configuration Workers à blanc.

Aucun secret Cloudflare n'est stocké dans GitHub Actions pour ce dépôt public.
Ne copiez jamais un secret du dépôt privé. Le jeton de build Workers est géré
côté Cloudflare.

Commandes locales équivalentes :

```bash
npm ci
npm run check
npm test
npm run dry-run
```

Voir `DEPLOYMENT.md` pour la vérification et le retour arrière.

## Sécurité

- TLS minimum 1.2 ; HSTS activé pour un an, sous-domaines inclus.
- Cloudflare Managed Free Ruleset activé (44 règles gérées).
- `workers.dev` et les previews sont désactivés dans Cloudflare et Wrangler.
- L'ancien panneau public d'affichage des erreurs JavaScript a été supprimé ;
  les scripts modifiés sont versionnés pour éviter le cache obsolète.
- Aucune clé `service_role`, aucun secret Cloudflare, GitHub, Supabase,
  ou fournisseur de paiement n'est stocké dans ce dépôt.
- Seule la clé publique Supabase (`sb_publishable_...`) peut être visible ;
  elle reste soumise aux politiques RLS.
- Les secrets de production restent dans Cloudflare, Supabase Vault et les
  champs sécurisés du QG. Aucun secret ne doit être collé dans une conversation.
- Les fonctions d'administration sont protégées côté serveur par
  l'authentification Supabase et les contrôles de rôle/MFA.

## Domaine

Le domaine officiel est `https://valexboutique.store`. Les routes publiques
`workers.dev` et les URLs de preview sont désactivées ; les tests et la
publication utilisent le domaine officiel ou l'environnement de développement.

## État

Le dépôt public est la source de vérité de production. Au 6 décembre 2026 :
- Cloudflare Worker `valexboutique` : dernière version publiée à 100 %.
- Supabase Edge Function `valex-ai` : version 30 active, JWT obligatoire.
- Le workflow GitHub `Verify` est vert (tests, anti-secrets/CSP, syntaxe,
  audit de dépendances, Deno et dry-run Wrangler).

## VAlex Intelligence

- Les clients voient les personas VAlex, jamais les noms des fournisseurs,
  modèles, clés ou routes internes.
- Maky et Vira sont les assistants standard ; Macy et Ulyss sont Pro et
  contrôlés par le serveur selon le rôle et l'abonnement.
- Les tarifs IA sont déterminés côté serveur : Maky/Vira utilisent le tarif
  standard, Macy coûte 4 crédits et Ulyss 12 crédits par demande.
- Les secrets sont stockés dans Supabase Vault ou les secrets Edge, jamais
  dans le HTML, le JavaScript public ou les réponses clientes.
- Le QG dispose d'un diagnostic des connexions sans génération facturée et
  d'un formulaire OpenCode réservé à l'administrateur avec MFA.


## Vidéos et Cloudflare R2

Les nouvelles vidéos ne sont plus téléversées dans Supabase Storage. Le bucket R2 existant **valexboutique**, lié au Worker par **MEDIA_BUCKET**, reçoit les fichiers sous deux préfixes :

- **videos/staging/** : fichiers privés avant et pendant la modération.
- **videos/public/** : fichiers approuvés, servis par le Worker sur **/media/videos/** avec prise en charge des requêtes HTTP Range.

Supabase conserve les données métier (auteur, boutique, produit, quotas, état de modération, commentaires, favoris et relations). Les vidéos anciennes qui résident encore dans Supabase restent lisibles ; les nouveaux chemins **r2-UUID.extension** sont servis depuis R2.

L’envoi direct au bucket R2 n’est pas exposé au navigateur. Le navigateur envoie le fichier au Worker authentifié ; le Worker vérifie la session et la ligne métier avant d’écrire dans le préfixe privé. La publication est possible uniquement après que la fonction de modération a marqué le média comme approuvé ou publié. Le bucket ne possède pas de domaine public R2 : les lectures publiques passent par le Worker, qui vérifie les métadonnées de visibilité.


## Documentation publique et découverte par les IA

Le site publie une documentation publique séparée des notes techniques internes :

- `/documentation/` : index humain des pages officielles ;
- `/llms.txt` : index synthétique pour les moteurs et assistants ;
- `/llms-full.txt` : documentation détaillée en texte brut ;
- `/robots.txt` et `/sitemap.xml` : règles et inventaire des contenus publics du domaine principal.

Les pages documentaires dédiées aux sous-domaines (`apropos`, `aide`, `achats`, `vendeurs`, `conditions`, `confidentialite`, `cookies`, `securite`) exposent elles aussi leurs propres `robots.txt` et `sitemap.xml`. Ne pas publier le carnet de bord technique, les secrets, les informations clients ou les procédures internes dans les documents IA publics.
