# VAlex — templates d’e-mails Supabase Auth

Ce fichier est la source de vérité des e-mails **Auth** de VAlex (confirmation, invitation, lien magique, changement d’adresse, récupération de mot de passe, réauthentification et notifications de sécurité).

- Domaine vérifié dans le projet : https://valexboutique.store
- Projet Supabase : amigpgmtbyfobbcjlave
- Les variables sont celles documentées par Supabase Auth. Les modèles ne lisent pas directement les colonnes de `public.profiles`.
- Les mots de passe ne sont jamais stockés dans `profiles`, dans l’outbox ni dans ces modèles : Supabase Auth les gère.
- Le modèle OTP ne suffit pas à livrer les emails : le SMTP personnalisé Supabase doit être activé avec un expéditeur vérifié et des identifiants SMTP valides. Le SMTP intégré Supabase est réservé aux tests/adresses autorisées.
- Brevo SMTP et les notifications applicatives transactionnelles sont deux circuits distincts. Le script d’application peut configurer le SMTP Auth uniquement lorsque les secrets dédiés sont fournis dans l’environnement GitHub Actions ; aucun identifiant ne doit être commité.
- Le script démarre en **dry-run** et n’envoie aucune requête. Pour appliquer puis relire les valeurs : définir un jeton Supabase Management API à privilèges minimaux (auth_config_write + project_admin_write), puis exécuter `node scripts/apply-auth-email-templates.mjs --apply`. Ne jamais placer le jeton dans Git ou le frontend.


## Activation de la livraison OTP en production

Le workflow `.github/workflows/apply-auth-email-templates.yml` applique les modèles et la configuration SMTP Auth sur `main`, puis relit les paramètres dans Supabase. Il refuse l'application si les secrets SMTP ne sont pas tous présents.

Dans **GitHub → Settings → Secrets and variables → Actions**, ajouter :

- `SUPABASE_ACCESS_TOKEN` : jeton Supabase Management API à privilèges minimaux (`auth_config_write` et `project_admin_write`).
- `VALEX_AUTH_SMTP_FROM` : adresse d'expédition vérifiée dans Brevo.
- `VALEX_AUTH_SMTP_USER` : identifiant SMTP exact affiché dans Brevo.
- `VALEX_AUTH_SMTP_PASS` : nouvelle clé SMTP Brevo (jamais une clé API).

Le relais est préconfiguré sur `smtp-relay.brevo.com:587`. Ne jamais coller ces secrets dans le dépôt, dans le frontend ou dans une conversation. Ne pas réutiliser d'anciennes clés qui auraient été exposées ou compromises.

Références : [configuration SMTP personnalisée Supabase](https://supabase.com/docs/guides/auth/auth-smtp) · [identifiants SMTP Brevo](https://help.brevo.com/hc/fr/articles/7924908994450-Envoyer-des-emails-transactionnels-avec-Brevo-SMTP).
