# VAlex — Configuration des fournisseurs d’appels

Ce document décrit les noms des secrets à créer dans Supabase Vault. **Ne jamais mettre de valeur secrète dans GitHub, le navigateur, une issue ou une capture d’écran.**

Le service Edge Function `valex-calls` lit les valeurs côté serveur via `vault_get`. Le QG ne reçoit que des indicateurs de présence audio/vidéo, jamais les valeurs.

## 1. Cloudflare RealtimeKit

Secrets requis pour une salle :
- `cloudflare_realtime_api_token`
- `cloudflare_realtime_account_id`
- `cloudflare_realtime_app_id`

Secret facultatif pour la vidéo :
- `cloudflare_realtime_video_preset_name`

Secret requis spécifiquement pour router les appels audio vers le tarif Audio-Only :
- `cloudflare_realtime_audio_preset_name`

Le nom contenu dans `cloudflare_realtime_audio_preset_name` doit désigner un preset RealtimeKit de type **Voice / AUDIO_ROOM**. VAlex vérifie maintenant ce type côté serveur en recherchant le preset par son nom, puis en lisant son `config.view_type`. Le jeton Cloudflare doit donc autoriser la lecture des presets (permission `Realtime Read`, `Realtime Admin` ou `Realtime`). Un preset vidéo de type GROUP_CALL, même si sa caméra est désactivée dans le navigateur, n'est pas interchangeable avec un preset Audio-Only pour la facturation. En cas de preset absent, de mauvais type ou de vérification impossible, VAlex **ignore Cloudflare RealtimeKit pour l'audio** et continue la chaîne avec LiveKit, puis Agora.

Pour la vidéo, le service utilise `cloudflare_realtime_video_preset_name` s'il est configuré, sinon le preset `group_call_host`.

## 2. LiveKit

Secrets requis :
- `livekit_server_url`
- `livekit_api_key`
- `livekit_api_secret`

Le serveur crée les salles et les jetons d'accès. Le secret API ne doit jamais être distribué aux appareils.

## 3. Agora RTC

Secrets requis :
- `agora_app_id`
- `agora_app_certificate`

Les jetons RTC sont générés côté Edge Function. L'App Certificate ne doit jamais être intégré dans le JavaScript du site.

## 4. Daily

- `daily_api_key`

Daily reste désactivé et non sélectionnable tant qu'un budget payant distinct n'a pas été approuvé. L'absence du secret Daily est attendue dans le fonctionnement actuel.

## 5. Contrôles avant ouverture aux clients

1. Ajouter les secrets uniquement dans Supabase Vault.
2. Vérifier dans le QG que les identifiants audio et vidéo requis sont présents.
3. Exécuter un test de connexion contrôlé avec un compte interne et un seul appel audio, puis un appel vidéo.
4. Contrôler les événements du fournisseur, le compteur VAlex et le relevé réel du fournisseur.
5. Vérifier les limites de facturation/overage du compte fournisseur avant d'autoriser des clients réels.

Un badge « Prêt » dans le QG signifie uniquement que les noms de secrets attendus sont présents dans Vault. Il **ne prouve pas** que la clé est valide, que le preset existe, que les droits API sont suffisants ou que le fournisseur acceptera une connexion.

## 6. Limites opérationnelles

- Les appels sont limités aux conversations directes VAlex déjà acceptées, à deux participants et sans blocage.
- L'appel entrant est signalé par une notification privée VAlex (push) et par Supabase Realtime. Au premier plan, l'événement Realtime ouvre le panneau d'appel. En arrière-plan, la notification push attire l'attention ; un appui ouvre la conversation et le panneau s'affiche si l'appel sonne encore. Une feuille d'appel système plein écran même lorsque le navigateur est entièrement fermé n'est pas promise dans cette version. Les appels de groupe et les intégrations VoIP natives restent hors périmètre.
- Une tâche serveur vérifie chaque minute les appels restés en sonnerie au-delà de 60 secondes, les marque comme manqués, ajoute le message système dans la conversation et notifie l'appelant.
- Les appels acceptés, actifs ou en bascule possèdent un bail serveur renouvelé par les battements. Si le bail actif de 30 minutes expire sans battement valide, VAlex finalise d'abord le compteur d'utilisation, clôt l'appel, libère les deux participants et ajoute la durée au fil de discussion. Une session encore vivante renouvelle son bail au moment du contrôle et n'est pas interrompue.
- Une seconde tâche vérifie chaque minute les salles des appels terminés. Elle désactive les réunions Cloudflare RealtimeKit avec le statut INACTIVE et supprime les salles LiveKit ; les tentatives échouées sont limitées par un délai de reprise. L'appel au service de nettoyage interne est signé avec une clé conservée dans Supabase Vault et n'est pas accessible depuis les navigateurs. Les canaux Agora étant éphémères, ils ne nécessitent pas de salle serveur à supprimer.
- Un basculement change de salle et demande aux deux appareils de rejoindre le nouveau fournisseur. Une courte interruption média est normale.
- Les compteurs VAlex sont des estimations conservatrices ; ils ne remplacent pas le relevé du compte fournisseur si la même application fournisseur sert d'autres produits.
- Le code fixe `paid_calls_enabled=false` et `monthly_spend_cap_usd=0` dans la configuration VAlex. Cela ne remplace pas les contrôles de facturation et d'overage du fournisseur lui-même.

Aucun secret n'est ajouté par cette fiche et aucune migration/déploiement de production n'est effectuée.
