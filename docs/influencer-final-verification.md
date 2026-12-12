# Vérification frontend — espace vendeur / partenaire

## Intégration constatée

Le projet Supabase `amigpgmtbyfobbcjlave` est actif. Les objets utilisés par l'interface ont été vérifiés dans la base :
- RPC de résumé, invitation, annulation, acceptation, permissions, suspension, reprise, révocation, renouvellement et historique des commissions.
- Tables `seller_partner_invitations`, `seller_partner_agreements`, `seller_partner_renewal_requests`.
- Edge Function active `valex-influencer-mailer`, qui gère `invite_partner` et `check_partner_email_status`.

Le frontend a été raccordé à ces objets existants. L'ancienne API d'influenceur isolée, qui appelait des RPC inexistantes (`influencer_dashboard`, `merchant_revoke_influencer_access`, etc.), n'est plus utilisée.

## Limites de validation

Aucune invitation réelle n'a été envoyée pendant ce travail. L'envoi reste soumis aux drapeaux email VAlex, à la configuration Vault/Brevo, au compte connecté et à la propriété effective d'une boutique. Le statut fournisseur n'est pas présenté comme une preuve de livraison.

Les tests statiques et unitaires doivent encore être exécutés dans l'environnement Node du dépôt et la navigation doit être vérifiée avec une session VAlex réelle. La vérification de ces objets Supabase ne prouve pas à elle seule qu'un email arrivera dans une boîte de réception.

## Sécurité

L'identité et les autorisations sont validées par les RPC/Edge Functions Supabase. Les jetons bruts ne sont pas enregistrés dans les tables. Les permissions financières, les portefeuilles, les retraits et les destinations MonCash/NatCash ne sont pas exposés aux partenaires.
