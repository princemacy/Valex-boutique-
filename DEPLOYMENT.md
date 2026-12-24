# Déploiement et retour arrière

## Déploiement normal

Le site est servi par le Worker Cloudflare `valexboutique` en mode Workers
Static Assets, sur `https://valexboutique.store`.

Le déploiement de production est assuré par **Cloudflare Workers Builds**,
relié au dépôt public `princemacy/Valex-boutique-` et à la branche `main`.

1. Le travail se fait sur une branche, puis en pull request vers `main`.
2. La pull request exécute `.github/workflows/verify.yml` :
   - `npm run check` : aucun secret, hash CSP synchronisé, syntaxe ;
   - `npm test` : tests unitaires ;
   - `npm run dry-run` : configuration Workers à blanc.
3. Après merge ou push sur `main`, Cloudflare Workers Builds construit et
   déploie automatiquement le Worker. GitHub Actions ne déploie pas.
4. Une branche de travail ou une pull request non fusionnée ne déclenche
   aucun déploiement de production : Workers Builds surveille `main`.
5. Aucun secret Cloudflare n'est stocké dans GitHub Actions pour ce dépôt
   public. Le jeton de build est géré côté Cloudflare. Ne copiez jamais un
   secret du dépôt privé vers ce dépôt public.

Le 25 novembre 2026, le Worker `valexboutique` était relié à ce dépôt avec
`auto_build_enabled = true`, la commande de déploiement `npx wrangler deploy`
et un jeton de build déjà configuré côté Cloudflare. Le commit `44bea72`
possède un contrôle `Workers Builds: valexboutique` terminé avec succès dans
l'historique GitHub. Ce mécanisme reste la seule voie de déploiement normale.

## Vérification après publication

- `https://valexboutique.store/` répond 200.
- L'en-tête `Content-Security-Policy` contient le hash du script inline publié
  et `https://accounts.google.com` pour Google Identity Services.
- `https://valexboutique.store/sitemap.xml`, `robots.txt`, `manifest.json` et
  `sw.js` répondent 200.
- `/_worker.js`, `/_headers` et `/.assetsignore` répondent 404.
- Une route inconnue (`/b/inconnu`, `/p/inconnu`) répond une vraie page 404.
- Le parcours connexion, catalogue, panier et commande est contrôlé sans créer
  de commande, paiement, boutique, produit ou avis fictif.
- La version Worker affichée dans Cloudflare correspond au commit de `main`
  attendu. En cas de doute, comparer le contenu publié et l'historique des
  versions avant toute nouvelle modification.

## Retour arrière

Cloudflare conserve les versions précédentes du Worker.

1. Ouvrir le tableau de bord Cloudflare du compte
   `19c96ea9b10d531ca3677e7bd3ee92a1`.
2. Workers & Pages > `valexboutique` > Deployments (ou Versions).
3. Choisir la dernière version dont le site public était vérifié.
4. Utiliser l'action de retour arrière vers cette version.
5. Vérifier immédiatement l'accueil, la CSP, le catalogue et une route produit.

Alternative en ligne de commande, si les identifiants Cloudflare sont
disponibles et après accord du propriétaire :

```bash
npx wrangler deployments list
npx wrangler rollback <version-id>
```

Ne jamais supprimer une version, une migration ou une donnée pour annuler un
déploiement. Le retour arrière porte uniquement sur la version du Worker.
Après un retour arrière, consigner la version restaurée, la raison, l'heure et
la vérification effectuée.

## En cas d'échec

- Échec de `Verify` sur une pull request : la production n'a pas changé.
- Échec de Workers Builds après un merge sur `main` : la production reste sur
  la dernière version réussie. Corriger sur une branche, puis nouvelle pull
  request.
- Si le site public ne correspond pas au commit attendu, appliquer le retour
  arrière ci-dessus, puis corriger sur une branche.
- Ne jamais ajouter un second système de déploiement concurrent, ni un
  workflow GitHub qui exécute `wrangler deploy` sans autorisation explicite.


## Stockage vidéo R2

Le bucket R2 **valexboutique** existant est lié au Worker par **MEDIA_BUCKET**. Les nouveaux fichiers utilisent **videos/staging/** (privé) puis **videos/public/** (approuvé). Ne rendez pas le bucket entier public et n’activez pas le domaine **r2.dev** : le Worker **valexboutique** sert les vidéos approuvées via **/media/videos/<user-id>/r2-<uuid>.<mp4|webm|mov>**.

Les routes serveur **/api/media/video/** vérifient la session Supabase et les enregistrements **media_assets** ou **video_posts**. Les octets sont téléversés directement du navigateur vers le Worker puis R2, sans passer par Supabase Storage. Supabase conserve les réservations de quota et les métadonnées de modération. Les anciennes vidéos sans préfixe **r2-** gardent leur lecture Supabase pendant la migration.

Vérifications après déploiement :
- Une vidéo libre passe par **/api/media/video/upload**, reste privée pendant le contrôle IA puis devient lisible depuis **/media/videos/** si elle est approuvée.
- Une vidéo produit suit la même séquence après **storage_claim** et reste rattachée à **media_assets** et **products.video_path**.
- Une vidéo en attente est lisible dans le QG uniquement via une requête authentifiée ; une URL publique directe ne doit pas fonctionner.
- La lecture publique doit répondre aux requêtes **Range** avec **206 Partial Content** et **Content-Range**.


## Indexation publique et assistants IA

La documentation publique est publiée aux adresses suivantes :

- `https://valexboutique.store/documentation/` : index humain des pages officielles.
- `https://valexboutique.store/llms.txt` : index synthétique destiné aux assistants.
- `https://valexboutique.store/llms-full.txt` : documentation détaillée destinée aux systèmes capables de lire du texte brut.
- `https://valexboutique.store/robots.txt` : règles d'exploration du domaine principal.
- Chaque sous-domaine documentaire possède son propre `/robots.txt` et `/sitemap.xml`.

Le Worker autorise les agents publics de recherche et de consultation documentés par OpenAI, Anthropic, Perplexity et Kimi, ainsi que Googlebot et Google-Extended. Les règles interdisent toujours les chemins privés connus (`/qg`, `/rest`, `/auth`, `/functions`). Le groupe générique autorise les autres robots qui respectent `robots.txt`. Les sous-domaines documentaires ne servent que leur page publique et leurs assets autorisés.

### Soumettre les sitemaps dans Google Search Console

La propriété de domaine `sc-domain:valexboutique.store` doit recevoir les sitemaps publics suivants. Soumettre chaque URL individuellement dans Search Console si elle n'est pas déjà enregistrée :

1. `https://valexboutique.store/sitemap.xml`
2. `https://apropos.valexboutique.store/sitemap.xml`
3. `https://aide.valexboutique.store/sitemap.xml`
4. `https://achats.valexboutique.store/sitemap.xml`
5. `https://vendeurs.valexboutique.store/sitemap.xml`
6. `https://conditions.valexboutique.store/sitemap.xml`
7. `https://confidentialite.valexboutique.store/sitemap.xml`
8. `https://cookies.valexboutique.store/sitemap.xml`
9. `https://securite.valexboutique.store/sitemap.xml`

Après publication, vérifier les URL importantes par inspection d'URL dans Search Console. Un sitemap accepté ne signifie pas que toutes ses URL seront indexées immédiatement. Google garde le contrôle de l'exploration, de la sélection canonique et de l'indexation.

La soumission effective d'un sitemap et la demande d'exploration se font dans Search Console. Ne jamais déclarer une URL indexée sur la seule base de son ajout au sitemap.
