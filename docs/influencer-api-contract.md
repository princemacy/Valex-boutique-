# Contrat frontend — espace vendeur / partenaire VAlex

L'espace partenaire utilise le système déjà déployé dans le projet Supabase VAlex. Il ne crée pas un second modèle d'invitations ou de délégations.

## Source de vérité

- Invitations : `public.seller_partner_invitations`
- Contrats : `public.seller_partner_agreements`
- Renouvellements : `public.seller_partner_renewal_requests`
- Historique financier : `public.influencer_commissions`, lu par RPC
- Résumé : `seller_partner_dashboard_summary()`
- Historique commissions : `seller_partner_commission_history(p_side,p_limit)`

Les tables d'invitations, contrats et renouvellements possèdent des politiques de lecture limitées aux participants (`seller_id`, `partner_id`, `accepted_by`). Le frontend ne lit pas les jetons hachés ni les secrets.

## Invitations

1. Le propriétaire sélectionne une boutique et saisit l'adresse du partenaire.
2. `seller_partner_invite_create(p_shop_id,p_email)` vérifie le propriétaire, valide l'adresse, applique la limite de débit, annule l'ancienne invitation pendante de même adresse/boutique, crée un jeton aléatoire à usage unique et ne stocke que son SHA-256.
3. Le frontend transmet le jeton brut et l'identifiant de l'invitation à l'Edge Function `valex-influencer-mailer`, action `invite_partner`. Le mailer vérifie à nouveau l'utilisateur, le propriétaire, le statut, l'expiration et le hash du jeton avant d'envoyer via Brevo.
4. Les statuts email sont vérifiables avec l'action `check_partner_email_status`. « Accepté par le fournisseur » ne signifie pas « livré ».
5. Le renvoi crée un nouveau jeton et une nouvelle invitation; l'ancienne invitation pendante est invalidée par le RPC. L'annulation utilise `seller_partner_invitation_cancel(p_invitation_id)`.

L'envoi email est soumis aux drapeaux `transactional_email` et `influencer_email_enabled`, ainsi qu'aux secrets Brevo stockés dans Vault. Aucun succès d'envoi ou de livraison n'est inventé par le frontend.

## Acceptation et contrat

Le lien email ouvre `#/invitation-partenaire?token=...`. Le destinataire doit être connecté avec un compte VAlex dont l'adresse email est confirmée et correspond à l'adresse invitée. L'acceptation ou le refus passe par `seller_partner_invitation_decide(p_token,p_accept,p_permissions)`.

Le backend impose actuellement une commission de 500 points de base (5 %) et une durée de 365 jours. Le partenaire reçoit initialement un ensemble vide de permissions; le propriétaire attribue ensuite les droits autorisés.

## Permissions, suspension et révocation

Permissions permises : `products.read`, `products.create`, `products.update`, `products.delete`, `media.manage`, `metrics.views`, `orders.read`, `orders.customer_name`, `shop.content.update`.

- Modification : `seller_partner_permissions_set(p_agreement_id,p_permissions)`
- Suspension : `seller_partner_suspend(p_agreement_id,p_reason)`
- Reprise : `seller_partner_resume(p_agreement_id)`
- Révocation : `seller_partner_revoke(p_agreement_id,p_reason)`

Le backend applique les contraintes de dépendance entre permissions, vérifie le propriétaire et efface les permissions lors de la révocation. Paiements, destinations MonCash/NatCash, portefeuille, retraits et données bancaires ne sont pas des permissions déléguables.

## Renouvellements et commissions

- Demande : `seller_partner_renewal_request(p_agreement_id)`
- Décision du partenaire : `seller_partner_renewal_decide(p_request_id,p_accept)`
- Annulation par le propriétaire : `seller_partner_renewal_cancel(p_request_id)`
- Synthèse et historique : `seller_partner_dashboard_summary()`, `seller_partner_commission_history(p_side,p_limit)`

Les montants affichés proviennent exclusivement du serveur. Le navigateur ne recalcule ni les commissions, ni les dettes, ni les soldes.
