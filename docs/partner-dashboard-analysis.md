# VAlex — Espace partenaires : architecture, indicateurs et constats

## Objectif produit
Créer une zone dédiée au programme de collaboration vendeur → partenaire, séparée du programme Influenceur/Ambassadeur historique. L’espace s’adapte au rôle réel du compte : propriétaire de boutique, partenaire ou compte cumulant les deux rôles.

## Parcours et modules livrés dans cette proposition
- **Vue d’ensemble** : partenariats actifs, invitations en attente, ventes attribuées, commissions en attente et commissions créditées.
- **Mode vendeur** : création d’invitations par boutique et e-mail, état/expiration des invitations, annulation, liste des contrats, gestion des permissions et révocation.
- **Mode partenaire** : boutiques liées, conditions et échéances contractuelles, historique des commissions, lien vers le portefeuille VAlex.
- **Acceptation d’invitation** : page dédiée depuis le lien e-mail; affiche le taux de 5 %, la durée de 365 jours, le principe « permissions initiales : aucune » et le choix accepter/refuser.
- **Analyses calculées** : taux d’acceptation à partir des invitations enregistrées, échéances sous 30 jours, dette de remboursement éventuelle et boutique ayant le plus de commissions nettes dans l’historique retourné.

## Définitions exactes des indicateurs
- **Partenariat actif** : contrat en état active dont ends_at est dans le futur.
- **Invitation en attente** : invitation pending dont expires_at est dans le futur.
- **Ventes attribuées** : nombre distinct de commandes présentes dans le registre des commissions du contrat partenaire; ce n’est pas le total des commandes de la boutique.
- **Commission en attente** : montant commission moins reversals/offsets, statut pending; non encore libéré dans le portefeuille.
- **Commission créditée** : statut available avec ledger_tx_id présent; cela confirme une écriture VAlex, pas un retrait externe.
- **Boutique la plus contributive** : somme nette des commissions affichées par boutique, pas le chiffre d’affaires brut.
- **Taux d’acceptation** : invitations acceptées / invitations émises; l’indicateur peut être bas au lancement et ne constitue pas une mesure de qualité du partenaire.
- **Dette de remboursement** : dette enregistrée après reversal d’une commission déjà payée; elle est compensée sur les commissions futures conformément au grand livre.

## Sécurité et confidentialité
- Les totaux et l’historique de commissions sont servis par des RPC SECURITY DEFINER qui vérifient auth.uid() et filtrent soit partner_id, soit seller_id. Le client ne reçoit pas d’accès SELECT direct à la table de commissions.
- Les données de commande client, adresses, références privées et paiements ne sont pas retournées.
- L’invitation repose sur un jeton à usage unique; seul son hash est conservé en base. Le lien e-mail est envoyé via la fonction serveur existante.
- Les permissions sont validées par RPC et commencent à zéro. La révocation coupe les permissions côté serveur.
- Les commissions VAlex 0,50 % et partenaire 5 % restent deux postes distincts; le tableau de bord ne les additionne pas pour présenter un « taux partenaire ».

## Constats et limites
1. L’ancien espace Influenceur/Ambassadeur reste intact; le nouveau dashboard possède son propre itinéraire et son entrée de menu.
2. Le dashboard n’invente pas de ventes, d’engagement social ou de conversions publicitaires : seuls les agrégats du registre VAlex sont montrés.
3. L’interface présente une analyse des données disponibles, mais ne remplace pas le contrat, le registre comptable ou les décisions d’accès serveur.
4. Le renouvellement est explicitement signalé comme une action à préparer; aucun renouvellement automatique n’est promis.
5. Les tests CI couvrent la syntaxe SQL, la vérification du dépôt et les assertions statiques. Ils ne simulent pas un compte vendeur/partenaire connecté ni un e-mail réel.

## Déploiement
La migration RPC doit être appliquée à Supabase avant que la nouvelle interface soit publiée sur le Worker. Le workflow GitHub de vérification doit être vert. Les tests fonctionnels avec des comptes VAlex réels restent à effectuer par le propriétaire du site.
