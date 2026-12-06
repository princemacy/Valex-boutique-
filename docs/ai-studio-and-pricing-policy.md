# VAlex Intelligence — décision produit, studios et politique tarifaire

Décision de lancement : **un noyau fiable, économique et extensible**, plutôt qu'un catalogue d'outils qui déclenchent des coûts non contrôlés.

## 1. Fonctionnalités livrables par étapes

### Actives dans le périmètre existant
- Assistant Acheteur et Assistant Boutique, avec routage automatique.
- Historique des conversations, crédits visibles et coûts retournés par la configuration serveur.
- Studio Photo Produit dédié, adossé aux opérations déjà présentes dans le moteur de facturation :
  - analyse/conseil de photo ;
  - suppression de fond ;
  - amélioration légère ;
  - fond professionnel ;
  - création de décor ;
  - retouche protégée ;
  - trois variantes.
- Filigrane VAlex local : pas d'appel IA et pas de débit de crédits.

### Non activées commercialement à ce stade
- Génération vidéo IA et montage vidéo par modèle.
- Génération audio/voix premium.
- Studio de création de campagne complet.
- Tout outil qui n'a pas encore de fournisseur, de test de bout en bout, de coût réel et de règle de facturation.

L'interface doit afficher clairement « bientôt » ou « indisponible » pour ces outils. Ne jamais afficher un faux bouton actif, vendre des crédits dédiés ou promettre un résultat tant que le backend n'est pas prêt.

## 2. Tarifs VAlex conservés pour le lancement

Les valeurs présentes dans la configuration active au moment de l'audit sont conservées comme référence, sans migration destructive :

| Formule | Prix configuré | Quota inclus actuellement |
|---|---:|---|
| Acheteur personnel — 30 jours | 1 500 HTG | 500 crédits chat, 60 quota visuel, 30 min voix |
| Acheteur partagé — 30 jours | 3 000 HTG | 900 crédits chat, 60 quota visuel, capacité de base 3 |
| Boutique personnelle — 30 jours | 2 500 HTG | 300 crédits chat, 150 crédits photo, 60 min voix |
| Boutique partagée — 30 jours | 10 000 HTG | 750 crédits chat, 150 crédits photo, capacité de base 5 |

Les crédits Boutique restent à 2 HTG/crédit dans les packs existants ; les packs Acheteur restent à 1 HTG/crédit. Les packs, crédits déjà achetés, abonnements en cours et droits accordés doivent être honorés.

**Règle de capacité :** la capacité initiale est celle du plan (3 ou 5 membres). La limite technique maximale de 50 ne signifie pas 50 membres inclus gratuitement. Toute extension doit passer par le mécanisme de capacité payante déjà prévu et être vérifiée.

## 3. Comparaison marché — référence au 6 décembre 2026

- Petiht, plateforme caribéenne accessible depuis Haïti et MonCash : Pro à 12,99 USD/mois, 800 crédits ; offre vidéo à 24,99 USD/mois, 2 000 crédits. À la référence de conversion 132 HTG/USD affichée par Flanbo, cela correspond à environ 1 715 HTG et 3 299 HTG.
- Flanbo AI affiche des packs locaux à 350 HTG (45 crédits), 660 HTG (85 crédits), 1 320 HTG (175 crédits) et un pass Studio à 900 HTG (120 crédits / 30 jours). Les packs ont une validité annoncée de 12 mois ; le pass Studio est prépayé.
- Pika affiche un abonnement d'entrée autour de 10 USD/mois ; ses crédits vidéo consomment nettement plus que les opérations image simples. Runway indique 125 crédits gratuits uniques et 625 crédits mensuels sur Standard, avec coût vidéo dépendant du modèle et de la durée.

Sources consultées : Petiht (https://petiht.com/?lang=en_us), Flanbo AI (https://flanboai.com/fr/pri), Pika (https://pika.art/pricing?interval=month), Runway (https://help.runwayml.com/hc/en-us/articles/15124877443219-How-do-credits-work).

## 4. Règle de prix pour les futurs outils

Ne pas fixer un tarif par intuition ou par comparaison de crédits qui ne sont pas équivalents. Avant l'ouverture d'un nouvel outil :

1. mesurer le coût fournisseur par opération et par modèle, y compris échecs, retries, résolution et durée ;
2. convertir le coût en HTG avec un taux administrable, pas une constante enterrée dans le frontend ;
3. ajouter les frais de paiement, le coût de stockage/traitement et une marge de sécurité ;
4. comparer le prix final à au moins deux offres réellement accessibles au marché haïtien ;
5. choisir le tarif le plus bas qui conserve une marge positive et protège la trésorerie ;
6. tester réservation, débit au succès, remboursement à l'échec, quota et anti-abus ;
7. publier uniquement après validation d'un test réel et d'un contrôle QG.

Les crédits sont une unité interne VAlex : **ne pas les présenter comme équivalents aux crédits d'un concurrent**. Le prix visible de chaque opération doit venir de la configuration serveur. Ne jamais accepter un coût envoyé par le navigateur.

## 5. Garde-fous financiers et sécurité

- Pas de génération illimitée gratuite sur les fournisseurs payants.
- Limites gratuites conservatrices, contrôlées côté serveur et révisables au QG.
- Réservation avant appel fournisseur ; capture uniquement au succès ; libération en cas d'échec.
- Idempotence des paiements et des débits.
- Aucune clé API dans le code client, dans Git, dans les journaux ou dans une table accessible au public.
- Cloudflare Workers AI reste facultatif jusqu'à l'ajout du token via le QG, administrateur vérifié et MFA.
- Les clés partagées dans un chat doivent être révoquées et renouvelées.
- Les commissions marketplace (dont la commission propriétaire configurée séparément) ne doivent pas être confondues avec la marge du service IA.

## 6. Ordre de développement

1. Fiabiliser et tester l'assistant + Studio Photo, sans modifier les tarifs déjà achetés.
2. Mesurer les coûts réels et corriger toute incohérence entre affichage, demande de paiement et activation.
3. Ajouter le Studio Vidéo seulement après sélection d'un fournisseur viable, tarifs et quotas validés.
4. Ajouter ensuite les outils voix, création marketing et workflows avancés, sous forme de modules activables.

Cette politique privilégie l'utilité immédiate, l'abordabilité haïtienne, la protection du capital et une architecture qui peut accueillir de nouveaux fournisseurs sans refaire le produit.


## 7. Contrôle de coût fournisseur — prix plancher avant activation

Vérification complémentaire des pages tarifaires officielles Cloudflare Workers AI :
- `bria/remove-background` : **0,018 USD par image**.
- `bria/fibo-edit-1.5` : **0,03 USD par image**.
- Référence de conversion de travail : **132 HTG/USD**, à remplacer par le taux administrable au QG au moment du calcul.

À cette référence, le coût direct fournisseur est d'environ **2,38 HTG** pour un détourage et **3,96 HTG** pour une édition FIBO, avant analyse vision, stockage, transfert, frais de paiement, taxes, appels échoués et marge. Le crédit Boutique étant actuellement vendu en packs à **2 HTG/crédit**, le tarif actif du détourage à 1 crédit est inférieur au seul coût Cloudflare ; l'amélioration FIBO à 2 crédits est quasiment au seuil fournisseur, sans marge pour les autres coûts.

**Décision de sécurité financière :** ces prix existants ne sont pas modifiés directement en production dans cette étape. Avant d'ouvrir le Studio à tous, le QG doit appliquer et tester un prix plancher provisoire d'au moins :
- Analyse photo : coût du modèle vision mesuré + marge, puis prix affiché ; ne pas confondre analyse et génération d'image.
- Détourage : **3 crédits** minimum comme plancher prudent provisoire.
- Édition FIBO simple (amélioration, fond, décor, retouche) : **4 crédits** minimum par image, sauf si le coût réel et les frais montrent qu'un autre tarif garde la marge cible.
- Trois variantes : **15 crédits minimum** pour trois sorties FIBO, puis ajustement sur coût réel et frais.

Ces seuils sont des recommandations de protection, pas une garantie de bénéfice. Le QG doit afficher le prix exact avant confirmation, calculer le coût fournisseur réel et bloquer l'outil si le prix, le fournisseur ou le quota est absent. Toute modification des coûts actifs doit être validée par un test de bout en bout et préserver les crédits déjà achetés.

Sources officielles : Cloudflare [Remove Background](https://developers.cloudflare.com/ai/models/bria/remove-background/) et [FIBO Edit 1.5](https://developers.cloudflare.com/ai/models/bria/fibo-edit-1.5/). La conversion HTG/USD est une hypothèse issue de la grille Flanbo mentionnée plus haut, pas un taux de change garanti.
