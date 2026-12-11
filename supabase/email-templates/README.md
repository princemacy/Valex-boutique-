# VAlex — templates d’e-mails Supabase Auth

Ce fichier est la source de vérité des e-mails **Auth** de VAlex (confirmation, invitation, lien magique, changement d’adresse, récupération de mot de passe, réauthentification et notifications de sécurité).

- Domaine vérifié dans le projet : https://valexboutique.store
- Projet Supabase : amigpgmtbyfobbcjlave
- Les variables sont celles documentées par Supabase Auth. Les modèles ne lisent pas directement les colonnes de `public.profiles`.
- Les mots de passe ne sont jamais stockés dans `profiles`, dans l’outbox ni dans ces modèles : Supabase Auth les gère.
- Le modèle OTP ne suffit pas à livrer les emails : le SMTP personnalisé Supabase doit être activé avec un expéditeur vérifié et des identifiants SMTP valides. Le SMTP intégré Supabase est réservé aux tests/adresses autorisées.
- Brevo SMTP et les notifications applicatives transactionnelles sont deux circuits distincts. Le script d’application peut configurer le SMTP Auth uniquement lorsque les secrets dédiés sont fournis dans l’environnement GitHub Actions ; aucun identifiant ne doit être commité.
- Le script démarre en **dry-run** et n’envoie aucune requête. Pour appliquer puis relire les valeurs : définir un jeton Supabase Management API à privilèges minimaux (auth_config_write + project_admin_write), puis exécuter `node scripts/apply-auth-email-templates.mjs --apply`. Ne jamais placer le jeton dans Git ou le frontend.
