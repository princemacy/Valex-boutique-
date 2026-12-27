# VAlex — console QG privée

Dernière mise à jour : 27 décembre 2026.

Le QG privé reste un Worker Cloudflare distinct du site public : `valex-qg`, servi sur `https://qg.valexboutique.store/` et protégé par Cloudflare Access. Supabase Auth vérifie l’identité, le rôle administrateur et le niveau AAL2. Le code du Worker est versionné dans le dépôt privé `princemacy/Valex-boutique`, sous `qg/worker.js`.

## Modules synchronisés

Le tableau de bord garde les modules existants (comptes, boutiques, catalogue, commandes, finances, portefeuilles, retraits, litiges, service client, modération, publicités, VAlex Pro, influenceurs, ambassadeurs, partenaires, IA, sécurité et services) et ajoute :

- Paiements & notifications : intentions, webhooks, remboursements, file d’envoi et livraisons.
- Campagnes & flux : sponsorisation, audit des clics, boosts et étapes de distribution.
- Communauté & vidéos : signalements de messagerie et modération vidéo.
- API & intégrations : métadonnées des clés de publication, journal d’usage et découverte d’images.
- Médias & validation IA : état des fichiers, quarantaine et tâches de validation de boutiques.
- Livraison & relais : tarifs inter-départements et points relais.

La rubrique Partenaires intègre aussi les demandes, contre-propositions, renouvellements, suspensions et évènements de négociation. La rubrique Sécurité ajoute la liste des membres d’équipe et leur état MFA.

## Sécurité et limites

- Les nouvelles données administratives transitent par `admin_qg_extended_ops`, contrôlée côté SQL par `is_admin()` (rôle admin/owner, AAL2 et session non révoquée).
- Les clés API sont limitées à leurs métadonnées : préfixe, libellé, scopes, état et dernière utilisation. Les hashes et secrets ne sont jamais renvoyés.
- Les payloads bruts des webhooks ne sont pas affichés.
- Les décisions de signalement et de vidéo utilisent des RPC dédiées, limitées aux états autorisés et inscrites dans `admin_logs`. Le QG peut placer une vidéo en revue technique privée ou la refuser ; il ne peut pas la passer directement à `published`. La publication reste réservée au pipeline R2/IA qui prépare effectivement l’objet public.
- L’annulation d’un clic sponsorisé peut affecter le ledger ; elle nécessite une raison et une confirmation dans le QG.
- Les inventaires média ne publient ni ne suppriment de fichiers. Les aperçus privés vidéo passent par `valex-qg-video-preview` : JWT Supabase vérifié, `is_admin()`/AAL2, contrôle du propriétaire R2, états vidéo autorisés, limite 30 Mo et retour des octets en `private, no-store`. Aucun lien signé n’est exposé.
- Les réglages de sponsorisation, du flux, des routes et des relais sont en lecture seule dans cette première synchronisation.

## Déploiement et vérifications

Le Worker privé est mis à jour par upload de module Cloudflare ; le déploiement du 27 décembre 2026 est confirmé à 100 % sur le domaine personnalisé. La fonction Edge `valex-qg-video-preview` est active avec `verify_jwt=true` et son propre contrôle `is_admin()`. Les migrations Supabase sont versionnées avec leurs identifiants distants. Le workflow privé `QG Worker checks` vérifie la syntaxe du module, du JavaScript HTML embarqué et la présence des routes/RPC attendues.

Une recette visuelle dans le navigateur administrateur reste nécessaire pour confirmer les parcours interactifs sur un compte réel avec Cloudflare Access et MFA.


## Évaluations de réception des commandes

La section Commandes affiche aussi les évaluations de réception enregistrées après la livraison confirmée. La RPC dédiée retourne la note, le commentaire, la référence de commande, la boutique et l'auteur, après contrôle administrateur AAL2. La table privée n'est jamais interrogée directement depuis le navigateur.
