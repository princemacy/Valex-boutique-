# VAlex — Contrat backend manquant : missions publiques et privées

Statut au 14 décembre 2026. Document de cadrage frontend/backend fondé sur les décisions consolidées dans `docs/INFLUENCER_MISSIONS_DECISIONS_2026-12-14.md`.
Aucun nom de RPC ou de table n'est prescrit ici. Les opérations décrites sont des contrats fonctionnels attendus ; le backend doit définir les interfaces réelles, les contrôles d'accès et les écritures comptables.

## 1. Constat dans le dépôt

- Le frontend audité utilise actuellement le module de campagnes à paliers `site/influencer-challenges.js` et les tables `influencer_campaigns`, `influencer_campaign_tiers` et `influencer_campaign_participations`.
- La migration `supabase/migrations/20261211170042_influencer_tiered_campaigns.sql` décrit un modèle différent : paliers de vues prédéfinis, plusieurs récompenses par campagne, frais de publication et commission configurée à 10 %, avec un suivi centré sur TikTok.
- Ce modèle de campagnes à paliers n'est pas équivalent aux missions publiques à gagnant unique ni aux missions privées individuelles décidées le 14 décembre.
- Aucun contrat frontend/API explicite pour les missions privées boutique → influenceur n'a été identifié dans les modules audités.
- Le programme partenaire vendeur/influenceur utilise ses propres invitations, contrats, permissions et commissions. Il doit rester distinct des missions.

**Règle :** ne pas transformer silencieusement les campagnes à paliers en missions publiques/privées, ne pas afficher les campagnes existantes comme si elles respectaient les nouvelles règles, et ne pas changer les taux du module existant dans cette mission.

## 2. Missions publiques — opérations attendues

Le backend doit permettre, avec autorisation vérifiée côté serveur :

1. Créer un brouillon de mission avec boutique, récompense, objectif de vues, plateformes choisies (TikTok, YouTube, Facebook), conditions et date limite.
2. Préfinancer intégralement la récompense avant publication et réserver les fonds dans un compartiment comptable distinct par mission.
3. Publier et lister les missions publiques, y compris pour les visiteurs non connectés ; la soumission reste réservée aux influenceurs admissibles avec profil complété.
4. Modifier récompense, objectif et échéance seulement avant la première soumission d'un lien vidéo. Après cette soumission, ces paramètres sont verrouillés et la mission ne peut plus être annulée par le vendeur.
5. Enregistrer plusieurs vidéos par influenceur et par mission. Chaque vidéo doit conserver sa plateforme, son lien, sa date, ses mesures, ses vérifications et son état de modération.
6. Suivre les vues séparément pour chaque vidéo et plateforme. Ne jamais additionner les vues de plusieurs vidéos ou plateformes pour atteindre un objectif.
7. Interroger les sources sociales autorisées de façon périodique. Si les vues ou l'identité du compte ne sont pas vérifiables, afficher un état non confirmé ; ne pas inventer de statistiques.
8. Conserver l'heure d'observation des franchissements de seuil. Le premier candidat éligible est déterminé par le moment où l'objectif a été atteint, pas simplement par l'ordre de soumission ou de modération.
9. Soumettre les vidéos à une validation humaine. Toute acceptation ou tout rejet exige une justification écrite. Un rejet rend le candidat suivant potentiellement éligible.
10. Garantir un seul gagnant par mission publique. Après validation humaine finale, créditer 95 % à l'influenceur et comptabiliser 5 % pour VAlex.
11. À expiration sans gagnant confirmé, restituer 95 % de la réserve à la boutique et comptabiliser 5 % pour VAlex. Les réserves, commissions, paiements et remboursements doivent être idempotents et auditables.

Le modèle multi-plateforme utilise le même seuil par vidéo et par plateforme. L'interface doit afficher les conditions complètes avant soumission.

## 3. Missions privées — opérations attendues

Chaque invitation et mission privée est individuelle et indépendante :

1. Une boutique sélectionne un influenceur et envoie une invitation privée. Les invitations groupées restent des dossiers séparés.
2. L'influenceur voit uniquement ses propres propositions privées ; les autres influenceurs ne voient pas ces missions. Les administrateurs VAlex peuvent les consulter.
3. L'influenceur peut accepter, refuser ou négocier individuellement la récompense et les conditions. Kanel peut conseiller les deux parties, sans accepter ni décider à leur place.
4. La boutique et l'influenceur doivent parvenir à un accord explicite sur les conditions finales.
5. Chaque mission est préfinancée séparément avant activation ; aucun budget global partagé ne remplace les réserves individuelles.
6. Chaque mission conserve son propre objectif, ses plateformes, ses vidéos, son délai, son état, son financement et son historique.
7. La mission n'est pas une compétition : aucun classement ni gagnant unique entre les invités.
8. La commission VAlex est de 5 % ; l'influenceur reçoit 95 % nets lorsque l'objectif est atteint et la vidéo validée humainement.
9. Si l'influenceur abandonne avant le début du travail, rembourser 100 % à la boutique et ne retenir aucune commission de mission.
10. Si la mission expire sans atteindre l'objectif, l'influenceur ne reçoit rien ; rembourser 95 % à la boutique et comptabiliser 5 % pour VAlex.
11. Une prolongation doit être acceptée par les deux parties et enregistrée avant l'expiration. Si la récompense ne change pas, aucun nouveau financement n'est requis. Une hausse de récompense exige l'accord de l'influenceur et le préfinancement du supplément avant activation.
12. Si le travail a commencé mais que l'objectif n'est pas atteint, aucune récompense n'est due selon la règle confirmée ; l'état de début du travail doit donc être prouvable et auditable.

## 4. Réputation, sanctions et contrôle humain

Le backend et les interfaces doivent permettre :
- statistiques sociales uniquement lorsqu'elles proviennent de sources réellement accessibles ;
- indice de fiabilité, facteurs et anomalies clairement séparés d'une conclusion de fraude ;
- contestation officielle et réévaluation humaine par l'équipe VAlex ;
- historique des sanctions, motifs, dates, durées et résultats d'appel ;
- aucune sanction automatique fondée uniquement sur un score ou une anomalie non confirmée ;
- avis uniquement après une mission réellement réalisée, avec examen humain des signalements.

## 5. Contrats transversaux indispensables

- Lecture et écriture cloisonnées par utilisateur, boutique, influenceur, mission et rôle d'administration.
- Vérification serveur des permissions à chaque opération ; le frontend ne constitue jamais une autorité.
- Réserve, commission, récompense, remboursement et retrait tracés par écritures comptables idempotentes.
- Historique d'audit non modifiable par les rôles de modération et de support.
- Provenance et horodatage des mesures de vues, source sociale, plateforme et résultat de vérification.
- Expiration, prolongation, abandon, rejet, gagnant et remboursement représentés par des transitions serveur explicites.
- Aucun calcul financier d'autorité dans le navigateur ; les montants nets, commissions et remboursements viennent du serveur.

## 6. Questions techniques bloquantes

Les décisions consolidées signalent encore des points à vérifier avant activation :
- accès officiel ou fournisseur autorisé aux vues publiques TikTok, YouTube et Facebook, sans connexion obligatoire du compte influenceur ;
- précision temporelle du franchissement d'objectif lorsque le suivi est périodique ;
- règle si un objectif est atteint avant échéance mais attend encore la validation humaine ;
- preuve fiable du début du travail pour le remboursement intégral d'un abandon précoce ;
- limites de fichiers, conservation, délais d'appel et contrôles adaptés aux participants de 16–17 ans.

Tant que ces contrats et preuves ne sont pas disponibles, l'interface doit afficher la fonctionnalité comme indisponible ou en attente, sans faux compteurs, faux soldes, faux gagnants ni faux paiements.

## 7. Précisions complémentaires du cahier maître (annexe consolidée du 14 décembre)

### Public
- Aucun minimum ou maximum n'est imposé à la récompense, à l'objectif de vues ou à l'échéance.
- Les missions sont visibles publiquement, même sans compte. Un compte influenceur et un profil complété sont nécessaires pour soumettre un lien.
- Le nombre de participants est illimité ; un influenceur peut participer à plusieurs missions en parallèle et soumettre plusieurs vidéos pour une mission.
- Le vendeur ne peut pas participer à sa propre mission, y compris avec un compte secondaire.
- Après rejet humain d'une vidéo, l'influenceur peut soumettre une autre vidéo sans limite tant que la mission est active.
- La participation commence à la première soumission de lien vidéo. Après cela, le vendeur ne peut plus modifier les paramètres ni annuler la mission.
- Les 95 % nets sont crédités immédiatement au solde disponible après validation humaine finale.

### Privé
- Une boutique peut envoyer des invitations groupées, mais chaque invitation reste un dossier individuel et indépendant.
- Seul l'influenceur invité et l'administration VAlex voient la mission privée.
- Après un refus, la boutique peut inviter un autre influenceur. Kanel peut recommander des remplaçants sans imposer le choix.
- Aucune récompense n'est due si l'objectif n'est pas atteint, même si la production de la vidéo a commencé ou est terminée.
- Une prolongation peut être demandée par la boutique ou l'influenceur avant expiration ; elle exige l'accord des deux parties. Une hausse de récompense exige le préfinancement du supplément ; les anciennes conditions restent actives jusqu'à l'accord mutuel.

### Profil, réputation et contrôle humain
- Âge minimum influenceur : 16 ans ; profil complété avant soumission.
- L'influenceur choisit la visibilité de son historique et de ses revenus cumulés.
- Après mission terminée, le vendeur peut noter l'influenceur de 1 à 5 étoiles et commenter ; seuls les vendeurs ayant réellement travaillé avec lui peuvent le noter. L'influenceur peut répondre publiquement.
- L'influenceur peut aussi noter une boutique de 1 à 5 étoiles et commenter ; les signalements sont examinés humainement, sans suppression automatique.
- Sanctions pour fraude confirmée : 7 jours à la première infraction, 30 jours à la deuxième, 90 jours à la troisième, décision de l'administrateur principal à la quatrième. Un soupçon ou un score faible ne constitue pas une preuve.
- Appel possible auprès de VAlex ; réévaluation officielle du score par l'équipe humaine.
- Rôles d'administration distincts : administrateur principal, modérateur missions et support client. Les modérateurs/support ne peuvent pas modifier le journal d'audit.

### Notifications et portefeuille
- Les notifications d'événements de mission sont une famille distincte des alertes IA Acheteur Q149. Le cahier maître prévoit app, e-mail et push pour participation, soumission, objectif atteint, acceptation/rejet, victoire, crédit de récompense, expiration et remboursement.
- La commission de mission de 5 % est distincte des frais de retrait du portefeuille. Le cahier maître mentionne des frais de retrait et un minimum, mais une divergence documentaire subsiste sur certains frais de portefeuille ; le frontend ne doit coder aucun taux en dur et doit afficher la valeur serveur.
- Les réserves de mission sont distinctes du solde bloqué général du portefeuille. Tous les financements, commissions, paiements et remboursements doivent être auditables et idempotents.
- Le programme partenaire boutique/influenceur reste distinct : contrats par boutique, permissions individuelles, révocations et historique des commissions ne doivent pas être confondus avec les missions publiques ou privées.
