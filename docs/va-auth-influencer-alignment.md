# VAlex — alignement Auth, e-mails, vendeurs et influenceurs

Date de vérification : 7 décembre 2026. Source de vérité utilisée : projet Supabase `amigpgmtbyfobbcjlave`, migrations appliquées et fonctions Edge actives, comparés au dépôt GitHub.

## Règles financières distinctes — ne pas fusionner

- **Partenariat vendeur (`seller_partner_agreements`)** : contrat à 5 % sur 365 jours, permissions de boutique limitées et révocables. Les commissions sont suivies dans le portefeuille VAlex. Les migrations `20261206102149` et `20261206103940` sont déjà dans le dépôt.
- **Attribution influenceur vendeur (`influencer_shop_attributions`)** : 8 % sur 365 jours pour les nouvelles attributions, délai de disponibilité de 7 jours dans `influencer_program_config`. Les anciennes attributions et commissions conservent leur taux et leur montant; la révocation des accès n’efface pas l’attribution financière.
- **Défi influenceur (`influencer_challenges`)** : frais plateforme `fee_bps=1000` (10 %), récompense par créateur. `challenge_publish` réserve le budget en portefeuille; `challenge_record_views` réalise la vérification et le paiement via le grand livre. Ce sont trois contrats différents.

## E-mails — quatre circuits

1. **Supabase Auth** : confirmation, invitation, magic link, changement d’adresse, récupération du mot de passe, réauthentification et notifications de sécurité. Les modèles sont versionnés dans `supabase/email-templates/valex-auth-templates.json`. Le script `scripts/apply-auth-email-templates.mjs` est en dry-run par défaut et applique seulement les clés de templates/notifications via l’API Management, puis relit la configuration. Il ne modifie pas SMTP.
2. **Notifications applicatives** : `valex-notify` crée les notifications et gère le push; source déployée et module auxiliaire sont maintenant versionnés.
3. **E-mails transactionnels Brevo** : `valex-brevo` traite `notification_outbox` et utilise les secrets Supabase Vault. Source de la fonction active version 5 synchronisée au dépôt; elle accepte les catégories `challenge_*` et `influencer_*` et n’autorise que des liens internes validés.
4. **Invitations influenceur/partenaire** : `valex-influencer-mailer` envoie les invitations, vérifie l’utilisateur et les jetons, et respecte les flags `transactional_email` et `influencer_email_enabled`. La version active 6 correspond à la source GitHub.

Les deux flags e-mail ont été lus en production à `on`. L’outbox contenait deux lignes historiques au statut `sent`. Le test de pipeline par rollback a été annulé sans laisser de notification. Un second test réel a ensuite traversé la file : statut `sent`, une tentative, identifiant fournisseur présent. Brevo a accepté le message; cela ne prouve pas l’arrivée dans la boîte de réception. Le cron `valex-brevo-dispatch` est actif toutes les minutes.

## Mot de passe et sécurité

- Le mot de passe est géré uniquement par Supabase Auth. Il n’existe pas de colonne `profiles.password` à ajouter.
- L’inscription, la connexion, le renvoi de confirmation, la récupération et l’événement `PASSWORD_RECOVERY` existent déjà dans le frontend.
- Le nouveau module `account-security.js` ajoute un changement de mot de passe avec vérification du mot de passe actuel, confirmation du nouveau, garde MFA AAL2 et solution de réinitialisation par e-mail. Aucun mot de passe n’est écrit dans la base applicative, localStorage, ou les logs.
- Les notifications de sécurité Auth sont incluses dans le fichier de templates, mais ne sont pas déclarées « appliquées » tant que le script Management API n’a pas été exécuté et relu avec un jeton d’administration approprié.

## Défis — interface livrée dans cette branche

`influencer-challenges.js` s’appuie sur les tables et RPC existants : création, publication/réservation, candidature, soumission de vidéo, clôture, statut et budget. Les règles de paiement restent exclusivement dans les fonctions SQL SECURITY DEFINER / service role.

### Blocage TikTok à lever avant l’automatisation complète

La base contient `tiktok_accounts` et `tiktok_tokens`, mais aucune fonction OAuth TikTok active n’a été trouvée dans les fonctions Edge du projet; le coffre ne contient pas de clé client/secret TikTok. `challenge_record_views` est réservé au rôle serveur. En conséquence, cette branche **ne prétend pas** connecter TikTok ni vérifier automatiquement les vues : elle affiche cet état et bloque la candidature si le compte n’est pas déjà lié. Il faut enregistrer l’application TikTok (client key/secret, URI de redirection et scopes approuvés), puis construire/déployer le callback OAuth et le vérificateur de vues côté serveur.

## Migrations restaurées depuis l’historique Supabase

Les 20 migrations influencer/challenges absentes du dépôt ont été récupérées depuis `supabase_migrations.schema_migrations.statements`, contrôlées contre les secrets/adresses e-mail et ajoutées sous leurs versions originales. Elles **n’ont pas été rejouées** sur la base : elles étaient déjà appliquées.

## Validation

Le changement est proposé sur une branche dédiée et ne publie rien sur la branche `main`. Le workflow GitHub doit valider la syntaxe, les tests, l’audit et le dry-run Workers avant toute fusion. L’application des modèles Auth hébergés et le parcours OAuth TikTok restent des étapes explicitement non exécutées.
