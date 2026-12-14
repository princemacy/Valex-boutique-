# IA Acheteur — contrat backend manquant

Statut au 2026-12-14. Le frontend n'invente aucun nom de RPC ni de donnée.
Chaque fonction ci-dessous reste « Indisponible » dans \`site/ai-buyer-dashboard.js\` tant que le backend ne la fournit pas.
Les noms sont à choisir côté backend ; seuls les paramètres et retours attendus sont décrits.
Toutes les lectures sont filtrées sur \`auth.uid()\`. Les tarifs, plafonds et taux viennent du serveur, jamais du frontend.

## Contrats déjà confirmés dans le code frontend
- \`my_credits\` : retourne les soldes par type.
- Table \`credit_packs\` : les packs actifs sont lus depuis le serveur.
- Fonction \`valex-ai\`, tâche \`persona_status\` : retourne les droits Pro et les coûts.
- Tables \`ai_conversations\` et \`ai_conversation_messages\` : historique des conversations.

## 1. Historique des crédits
- Entrée : pagination.
- Retour : mouvements (date, libellé, delta, solde après), crédits expirés, prochaine date de renouvellement.

## 2. Alertes de prix et produits surveillés
- Créer/modifier/supprimer une surveillance : produit, prix cible, pourcentage minimal de baisse.
- Lister : état (\`surveillé\`, \`suspendu\`, \`repris\`), limite du plan, dernier contrôle.
- Historique de prix : points avec source et date, minimum/maximum, date de dernière vérification.
- Fraîcheur : champ indiquant si prix et stock sont confirmés ou anciens ; conserver plusieurs sources et leurs dates.
- Q160 : suspendre toutes les surveillances lorsque le solde est insuffisant ; les produits restent conservés et la reprise intervient lorsque le solde redevient suffisant. Cette règle doit être appliquée côté serveur.

## 3. Mémoire et préférences (lecture seule)
- Retour : entrées de mémoire et préférences du compte.
- Aucune écriture ni suppression exposée au client ni à l'IA.
- Jamais transmises aux boutiques.

## 4. Profils de comportement
- Profils : Expert, Conseiller, Assistant discret, Commercial.
- Profil actif, suggestion en attente, acceptation explicite par le client.
- Historique : profil et date seulement, sans la raison de la suggestion.

## 5. Voix et langue
- Langues : français, créole haïtien, anglais et espagnol ; détection automatique.
- Voix : disponibilité réelle du fournisseur. Sinon état « bientôt » ou « indisponible ».

## 6. Activation / désactivation de l'IA
- Drapeau par compte.
- La désactivation ne supprime aucune donnée.

## 7. Export
- Une opération serveur couvrant conversations, historique, alertes, préférences et mémoire (JSON, PDF si possible).
- Actuellement : export JSON client des conversations uniquement, limité à 500 conversations.

## 8. Notifications IA
- Catégories indépendantes, quatre niveaux (information, normal, important, critique), canaux VAlex + push, sans e-mail ni WhatsApp (Q149).
- Pas de rappel répétitif pour une même alerte critique.
- Différence à documenter : l'ancienne notification de renouvellement de crédits peut suivre une autre règle. À identifier avant tout changement.

## 9. Checkout assisté et assistance après commande
- Le paiement est toujours confirmé par le client. L'IA ne déclenche ni ne confirme rien.
- Après commande : activation volontaire, historique consultable des interventions, contact vendeur uniquement avec autorisation.

## 10. Comparaison des produits et données de marché
- Entrée : identifiants des offres à comparer et critères du client.
- Retour : prix, variantes, caractéristiques, disponibilité, frais de livraison, coût total, source, date et fraîcheur des données.
- Les offres de plusieurs boutiques restent distinctes ; ne jamais présenter un prix incertain comme confirmé.
- La recommandation doit tenir compte du besoin et du budget, pas uniquement du prix le plus bas.