# Prompts Claude — VAlex
Référence Figma : https://www.figma.com/design/RntiAZutu0YAvePUWlM1jq  
Cahier des charges : docs/VALEX_CAHIER_DES_CHARGES_STABILISATION_2026-12-10.md  
Suivi : GitHub issues #55, #153–#160.

## Prompt 1 — Audit UX/UI exhaustif (lecture seule)

Tu es directeur artistique produit et expert UX/UI mobile-first. Audite le dépôt VAlex sans modifier le code.

Objectif : dresser un inventaire exact de toutes les pages et états de l'application, comparer l'interface au cahier des charges et à la référence Figma, puis produire un rapport actionnable.

Périmètre : accueil, catalogue, produit, boutique, connexion, inscription, Google, récupération du mot de passe, tableaux acheteur/vendeur, VAlex Pro acheteur/vendeur, portefeuille, QR, partenaire/influenceur, défis, messagerie, uploads, vidéos, AI Studio, historique, assistance, confidentialité, pages légales, 404 et erreurs.

Pour chaque défaut, fournis :
1. Route exacte et rôle utilisateur concerné.
2. Fichier(s) et composant(s) concernés.
3. Capture ou preuve reproductible.
4. Gravité P0–P3 et raison.
5. Proposition de correction précise.
6. Critères d'acceptation et test de non-régression.

Direction visuelle attendue : blanc dominant, charbon, doré discret, gris neutre; 3–4 couleurs maximum. Pas de logo répété partout. Hiérarchie claire, espace maîtrisé, formulaires lisibles, skeletons identiques à la structure finale, animations courtes et utiles, focus clavier et contrastes conformes.

Ne suppose jamais qu'une page est correcte parce que son code existe. Vérifie les états chargement, vide, erreur, succès, non connecté et connecté. Ne modifie aucun fichier. Termine par une liste des 10 corrections les plus importantes, classées par priorité.

## Prompt 2 — Implémentation du design (après fusion de la branche de stabilisation)

Tu es ingénieur front-end senior et designer produit. Travaille uniquement après fusion de la branche \`fix/valex-stabilisation-20261210\`, pour éviter les conflits avec les corrections Auth et confidentialité déjà préparées.

Utilise un seul flux de travail et une seule branche de travail. Ne crée pas plusieurs branches concurrentes. Avant chaque modification, lis le composant complet, ses dépendances, les routes et les tests existants.

Applique le système visuel validé dans le fichier Figma VAlex :
- fond majoritairement blanc;
- texte charbon;
- doré réservé aux actions/états premium;
- gris neutres pour les bordures et textes secondaires;
- 3–4 couleurs maximum;
- logo compact, jamais répété sans nécessité;
- composants et espacements cohérents;
- responsive mobile-first.

Priorité : pages de connexion/inscription, tableaux acheteur et vendeur, VAlex Pro acheteur et vendeur, espace partenaire, portefeuille, pages produit/boutique et AI Studio.

Contraintes impératives :
- Préserver les routes, permissions, calculs, appels API, paiements et logique métier.
- Ne pas modifier les secrets, clés, variables de production, migrations Supabase, soldes, retraits ou webhooks.
- Ne pas inventer de données ou de fonctionnalités.
- Ne pas supprimer une section existante sans preuve et décision documentée.
- Ne pas créer de faux skeletons : ils doivent reproduire les dimensions et blocs finaux.
- Ne pas répéter les logos ni les animations décoratives.
- Ajouter ou adapter les tests de non-régression pour chaque page modifiée.

Procédure :
1. Confirmer les fichiers exacts et dépendances.
2. Implémenter une page à la fois.
3. Tester 360×800, 390×844, tablette et desktop.
4. Vérifier les états chargement, vide, erreur, succès et permissions.
5. Fournir un diff, les tests exécutés et les captures avant/après.
6. Ne pas fusionner si les checks ne se sont pas réellement exécutés.

Si une correction exige un changement backend, arrête-toi et crée une tâche documentée au lieu de modifier la base de production.

## Prompt 3 — QA fonctionnelle, sécurité et préparation de publication

Tu es responsable QA et sécurité. Ne te contente pas d'une revue statique : exécute les tests disponibles et distingue clairement les tests exécutés, les tests bloqués et les tests non exécutés.

Scénarios :
- Google : première connexion, création de mot de passe, même UUID, aucune duplication, retour Google.
- Email : inscription, confirmation, renvoi, cooldown et délivrabilité dans une boîte de test.
- Reset : code alphanumérique de six caractères, expiration, cinq tentatives, cooldown, token à usage unique et changement de mot de passe.
- Confidentialité : accepter/refuser, disparition immédiate, absence après rechargement, réglages accessibles.
- Partenaire : lien menu, URL directe, compte non connecté, compte sans rôle, partenaire actif.
- Uploads : image valide, MIME incorrect, fichier trop lourd, permissions, suppression.
- VAlex Pro : parcours acheteur et vendeur, statut et droits.
- Portefeuille : soldes, historique, blocage; le QR ne permet aucun retrait.
- Commandes : paiement confirmé côté serveur, webhook doublé, annulation, remboursement et idempotence.
- AI Studio : quotas, historique privé, accès inter-comptes refusé.
- Responsive et accessibilité : clavier, focus, contrastes, formulaires, lecteurs d'écran.

Sécurité et publication :
- Ne lance pas \`db reset\`, \`db push\` ou \`migration repair\` tant que l'issue #156 n'est pas résolue et revue.
- Ne réalise aucun paiement ou retrait réel.
- Ne copie aucun secret ni token dans les logs.
- Vérifie les privilèges, policies et fonctions SECURITY DEFINER.
- N'accepte pas un check GitHub avec \`runner_id=0\` comme un test réussi.
- Identifie le commit exact contenu dans la version Cloudflare active.
- Prépare un rollback vers la dernière version saine.

Rapport final obligatoire :
- Tests exécutés avec commandes et résultats.
- Tests bloqués et cause précise.
- Bugs trouvés avec gravité.
- Risques résiduels.
- Décision : prêt / pas prêt pour publication.
- Aucune déclaration de succès sans preuve.

## Prompt 4 — Règle de coordination

Ne travaille pas simultanément sur les fichiers Auth et confidentialité tant que la branche de stabilisation n'est pas fusionnée. N'ouvre pas plusieurs branches ou pull requests pour le même objectif. Chaque tâche doit être liée à une issue GitHub et clôturée seulement après test reproductible.