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

## 11. État réel observé dans le code de `main` (lecture seule)

Audit effectué sur `supabase/functions/valex-ai/index.ts`, `site/ai-hub.js`, `site/notification-prefs.js` et `site/notifications.js`. Cette section décrit les interfaces présentes dans le dépôt ; elle ne certifie pas leur déploiement ni leur fonctionnement sur une base distante.

- La liste `KNOWN_TASKS` de `valex-ai` comprend notamment `assistant` et `persona_status`, mais pas de tâche dédiée à la comparaison d'offres, à la surveillance de prix, à la mémoire, aux profils de comportement, à la voix, au checkout assisté ou au suivi après commande.
- La tâche `assistant` consulte le catalogue et peut retourner des correspondances avec identifiant, titre, prix minimum, stock, catégorie et boutique. Elle ne retourne pas le contrat complet demandé pour une comparaison : variantes, frais de livraison, coût total vérifié, sources et horodatages de prix/stock. Les résultats web Pro sont présentés comme informations à vérifier, pas comme prix officiels confirmés.
- `persona_status` retourne actuellement `pro_buyer`, `pro_seller` et les coûts configurés. Il ne retourne pas de profils Expert/Conseiller/Discret/Commercial, de suggestions à accepter, d'historique de profils, de mémoire ou de préférences.
- Le code de `valex-ai` normalise actuellement la langue à `ht` ou `fr`. L'anglais et l'espagnol ne sont donc pas confirmés par ce contrat.
- L'AI Hub actuel est une interface conversationnelle texte avec pièce jointe photo. Aucune API de conversation vocale bidirectionnelle en direct n'a été identifiée dans les modules audités ; ne pas afficher cette fonction comme active.
- `my_credits` est utilisé pour les soldes ; `credit_packs` fournit les packs actifs. Aucun contrat de lecture de l'historique détaillé des mouvements, expirations et renouvellements n'a été identifié.
- Les notifications générales utilisent déjà `my_notifications`, `notifications_mark_read`, `my_notification_preferences` et `notification_preference_set`. Elles ne prouvent pas l'existence du moteur d'occasions IA, de ses quatre priorités, de la déduplication critique ou de sa politique Q149.
- L'historique conversationnel est présent. L'export actuellement exposé par le nouveau tableau de bord reste limité aux conversations JSON ; il ne couvre pas encore les alertes, préférences ou mémoire.
- Aucun contrat de suivi des produits, de suspension/reprise Q160, de mémoire en lecture seule, d'activation/désactivation IA, de checkout assisté ou d'assistance après commande n'a été identifié dans les tâches et modules audités.

### Conséquence frontend

Les seules données affichées comme actives dans la tranche 1 sont celles lues depuis les interfaces existantes. Tout le reste reste explicitement indisponible. Ne pas créer de noms RPC, de tables ou de paramètres côté client pour combler ces lacunes.

## 12. Différence documentée entre renouvellement des crédits et alertes IA

- La décision Q136 du document de décisions prévoit, pour le renouvellement des crédits gratuits/inclus, une notification dans l'application, une notification push et un e-mail.
- La décision Q149 prévoit pour les notifications IA d'occasions uniquement VAlex + push ; e-mail et WhatsApp sont exclus.
- Ces deux familles ne doivent pas être fusionnées : la règle Q149 ne supprime pas silencieusement la règle distincte Q136.
- Dans les modules frontend audités, `KNOWN_KINDS` expose `support_opened`, `support_reply`, `support_status`, `support_assigned` et `dispute_staff`. Les familles dynamiques connues sont `order_*`, `withdrawal_*` et `ad_*`. Aucun type explicite de renouvellement de crédits ou d'occasion IA n'a été trouvé dans cette liste.
- L'interface actuelle ne permet donc pas de confirmer si la notification Q136 est effectivement envoyée par e-mail ou si elle est déjà opérationnelle. Ne pas supprimer ni modifier ce canal sans audit backend autorisé et décision distincte.
- Le moteur d'occasions IA, les quatre niveaux de priorité, les contrôles indépendants et la déduplication des alertes critiques restent à construire/contractualiser.

## 13. Migration des anciens historiques IA — vérification de dépôt

- `site/ai-hub.js` appelle `import_legacy_ai_history` pour migrer les anciens fils `valex-studio-v2:<user_id>` et le transcript de support `valex_agent_chat_v1`.
- En cas d'échec de l'appel, le code actuel conserve les données locales et écrit un avertissement ; il ne supprime le cache qu'après réussite. Ce comportement de conservation ne doit pas être supprimé.
- La migration `20261210184903_import_owner_verified_legacy_ai_history.sql` est présente dans la PR ouverte #149, mais n'a pas été trouvée sur `main` lors de cet audit. La PR #149 est non fusionnable à l'état observé et son contrat ne doit pas être considéré comme livré dans le dépôt de production.
- Le déploiement éventuel de cette RPC dans le projet Supabase distant n'a pas été vérifié, volontairement, car cette mission interdit tout accès au projet Supabase.
- L'export du tableau de bord ne lit que les conversations déjà enregistrées dans `ai_conversations` et `ai_conversation_messages`. Les anciens historiques encore présents dans le navigateur ne sont pas inclus. Le tableau de bord ne les importe pas, ne les supprime pas et n'écrit rien dans le stockage navigateur.

## 14. Précisions complémentaires des décisions Q120, Q123 et Q125–Q146

- Q120 distingue l'historique des interventions après commande de la mémoire personnelle : l'historique des interventions doit être consultable et peut être supprimé par le client. Cette opération ne donne aucun droit de modifier/supprimer la mémoire personnelle.
- Q123 autorise le client à personnaliser le style de communication et la voix. Q144 retient des profils prédéfinis ; ne pas transformer Q143 en éditeur arbitraire et illimité.
- Le contrat de profil doit donc couvrir : profil actif parmi Expert, Conseiller, Assistant discret et Commercial ; suggestion en attente ; acceptation explicite du client ; historique des profils et dates uniquement ; réglages approuvés de style de communication et de voix.
- Q125–Q135 : les tarifs et quotas viennent du serveur ; les crédits inclus non utilisés expirent à la fin de leur période ; les crédits sont consommés d'abord selon la date d'expiration la plus proche ; les packs achetés ne sont pas remboursables ; le débit est automatique après affichage du coût ; une opération dont le coût dépasse le solde est bloquée sans exécution partielle.
- Q138 : l'export complet demandé doit inclure conversations, historique, préférences, mémoire et alertes, en JSON et PDF si possible. L'export actuel du tableau de bord ne couvre que les conversations serveur et n'est pas présenté comme complet.
- Q139–Q140 : désactivation sans suppression ; reprise possible de l'expérience antérieure ou nouvelle expérience conversationnelle ; mémoire et préférences conservées dans les deux cas.
- Q141–Q146 : ni l'IA ni le tableau de bord ne modifient/suppriment la mémoire personnelle ; consultation en lecture seule ; profils prédéfinis ; changement suggéré uniquement avec acceptation ; historique sans raisons des suggestions.
- Q147–Q153 : notifications d'occasions immédiates, catégories indépendantes, canaux VAlex + push, priorités information/normal/important/critique, alerte critique push prioritaire + VAlex sans rappels répétés, vérifications indépendantes avant alerte critique.
- Q154–Q156 : plusieurs sources fiables sont classées ; les contradictions déclenchent des vérifications supplémentaires ; afficher les sources et dates ; retenir le prix confirmé le plus récent ; si le temps réel n'est pas disponible, signaler la date de dernière vérification et l'incertitude.
- Q157–Q160 : limite de surveillance dépend du forfait et des crédits ; le client choisit manuellement ses produits prioritaires ; si le solde est insuffisant, toutes les surveillances sont suspendues mais les produits sont conservés et la reprise est gérée côté serveur.
