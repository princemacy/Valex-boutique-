// VAlex — langue du site, priorité au kreyòl ayisyen.
// Le choix est conservé localement et peut être changé depuis chaque écran.

const FRENCH_TO_HT = {
  "Accueil":"Akèy","Catégories":"Kategori","Rayons":"Kategori","Vidéos":"Videyo",
  "Notifications":"Notifikasyon","Compte":"Kont","Votre compte":"Kont ou",
  "Panier":"Panyen","Commander":"Kòmande","Vendre":"Vann","Publier":"Pibliye",
  "Recommandés pour vous":"Nou rekòmande pou ou","Liste d'envies":"Lis sa mwen vle",
  "Vus récemment":"Sa ou te gade dènyèman","Boutiques suivies":"Boutik mwen suiv yo",
  "Mes commandes":"Kòmand mwen yo","Mes achats":"Acha mwen yo",
  "Commandes de ma boutique":"Kòmand boutik mwen","En attente":"An atant",
  "En cours":"An kou","Expédiées":"Voye","Acceptées":"Aksepte",
  "À évaluer":"Pou evalye","Livrées":"Livre","Annulées":"Anile",
  "Messages":"Mesaj","Service client":"Sèvis kliyan","À propos":"Konsènan",
  "FAQ":"Kesyon yo poze souvan","Questions fréquentes, nous écrire":"Kesyon moun poze souvan, ekri nou",
  "Conditions et règles":"Kondisyon ak règ","Conditions":"Kondisyon",
  "Confidentialité":"Konfidansyalite","Se déconnecter":"Dekonekte",
  "Paramètres":"Paramèt","Créer ma boutique":"Kreye boutik mwen",
  "Ouvrir ma boutique":"Louvri boutik mwen","Ma boutique":"Boutik mwen",
  "Ma boutique (espace vendeur)":"Boutik mwen (espas vandè)",
  "Mes adresses":"Adrès mwen yo","Mes informations":"Enfòmasyon mwen",
  "Devenir livreur VAlex":"Vin livre VAlex","Bientôt · inscriptions ouvertes":"Talè · enskripsyon ap louvri",
  "Favoris":"Favori","Historique":"Istwa","Suivis":"Sa mwen suiv",
  "Rechercher":"Chèche","Que cherchez-vous ?":"Kisa w ap chèche?",
  "Tous les articles":"Tout pwodwi yo","Aucun article publié pour l'instant.":"Pa gen pwodwi ki pibliye pou kounye a.",
  "Paiement":"Peman","Livraison":"Livrezon","Où livrer ?":"Ki kote pou livre?",
  "Gérer":"Jere","Nouvelle adresse":"Nouvo adrès",
  "Espèces à la livraison":"Lajan kach lè yo livre","Retrait sur place":"Vin pran sou plas",
  "Retrait sur place uniquement":"Vin pran sou plas sèlman",
  "Livraison incluse dans le prix":"Livrezon deja nan pri a",
  "Livraison facturée en plus":"Peye livrezon an apa",
  "Tarif selon la zone":"Pri selon zòn nan",
  "Frais de livraison par département":"Frè livrezon selon depatman",
  "Frais de livraison pour les 10 départements":"Frè selon zòn ou sèvi yo",
  "Enregistrer les 10 prix":"Anrejistre frè zòn yo","Enregistrer":"Anrejistre",
  "Moyens de paiement enregistrés.":"Mwayen peman yo anrejistre.",
  "Comment vos clients vous paient. L'argent va directement du client à vous.":"Kijan kliyan ou yo ap peye w. Lajan an ale dirèkteman ba ou.",
  "Numéro MonCash":"Nimewo MonCash","Numéro NatCash":"Nimewo NatCash",
  "MonCash":"MonCash","NatCash":"NatCash",
  "Le client envoie l'argent à votre numéro et indique le numéro de transaction.":"Kliyan an voye lajan sou nimewo ou epi li bay nimewo tranzaksyon an.",
  "Transfert avant expédition.":"Transfè anvan ou voye kòmand lan.",
  "Le mode le plus rassurant pour un premier achat.":"Se mwayen ki pi rassiran pou premye acha a.",
  "Commander et suivre vos achats":"Kòmande epi suiv acha ou yo",
  "Compte acheteur":"Kont achtè","Compte vendeur":"Kont vandè",
  "Se connecter":"Konekte","Créer un compte":"Kreye yon kont",
  "Mot de passe oublié ?":"Ou bliye modpas ou?","Email":"Imèl","Mot de passe":"Modpas",
  "Téléphone":"Telefòn","Chaque numéro de contact ne peut être associé qu’à une seule boutique VAlex.":"Yon nimewo kontak pa ka asosye ak plis pase yon sèl boutik VAlex.","Ce numéro est déjà utilisé par une autre boutique. Saisissez un autre numéro de contact. Si ce numéro vous appartient, contactez l’assistance VAlex pour vérification.":"Nimewo sa a deja asosye ak yon lòt boutik. Mete yon lòt nimewo kontak. Si nimewo sa a se pou ou, kontakte sèvis asistans VAlex pou verifye sa.","Département":"Depatman","Ville":"Vil","Adresse":"Adrès",
  "Prénom":"Non","Nom":"Siyati","Ajouter":"Ajoute","Annuler":"Anile",
  "Continuer":"Kontinye","Recommencer":"Eseye ankò","Prix":"Pri","Stock":"Stòk",
  "Quantité":"Kantite","Total":"Total","Confirmer":"Konfime",
  "Confirmer la commande":"Konfime kòmand lan","Commande envoyée":"Kòmand lan voye",
  "Suivre":"Swiv","Voir tout":"Gade tout","Voir":"Gade",
  "Plus tard":"Pita","Fermer":"Fèmen","Retour":"Retounen",
  "Ajouter au panier":"Mete nan panyen","Acheter":"Achte",
  "Vendeur":"Vandè","Acheteur":"Achtè","Acheteur · Boutique liée":"Achtè · Boutik asosye","Abonnements":"Abònman","Produits":"Pwodwi",
  "Ma page publique":"Paj piblik mwen","Voir la marketplace":"Gade mache a",
  "Tableau de bord":"Tablo kontwòl","Statistiques":"Estatistik",
  "Espace partenaire":"Espas patnè","Général":"Jeneral","Boutiques":"Boutik yo",
  "Collaborations":"Kolaborasyon","Suivi":"Swivi","Outils":"Zouti","Connexions IA":"Koneksyon IA",
  "Connecter un assistant IA":"Konekte yon asistan IA",
  "Gérez vos boutiques et vos collaborations au même endroit.":"Jere boutik ou yo ak kolaborasyon ou yo nan menm espas la.",
  "Retrouvez vos boutiques, vos contrats et vos accès autorisés.":"Jwenn boutik ou yo, kontra ou yo ak aksè ou gen otorizasyon pou itilize.",
  "Publicités":"Piblisite","Abonnement":"Abònman",
  "Pour ma boutique":"Pou boutik mwen","Pour mes achats":"Pou acha mwen",
  "Choisissez l’offre qui correspond à votre usage.":"Chwazi òf ki koresponn ak itilizasyon ou.",
  "Offre personnelle pour un usage individuel.":"Òf pèsonèl pou itilizasyon yon sèl moun.",
  "Offre partagée pour travailler ou acheter à plusieurs.":"Òf pataje pou travay oswa achte ansanm.",
  "VAlex Pro · Vendeur":"VAlex Pro · Vandè","VAlex Pro · Acheteur":"VAlex Pro · Achtè",
  "VAlex Pro individuel — Vendeur":"VAlex Pro endividyèl — Vandè",
  "VAlex Pro partagé — Vendeur":"VAlex Pro pataje — Vandè",
  "VAlex Pro individuel — Acheteur":"VAlex Pro endividyèl — Achtè",
  "VAlex Pro partagé — Acheteur":"VAlex Pro pataje — Achtè",
  "Accès / membres inclus":"Aksè / manm ki ladan l",
  "membres inclus":"manm ladan l",
  "Capacité maximale avec extensions":"Kapasite maksimòm avèk ekstansyon",
  "Crédits IA inclus":"Kredi IA ki ladan l",
  "Quota visuel":"Kota vizyèl","Quota vocal":"Kota vwa",
  "Abonnement de":"Abònman pou","jours":"jou",
  "Sélectionner cette offre":"Chwazi òf sa a","Offre sélectionnée":"Òf chwazi",
  "Offre sélectionnée :":"Òf ou chwazi a :",
  "Cette action ne crée ni commande ni transaction.":"Aksyon sa a pa kreye ni kòmand ni tranzaksyon.",
  "Chargement des offres...":"Ap chaje òf yo...",
  "Aucune offre disponible actuellement.":"Pa gen okenn òf ki disponib kounye a.",
  "Impossible de charger les offres Pro. Réessayez.":"Nou pa kapab chaje òf Pro yo. Eseye ankò.",
  "Sélectionner une offre ne déclenche aucun paiement. Le parcours de paiement VAlex Pro n’est pas encore raccordé à cette page ; aucun débit ne sera lancé ici.":"Chwazi yon òf pa lanse okenn peman. Pwosesis peman VAlex Pro a poko konekte ak paj sa a; pa gen okenn lajan k ap soti isit la.",
  "VAlex Pro":"VAlex Pro",
  "Payer et activer":"Peye epi aktive",
  "Abonnement activé":"Abònman aktive",
  "Paiement par portefeuille VAlex":"Peman atravè bous VAlex",
  "Le prix est débité de votre solde disponible après votre confirmation.":"Pri a ap soti nan balans ou apre ou fin konfime.",
  "Le solde sera vérifié avant chaque achat.":"N ap verifye balans lan anvan chak acha.",
  "Recharger mon portefeuille":"Rechaje bous mwen",
  "Solde insuffisant":"Balans lan pa sifi",
  "Recharger le portefeuille":"Rechaje bous la",
  "Plus tard":"Pita",
  "Vérification du compte...":"Ap verifye kont lan...",
  "Vérification du portefeuille...":"Ap verifye bous la...",
  "Paiement et activation...":"Peman ak aktivasyon...",
  "Réessayer":"Eseye ankò",
  "Programmes VAlex":"Pwogram VAlex",
  "Influenceur / Ambassadeur":"Enfliyansè / Anbasadè",
  "Programme Influenceur & Ambassadeur":"Pwogram Enfliyansè ak Anbasadè",
  "Présentez votre profil, envoyez votre candidature et suivez son état.":"Prezante pwofil ou, voye kandidati ou epi suiv sitiyasyon li.",
  "Candidature, collaborations et suivi":"Kandidati, kolaborasyon ak swivi",
  "Nom complet":"Non konplè","Nom public":"Non piblik",
  "Présentation":"Prezantasyon","Catégories de contenu":"Kategori kontni",
  "Pays de votre audience":"Peyi moun ki suiv ou yo",
  "Langues de votre audience":"Lang moun ki suiv ou yo",
  "Nombre approximatif d'abonnés":"Kantite moun ki suiv ou apeprè",
  "Profil TikTok":"Pwofil TikTok","Profil YouTube":"Pwofil YouTube",
  "Identifiant / nom d'utilisateur":"Idantifyan / non itilizatè",
  "Lien du profil":"Lyen pwofil la","Abonnés":"Moun ki suiv ou",
  "Enregistrer le brouillon":"Anrejistre bouyon an",
  "Envoyer ma candidature":"Voye kandidati mwen",
  "Votre candidature est en cours d'examen.":"Yo ap egzamine kandidati ou.",
  "Votre candidature est validée.":"Yo valide kandidati ou.",
  "Candidature refusée":"Yo refize kandidati a",
  "Aucun programme n'est encore activé pour ce compte.":"Pa gen pwogram ki aktive pou kont sa a ankò.",
  "Commissions disponibles":"Komisyon ki disponib","Commissions en attente":"Komisyon an atant",
  "Boutiques accompagnées":"Boutik w ap akonpaye","Commandes attribuées":"Kòmand ki asosye",
  "Vues visibles":"Vizyon ki disponib","Code ambassadeur":"Kòd anbasadè",
  "Aucune boutique accompagnée pour le moment.":"Ou poko akonpaye okenn boutik.",
  "Votre profil est prêt à être envoyé.":"Pwofil ou pare pou voye.",
  "Ajoutez au moins un profil TikTok ou YouTube.":"Ajoute omwen yon pwofil TikTok oswa YouTube.",
  "Cette candidature est déjà envoyée ou vérifiée.":"Kandidati sa a deja voye oswa verifye.",
  "Votre boutique n'est pas encore complète":"Boutik ou poko fin konfigire",
  "Obligatoire avant de publier":"Obligatwa anvan ou pibliye",
  "Présentation de la boutique":"Prezantasyon boutik la","Ville et département":"Vil ak depatman",
  "Politique de retour":"Règleman retou","Vérification d'identité":"Verifikasyon idantite",
  "Position GPS de la boutique":"Pozisyon GPS boutik la","Photo de la boutique":"Foto boutik la",
  "Logo de la boutique":"Logo boutik la","Zones livrées et frais":"Zòn livrezon ak frè yo",
  "Choisissez les départements que vous desservez, ou le retrait uniquement.":"Chwazi depatman ou sèvi yo, oswa chwazi vin pran sou plas sèlman.",
  "Indiquez les départements que vous desservez. Laisser vide signifie que vous ne livrez pas dans ce département; 0 signifie gratuit.":"Endike depatman ou sèvi yo. Kite yon chan vid si ou pa livre nan depatman sa a; mete 0 si livrezon an gratis.",
  "Indiquez les départements que vous desservez. Laissez vide un département que vous ne livrez pas; mettez 0 si la livraison est gratuite. Choisissez « Retrait sur place uniquement » si vous ne livrez pas.":"Endike depatman ou sèvi yo. Kite yon chan vid si ou pa livre nan depatman sa a; mete 0 si livrezon an gratis. Chwazi « Vin pran sou plas sèlman » si ou pa livre.",
  "Enregistrer mes zones":"Anrejistre zòn mwen yo",
  "Choisissez au moins un département desservi, ou le retrait uniquement.":"Chwazi omwen yon depatman ou sèvi, oswa chwazi vin pran sou plas sèlman.",
  "Le vendeur ne livre pas dans votre département.":"Vandè a pa livre nan depatman ou.",
  "Aucun moyen de paiement disponible.":"Pa gen mwayen peman ki disponib.",
  "Aucune boutique accompagnée renvoyée par le serveur.":"Sèvè a poko retounen okenn boutik ou akonpaye.",
  "Connexion impossible":"Koneksyon pa posib","Connectez-vous":"Konekte","Réessayez":"Eseye ankò",
  "Connexion requise":"Ou dwe konekte","En cours d'examen":"An kou evalyasyon",
  "Brouillon":"Bouyon","À corriger":"Pou korije","Devenir ambassadeur VAlex":"Vin anbasadè VAlex",
  "Réseaux sociaux":"Rezo sosyal","Enregistrement…":"Ap anrejistre…",
  "Paiement non disponible pour le moment":"Peman an poko disponib pou kounye a",
  "Moyens de paiement VAlex qui sont prévus":"Mwayen peman VAlex ki prevwa",
  "Le paiement central VAlex est désactivé dans la configuration.":"Peman santral VAlex la dezaktive nan konfigirasyon an.",
  "Le paiement central VAlex n'est pas disponible pour le moment.":"Peman santral VAlex la pa disponib pou kounye a.",
  "L'assistant est momentanément indisponible.":"Asistan an pa disponib pou moman an.",
  "Assistant IA":"Asistan IA","Contacter un agent":"Kontakte yon ajan",
  "Parler à un humain":"Pale ak yon moun","Langue":"Lang",
  "Plans acheteur et vendeur":"Plan pou achtè ak vandè",
"Paiement non disponible pour le moment":"Peman an poko disponib pou kounye a",
"Le paiement central VAlex est désactivé dans la configuration.":"Peman santral VAlex la dezaktive nan konfigirasyon an.",
"Le paiement central VAlex n'est pas disponible pour le moment.":"Peman santral VAlex la pa disponib pou kounye a.",
"VAlex ne peut pas vérifier l'état du paiement. Aucune commande ne sera envoyée.":"VAlex pa ka verifye sitiyasyon peman an. Pa gen okenn kòmand ki pral voye.",
"Le paiement central VAlex n'est pas disponible dans ce formulaire. Aucune opération de paiement n'a été lancée.":"Peman santral VAlex la pa disponib nan fòm sa a. Pa gen okenn operasyon peman ki lanse.",
"Ne transférez pas d'argent directement au vendeur depuis ce parcours. Le paiement direct ne bénéficie pas de la protection du paiement central VAlex.":"Pa voye lajan dirèkteman bay vandè a nan etap sa a. Peman dirèk la pa jwenn pwoteksyon peman santral VAlex.",
"Retourner au panier. Vos articles y restent enregistrés.":"Retounen nan panyen an. Pwodwi ou yo ap rete ladan l.",
"Livraison du vendeur":"Livrezon vandè a",
"Relais VAlex":"Relè VAlex","Votre relais VAlex":"Relè VAlex ou a",
"Le paiement est effectué via VAlex. Le relais ne reçoit pas votre argent et le suivi reste dans votre compte.":"Peman an fèt atravè VAlex. Relè a pa resevwa lajan ou; swivi a rete nan kont ou.",
"Un paiement groupé pour toutes les boutiques de votre panier.":"Yon sèl peman pou tout boutik ki nan panyen ou.",
"Adresse de livraison":"Adrès livrezon","Ajouter une adresse avant de commander.":"Ajoute yon adrès anvan ou pase kòmand.",
"Paiement sécurisé par VAlex":"Peman sekirize pa VAlex",
"Le paiement est regroupé dans une session sécurisée VAlex, même si votre panier contient plusieurs boutiques. VAlex confirme la commande uniquement après confirmation serveur du paiement.":"Peman an fèt nan yon sèl sesyon sekirize VAlex, menm si panyen ou gen plizyè boutik. VAlex konfime kòmand lan sèlman apre sèvè a konfime peman an.",
"Vous payez sur la page sécurisée de paiement VAlex.":"Ou peye sou paj peman sekirize VAlex la.",
"Vous payez sur la page sécurisée de paiement VAlex si ce moyen est disponible.":"Ou peye sou paj peman sekirize VAlex la si mwayen sa a disponib.",
"Ne transférez pas d’argent directement à un vendeur. VAlex ne reconnaît un paiement qu’après confirmation par le serveur.":"Pa voye lajan dirèkteman bay yon vandè. VAlex rekonèt peman an sèlman apre sèvè a konfime peman an.",
"Total estimé":"Total estime",
"Le montant définitif est calculé et vérifié par le serveur avant l’ouverture du paiement.":"Sèvè a kalkile epi verifye montan final la anvan li ouvri peman an.",
"Continuer vers le paiement sécurisé":"Kontinye pou peman sekirize a",
"Préparation du paiement…":"Ap prepare peman an…",
"Le paiement central VAlex n'est pas encore activé en production. Votre commande n'a pas été envoyée.":"Peman santral VAlex poko aktive an pwodiksyon. Kòmand ou a pa t voye.",
"Le paiement central VAlex n'est pas encore disponible en production. Aucun paiement n'a été lancé.":"Peman santral VAlex la poko disponib an pwodiksyon. Pa gen okenn peman ki te kòmanse.",
"Ajoutez un numéro haïtien valide de 8 chiffres dans votre profil avant de payer.":"Mete yon nimewo telefòn ayisyen valab ki gen 8 chif nan pwofil ou anvan ou peye.",
"Choisissez une adresse de livraison ou ajoutez-en une.":"Chwazi yon adrès livrezon oswa ajoute youn.",
"Commande ou moyen de paiement invalide.":"Kòmand lan oswa mwayen peman an pa valab.",
"Un ou plusieurs articles ne sont plus disponibles ou le stock est insuffisant. Vérifiez votre panier.":"Gen youn oswa plizyè atik ki pa disponib ankò oswa ki pa gen ase nan stòk. Verifye panyen ou.",
"Ce moyen de paiement n’est pas disponible. Choisissez un autre moyen affiché.":"Mwayen peman sa a pa disponib. Chwazi yon lòt mwayen ki parèt la.",

"Ce moyen de paiement n’est pas disponible pour le moment.":"Mwayen peman sa a pa disponib pou kounye a.",
"Paiement en attente":"Peman an an atant","Paiement confirmé":"Peman an konfime",
"Paiement VAlex indisponible":"Peman VAlex pa disponib",
"Le checkout réel n’est pas encore ouvert. Votre panier reste enregistré et aucune commande n’a été envoyée.":"Peman reyèl la poko louvri. Panyen ou rete anrejistre epi pa gen okenn kòmand ki te voye.",
"Pour protéger vos achats, VAlex vérifie que le paiement central est disponible avant de créer une commande payable.":"Pou pwoteje acha ou yo, VAlex verifye si peman santral la disponib anvan li kreye yon kòmand ki ka peye.",
"Retourner au panier":"Retounen nan panyen an",
"Paiement non confirmé":"Peman an poko konfime","Vérifier le paiement":"Verifye peman an",
"Vérification…":"Ap verifye…",
"Le statut est toujours en attente. Vous pouvez vérifier à nouveau dans quelques instants.":"Estati a toujou an atant. Ou ka verifye ankò nan kèk moman.",
"Paiement confirmé par VAlex. Le traitement de la commande se poursuit jusqu'à sa réception.":"VAlex konfime peman an. Tretman kòmand lan kontinye jiskaske yo resevwa li.",
"Le serveur n'a pas retourné le groupe de paiement.":"Sèvè a pa retounen gwoup peman an.",
"Le statut définitif vient du serveur, jamais du simple retour du navigateur.":"Se sèvè a ki bay estati final la; retou navigatè a poukont li pa sifi.",
"Ne payez pas une deuxième fois pendant cette vérification.":"Pa peye yon dezyèm fwa pandan verifikasyon sa a.",
"Retourner au panier":"Retounen nan panyen an",
"Voir mes commandes":"Gade kòmand mwen yo",
  "propose uniquement le retrait sur place.":"pwopoze sèlman pou vin pran sou plas.",
  "Le relais choisi n'est pas disponible pour cette boutique.":"Pwen relè ou chwazi a pa disponib pou boutik sa a.",
  "Votre compte doit posséder une adresse email valide pour payer.":"Kont ou dwe gen yon adrès imèl valab pou peye.",
  "Le service de paiement n'a pas retourné de lien sécurisé.":"Sèvis peman an pa retounen yon lyen sekirize.",
  "La session de paiement n'a pas pu être créée.":"Nou pa t kapab kreye sesyon peman an.",
  "Paiement VAlex":"Peman VAlex",
  "Connectez-vous pour retrouver votre paiement.":"Konekte pou jwenn peman ou.",
  "Paiement confirmé":"Peman konfime",
  "Le paiement a été confirmé. Vos commandes sont enregistrées dans VAlex.":"Peman an konfime. Kòmand ou yo anrejistre nan VAlex.",
  "Aucun paiement réussi n'a été confirmé. Votre panier peut être réutilisé.":"Pa gen okenn peman ki reyisi ki konfime. Ou ka sèvi ak panyen ou ankò.",
  "Vous êtes revenu du parcours de paiement. Vérifiez son état avant de recommencer : une vérification peut être en cours.":"Ou retounen soti nan etap peman an. Verifye estati a anvan ou rekòmanse: verifikasyon an ka toujou an kou.",
  "Nous attendons la confirmation du paiement par le serveur VAlex. Ne payez pas une deuxième fois pendant cette vérification.":"N ap tann sèvè VAlex konfime peman an. Pa peye yon dezyèm fwa pandan verifikasyon sa a.",
  "Référence VAlex":"Referans VAlex",
  "Montant":"Montan",
  "Le traitement de la commande dépend de la confirmation de réception.":"Tretman kòmand lan depann de konfimasyon resepsyon an.",
  "Vérifier le paiement":"Verifye peman an",
  "Les statistiques sur 90 jours sont réservées aux boutiques Pro déjà activées.":"Estatistik sou 90 jou yo rezève pou boutik Pro ki deja aktive.",
  "La vitrine IA premium est réservée aux boutiques Pro déjà activées.":"Vitrin IA primyòm nan rezève pou boutik Pro ki deja aktive.",
  "Cette fonction est réservée aux boutiques VAlex Pro.":"Fonksyon sa a rezève pou boutik VAlex Pro.",
  "Influenceur":"Enfliyansè",
  "Ambassadeur / partenaire":"Anbasadè / patnè",
  "Création de contenu et collaborations":"Kreyasyon kontni ak kolaborasyon",
  "Au moins un département desservi":"Omwen yon depatman ou sèvi",
  "Laissez les autres champs vides si vous ne livrez pas; 0 signifie gratuit.":"Kite lòt chan yo vid si ou pa livre; 0 vle di gratis.",
  "Indiquez seulement les départements que vous desservez. Laissez un champ vide si vous ne livrez pas dans ce département; mettez 0 si la livraison est gratuite. Si vous ne livrez jamais, choisissez « retrait seulement » plus haut.":"Endike sèlman depatman ou sèvi yo. Kite yon chan vid si ou pa livre nan depatman sa a; mete 0 si livrezon an gratis. Si ou pa livre ditou, chwazi « vin pran sou plas sèlman » anlè a.",
  "Enregistrer les frais":"Anrejistre frè yo",
  "Indiquez au moins un département desservi; laissez les autres vides et mettez 0 si c'est gratuit.":"Endike omwen yon depatman ou sèvi; kite lòt yo vid epi mete 0 si li gratis.",
  "Impossible de vérifier la publication. Réessayez.":"Nou pa ka verifye piblikasyon an. Eseye ankò.",
  "Vérification de publication":"Verifikasyon piblikasyon",
  "Le serveur n'a pas pu vérifier les conditions. Réessayez.":"Sèvè a pa t kapab verifye kondisyon yo. Eseye ankò.",
  "Position de ma boutique":"Pozisyon boutik mwen",
  "Optionnel":"Opsyonèl",
"Kreyòl":"Kreyòl","Français":"Franse",
  "Plus de visibilité pour vos produits":"Plis vizibilite pou pwodwi ou yo",
  "VAlex peut montrer vos articles sur ses réseaux sociaux.":"VAlex ka montre pwodwi ou yo sou rezo sosyal li yo.",
  "Visibilité":"Vizibilite",
  "Où ?":"Ki kote?",
  "TikTok, Facebook, Instagram et WhatsApp":"TikTok, Facebook, Instagram ak WhatsApp",
  "Ce que VAlex montre":"Sa VAlex montre",
  "Photos, vidéos, nom et prix":"Foto, videyo, non ak pri",
  "Gratuit et facultatif":"Gratis, ou pa oblije",
  "Changer d'avis":"Chanje lide",
  "À tout moment, ici ou dans « Ma boutique »":"Nenpòt lè, isit la oswa nan « Boutik mwen »",
  "Connectez-vous avec le compte de votre boutique pour accepter.":"Konekte ak kont boutik ou a pou w aksepte.",
  "Seul le propriétaire de la boutique peut faire ce choix.":"Se mèt boutik la sèlman ki ka fè chwa sa a.",
  "Il faut une boutique sur VAlex pour activer cette option.":"Ou bezwen yon boutik sou VAlex pou w aktive opsyon sa a.",
  "Lecture de votre choix…":"N ap gade chwa ou a…",
  "C'est activé.":"Li aktive.",
  "VAlex peut montrer vos produits.":"VAlex ka montre pwodwi ou yo.",
  "Retirer mon accord":"Retire akò mwen",
  "J'accepte":"Mwen dakò",
  "Visibilité activée.":"Vizibilite a aktive.",
  "Visibilité désactivée.":"Vizibilite a dezaktive.",
  "Défis influenceurs":"Defi enfliyansè",
  "Des récompenses par paliers, vérifiées par VAlex et versées dans le portefeuille.":"Rekonpans pa etap, VAlex verifye yo epi mete yo nan pòtfèy ou.",
  "Comment ça marche":"Kijan sa mache",
  "1. Inscrivez-vous.":"1. Enskri.",
  "VAlex vérifie votre profil TikTok.":"VAlex verifye pwofil TikTok ou.",
  "2. Choisissez une campagne.":"2. Chwazi yon kanpay.",
  "Chaque boutique fixe elle-même la récompense et le nombre de vues à atteindre.":"Chak boutik deside rekonpans lan ak kantite vi pou rive.",
  "3. Publiez votre vidéo.":"3. Pibliye videyo ou.",
  "Le premier créateur validé à chaque palier est payé dans son portefeuille VAlex.":"Premye kreyatè ki valide nan chak etap touche nan pòtfèy VAlex li.",
  "Connectez-vous pour voir les campagnes ouvertes et vous inscrire.":"Konekte pou w wè kanpay ki louvri yo epi enskri.",
  "Défis vidéo":"Defi videyo",
  "Partagez votre lien. Le premier à atteindre un palier de clics gagne la récompense.":"Pataje lyen ou. Premye moun ki rive nan yon etap klik genyen rekonpans lan.",
  "Participer":"Patisipe",
  "clics":"klik",
  "clics comptés":"klik konte",
  "Ouvre bientôt":"Ap louvri talè",
  "déjà gagné":"deja genyen",
  "Participants :":"Patisipan :",
  "Participants":"Patisipan",
  "Meilleur score :":"Pi bon eskò :",
  "Date limite :":"Dat limit :",
  "Date limite":"Dat limit",
  "Prenez votre lien dès maintenant. Les clics comptent à partir de l’ouverture du défi.":"Pran lyen ou depi kounye a. Klik yo ap konte lè defi a louvri.",
  "Se connecter pour participer":"Konekte pou w patisipe",
  "Recevoir mon lien":"Resevwa lyen mwen",
  "1. Recevez votre lien.":"1. Resevwa lyen ou.",
  "Il est unique : VAlex sait que les clics viennent de vous.":"Li inik : VAlex konnen klik yo soti nan ou.",
  "2. Publiez votre vidéo.":"2. Pibliye videyo ou.",
  "Sur la plateforme de votre choix. Mettez le lien sous la vidéo ou dans votre bio.":"Sou nenpòt platfòm ou vle. Mete lyen an anba videyo a oswa nan byo ou.",
  "3. Arrivez le premier.":"3. Rive an premye.",
  "La première personne à atteindre un palier gagne sa récompense. Chaque palier peut avoir un gagnant différent.":"Premye moun ki rive nan yon etap genyen rekonpans lan. Chak etap ka gen yon lòt ganyan.",
  "Tout le monde peut participer.":"Tout moun ka patisipe.",
  "Un même téléphone ou une même connexion Internet compte une seule fois.":"Menm telefòn nan oswa menm koneksyon entènèt la konte yon sèl fwa.",
  "Les robots et les clics achetés ne sont pas payés.":"Nou pa peye pou robo ak klik moun achte.",
  "VAlex vérifie le gagnant, puis le paie dans son portefeuille VAlex.":"VAlex verifye ganyan an, apre sa li peye l nan pòtfèy VAlex li.",
  "Le défi n’est pas encore ouvert. Vos clics compteront à l’ouverture.":"Defi a poko louvri. Klik ou yo ap konte lè li louvri.",
  "Ce défi est terminé.":"Defi sa a fini.",
  "Prochain palier :":"Pwochen etap :",
  "Payé dans votre portefeuille.":"Peye nan pòtfèy ou.",
  "Gagné ! VAlex vérifie avant de payer.":"Ou genyen! VAlex ap verifye anvan li peye.",
  "Gagné ! Donnez le lien de votre publication pour être payé.":"Ou genyen! Bay lyen piblikasyon ou a pou w touche.",
  "Copier mon lien":"Kopye lyen mwen",
  "Lien copié":"Lyen an kopye",
  "Actualiser":"Mete ajou",
  "Où avez-vous publié ? Collez le lien":"Ki kote ou pibliye l? Kole lyen an",
  "Il sert seulement à vérifier avant le paiement.":"Se sèlman pou nou verifye anvan nou peye.",
  "Aucun défi ouvert pour le moment.":"Pa gen defi louvri pou kounye a.",
  "Créer un défi":"Kreye yon defi",
  "Vous choisissez trois paliers. Chaque récompense est payée une seule fois, au premier arrivé. Publication gratuite ; VAlex prend 5 % sur les récompenses.":"Ou chwazi twa etap. Chak rekonpans peye yon sèl fwa, bay premye moun ki rive. Piblikasyon gratis ; VAlex pran 5 % sou rekonpans yo.",
  "Page ouverte par les liens":"Paj lyen yo louvri",
  "Ce que la vidéo doit montrer":"Sa videyo a dwe montre",
  "Image (facultatif)":"Imaj (si ou vle)",
  "Nombre de clics":"Kantite klik",
  "Récompense (GDS)":"Rekonpans (GDS)",
  "Palier 1":"Etap 1",
  "Palier 2":"Etap 2",
  "Palier 3":"Etap 3",
  "Récompenses":"Rekonpans",
  "Commission 5 %":"Komisyon 5 %",
  "Total à réserver":"Total pou rezève",
  "Rien n’est débité maintenant. Le budget est réservé quand vous ouvrez le défi.":"Nou pa retire anyen kounye a. Nou rezève bidjè a lè ou louvri defi a.",
  "Réserver et ouvrir le défi":"Rezève epi louvri defi a",
  "À gagner":"Pou genyen",
  "Personne ne participe encore.":"Pa gen moun ki patisipe ankò.",
  "Cette somme quitte votre solde disponible. Vous pouvez annuler sans frais tant que personne ne participe. Ensuite, elle reste réservée jusqu’à la date limite.":"Lajan sa a soti nan balans disponib ou. Ou ka anile gratis toutotan pèsonn pa patisipe. Apre sa, li rete rezève jiska dat limit la.",
};

/* Libellés de la fiche produit, options des listes et messages de reprise. */
Object.assign(FRENCH_TO_HT, {
  "Nouveau produit":"Nouvo pwodwi",
  "Modifier le produit":"Modifye pwodwi a",
  "Plus la fiche est précise, moins vous aurez de retours.":"Plis fich pwodwi a presi, se mwens retou w ap jwenn.",
  "L'article":"Atik la",
  "Variantes et stock":"Varyant ak estòk",
  "Photos":"Foto",
  "Nom du produit":"Non pwodwi a",
  "Donnez un nom clair.":"Bay pwodwi a yon non ki klè.",
  "Décrivez ce que c'est, pas ce que vous en pensez.":"Dekri sa li ye, pa opinyon ou sou li.",
  "Code-barres":"Kòd ba",
  "— remplit la fiche tout seul":"— ranpli fich la otomatikman",
  "Scannez ou tapez les chiffres":"Eskane oswa antre chif yo",
  "Scanner":"Eskane",
  "Parfums, crèmes, lait, téléphones en boîte : scannez, on remplit le nom et la marque.":"Pafen, krèm, lèt, telefòn nan bwat: eskane kòd la pou ranpli non ak mak la.",
  "Rayon":"Kategori prensipal",
  "Sous-rayon":"Sou-kategori",
  "Choisir…":"Chwazi…",
  "Choisissez bien : c'est là que les clients chercheront. VAlex peut corriger une catégorie mal choisie.":"Chwazi kategori ki kòrèk la: se la kliyan yo ap chèche pwodwi a. VAlex ka korije yon move kategori.",
  "État":"Eta pwodwi a",
  "Neuf":"Nèf",
  "Comme neuf":"Tankou nèf",
  "Très bon état":"Trè bon eta",
  "Bon état":"Bon eta",
  "État correct":"Eta akseptab",
  "Pour qui ?":"Pou kiyès?",
  "Femme":"Fanm",
  "Homme":"Gason",
  "Enfant":"Timoun",
  "Tout le monde":"Tout moun",
  "Sert aux onglets Femmes, Hommes, Enfants de l'accueil.":"Sa ede klase pwodwi a nan seksyon Fanm, Gason oswa Timoun sou paj dakèy la.",
  "Plus d'options":"Plis opsyon",
  "Occasions":"Okazyon",
  "Tous les jours":"Chak jou",
  "Travail":"Travay",
  "Église":"Legliz",
  "Fête":"Fèt",
  "Plage":"Plaj",
  "Sport":"Espò",
  "Âge (enfants)":"Laj (timoun)",
  "Fille ou garçon":"Tifi oswa tigason",
  "Fille":"Tifi",
  "Garçon":"Tigason",
  "Les deux":"Toulède",
  "Existe en grande taille":"Disponib nan gwo tay tou",
  "Prix en GDS":"Pri an GDS",
  "Prix supérieur à zéro.":"Pri a dwe pi gran pase zewo.",
  "Prix barré":"Ansyen pri",
  "Description":"Deskripsyon",
  "Matière, coupe, défauts éventuels…":"Materyèl, koupe, nenpòt defo…",
  "Signalez les défauts. Un acheteur prévenu ne réclame pas.":"Di si gen defo. Lè kliyan an konnen davans, sa evite reklamasyon.",
  "Vendu":"Mòd vant",
  "À la pièce":"Pa grenn",
  "Par caisse":"Pa kès",
  "Par carton":"Pa katon",
  "Par paquet":"Pa pake",
  "Par sac":"Pa sak",
  "Par douzaine":"Pa douzèn",
  "Maximum par client et par jour":"Maksimòm pou chak kliyan pa jou",
  "Pour les articles rares : un seul client ne peut pas tout acheter pour revendre plus cher.":"Pou atik ki ra: yon sèl kliyan pa ka achte tout kantite a pou revann pi chè.",
  "Couleur de cette fiche":"Koulè fich sa a",
  "Ex. Rouge":"Egzanp: Wouj",
  "Livraison de cet article":"Livrezon atik sa a",
  "Frais habituels de ma boutique":"Frè livrezon nòmal boutik mwen",
  "Ceux réglés dans « Livraison ».":"Sa ou te mete nan seksyon « Livrezon » an.",
  "Livraison incluse dans le prix":"Livrezon deja nan pri a",
  "Le client ne paie rien de plus.":"Kliyan an pa peye anyen anplis.",
  "Frais pour cet article":"Frè pou atik sa a",
  "Pour un article lourd ou fragile.":"Pou yon atik ki lou oswa frajil.",
  "Indiquez un montant.":"Antre montan an.",
  "Le client peut toujours venir chercher l'article chez vous : il ne paie alors pas la livraison.":"Kliyan an ka toujou vin chèche atik la lakay ou; nan ka sa a, li pa peye frè livrezon.",
  "Garder en brouillon":"Kenbe kòm bouyon",
  "Jusqu'à 8 photos. La première sert de vignette. Fond clair, lumière du jour, l'article seul. La vidéo se publie depuis l'onglet Vidéos.":"Ou ka ajoute jiska 8 foto. Premye a sèvi kòm imaj prensipal. Itilize yon fon klè, limyè lajounen, epi mete pwodwi a poukont li. Videyo a pibliye nan seksyon Videyo.",
  "Prendre une photo":"Pran yon foto",
  "Choisir dans la galerie":"Chwazi nan galri a",
  "Choisir plusieurs photos":"Chwazi plizyè foto",
  "Cet article existe en plusieurs tailles ou couleurs":"Atik sa a disponib nan plizyè tay oswa koulè",
  "Chaque combinaison taille × couleur a son propre stock et son propre prix. Laissez décoché pour une pièce unique.":"Chak konbinezon tay × koulè gen pwòp estòk ak pri pa li. Kite opsyon an dezaktive pou yon atik inik.",
  "Ajouter une variante":"Ajoute yon varyant",
  "Taille":"Tay",
  "Couleur":"Koulè",
  "Quantité":"Kantite",
  "Prix GDS":"Pri GDS",
  "Prix pour 3":"Pri pou 3",
  "Prix pour 12":"Pri pou 12",
  "facultatif":"opsyonèl",
  "Masquer les mesures":"Kache mezi yo",
  "Mesures de cette variante":"Mezi varyant sa a",
  "Ajouter":"Ajoute",
  "Catalogue temporairement indisponible":"Katalòg la pa disponib pou kounye a",
  "Les catégories nécessaires à la création du produit ne sont pas encore chargées. Vos saisies ne seront pas perdues : réessayez lorsque la connexion est rétablie.":"Kategori ki nesesè pou kreye pwodwi a poko chaje. Sa ou te ekri yo pap pèdi: eseye ankò lè koneksyon an retabli.",
  "Réessayer":"Eseye ankò",
  "Vérification…":"Verifikasyon…",
  "Le catalogue est toujours indisponible. Réessayez dans un instant.":"Katalòg la poko disponib. Eseye ankò nan yon ti moman.",
  "Catalogue chargé.":"Katalòg la chaje.",
  "La tentative de connexion a expiré. Reconnectez-vous pour continuer.":"Tan pou konekte a ekspire. Konekte ankò pou kontinye.",
  "Paiement de la commande":"Peman kòmand lan",
  "Paiement centralisé VAlex":"Peman santralize VAlex",
  "Le paiement se fait dans le parcours sécurisé de VAlex. La commande n’est confirmée qu’après validation du paiement par le serveur.":"Peman an fèt nan etap sekirize VAlex la. Kòmand lan konfime sèlman apre sèvè a fin valide peman an.",
  "Ne demandez pas de transfert direct au vendeur pour une commande passée sur VAlex. La disponibilité du paiement est vérifiée au moment de commander.":"Pa mande kliyan an voye lajan dirèkteman bay vandè a pou yon kòmand sou VAlex. Sistèm nan verifye si peman an disponib lè kliyan an pase kòmand lan.",
  "Paiement VAlex":"Peman VAlex",
  "Checkout central activé":"Peman santral aktive",
  "Checkout central indisponible":"Peman santral pa disponib",
  "MonCash via VAlex (paiement sécurisé)":"MonCash atravè VAlex (peman sekirize)",
  "Paiement sécurisé VAlex momentanément indisponible":"Peman sekirize VAlex pa disponib pou kounye a",
  "État du paiement VAlex à vérifier":"Estati peman VAlex la bezwen verifye",
  "Délai annoncé":"Delè anonse",
  "Possible":"Posib",
  "Exemple":"Egzanp",
  "Option express locale possible":"Opsyon livrezon rapid lokal posib",
  "Envoi en province par bus possible":"Voye nan pwovens pa bis posib",
  "Retrait gratuit chez le vendeur":"Vin pran pwodwi a gratis lakay vandè a",
  "Politique de retour non renseignée":"Règleman retou a poko presize",
  "Pas de retour":"Pa gen retou",
  "Échange possible":"Echanj posib",
  "Retour sous 3 jours":"Retou posib nan 3 jou",
  "Retour sous 7 jours":"Retou posib nan 7 jou",
  "Livraison et paiement":"Livrezon ak peman",
  "Aucun supplément de livraison (0 GDS)":"Pa gen frè livrezon anplis (0 GDS)",
  "Aucun frais de livraison supplémentaire enregistré (0 GDS)":"Pa gen frè livrezon anplis ki anrejistre (0 GDS)",
  "Tarif selon le département · calculé avec l’adresse choisie":"Frè livrezon an kalkile selon depatman adrès ou chwazi a",
  "Zones de livraison non précisées":"Zòn livrezon yo poko presize",
  "Conditions de livraison à confirmer avec le vendeur":"Kondisyon livrezon yo pou konfime ak vandè a",
  "Retour à mes produits":"Retounen nan pwodwi mwen yo",
  "Prix barré":"Ansyen pri",
  "Étape 1 sur 6":"Etap 1 sou 6",
  "Médias & identité visuelle":"Foto ak idantite vizyèl",
  "Identité du produit":"Idantite pwodwi a",
  "Description & public":"Deskripsyon ak piblik la",
  "Prix & livraison":"Pri ak livrezon",
  "Vérification finale":"Dènye verifikasyon",
  "Enregistrer le brouillon":"Sove bouyon an",
  "Retour aux produits":"Retounen nan pwodwi yo",
  "Continuer":"Kontinye",
  "Précédent":"Anvan",
  "Vérifier et continuer":"Verifye epi kontinye",
  "Publier le produit":"Pibliye pwodwi a",
  "Enregistrer les modifications":"Anrejistre modifikasyon yo",
  "Voir l’aperçu du produit":"Gade aperçu pwodwi a",
  "Masquer l’aperçu":"Kache aperçu a",
  "Aperçu client":"Aperçu kliyan",
  "Score & audit":"Nòt ak verifikasyon",
  "Aperçu SEO":"Aperçu SEO",
  "Score de qualité":"Nòt kalite",
  "Photos du produit":"Foto pwodwi a"
});

/* Tableau de bord vendeur, menu de la boutique et page Compte. */
Object.assign(FRENCH_TO_HT, {
  "Mon profil": "Pwofil mwen",
  "Déconnexion": "Dekonekte",
  "Commandes": "Kòmand",
  "Faites venir vos clients": "Fè kliyan ou yo vini",
  "Partagez le lien de votre boutique dans votre statut WhatsApp, votre bio Instagram ou TikTok.": "Pataje lyen boutik ou nan estati WhatsApp ou, nan pwofil Instagram ou oswa TikTok ou.",
  "Partager ma boutique": "Pataje boutik mwen",
  "Ajouter un produit": "Ajoute yon pwodwi",
  "Votre boutique est complète. Faites-la connaître.": "Boutik ou konplè. Fè moun konnen l.",
  "Produits enregistrés": "Pwodwi anrejistre",
  "Visibles par les clients": "Kliyan yo ka wè yo",
  "En rupture": "Pa gen ankò",
  "Valeur du stock": "Valè estòk la",
  "Mise en route": "Pou kòmanse",
  "Ajouter le logo de la boutique": "Ajoute logo boutik la",
  "Une boutique sans image inspire moins confiance.": "Yon boutik san imaj bay mwens konfyans.",
  "Publier un premier produit": "Pibliye premye pwodwi ou",
  "Sans produit, votre page publique est vide.": "San pwodwi, paj piblik ou vid.",
  "Atteindre 5 produits": "Rive nan 5 pwodwi",
  "En dessous de cinq articles, les visiteurs repartent.": "Lè gen mwens pase senk atik, vizitè yo ale.",
  "Régler vos conditions de livraison": "Regle kondisyon livrezon ou yo",
  "Chaque produit en hérite.": "Yo aplike sou chak pwodwi.",
  "Page publique :": "Paj piblik :",
  "Voir ma boutique comme un client": "Gade boutik mwen tankou yon kliyan",
  "Ventes des 7 derniers jours": "Lavant 7 dènye jou yo",
  "Tout voir": "Gade tout",
  "Conseiller de vente": "Konseye lavant",
  "Demander au conseiller": "Mande konseye a",
  "Fais le point sur ma boutique": "Fè yon ti rale sou boutik mwen",
  "Pourquoi je ne vends pas ?": "Poukisa mwen pa vann?",
  "Quels produits mettre en avant ?": "Ki pwodwi pou m mete devan?",
  "Obtenez le badge « Vérifiée par VAlex »": "Jwenn badj « Verifye pa VAlex » la",
  "Complétez votre profil": "Ranpli pwofil ou",
  "Ajoutez votre adresse pour commander plus vite.": "Ajoute adrès ou pou kòmande pi vit.",
  "Vos conversations avec les vendeurs": "Konvèsasyon ou ak vandè yo",
  "Produits et commandes": "Pwodwi ak kòmand",
  "Mon portefeuille": "Bous mwen",
  "Soldes et historique": "Balans ak istwa",
  "Informations et paramètres": "Enfòmasyon ak paramèt",
  "Mes vidéos": "Videyo mwen yo",
  "Vos publications vidéo": "Videyo ou pibliye yo",
  "Vidéos enregistrées": "Videyo anrejistre",
  "Retrouver les vidéos gardées": "Jwenn videyo ou te sere yo",
  "Mes remboursements": "Ranbousman mwen yo",
  "Suivre l'état de mes demandes": "Swiv kote demann mwen yo ye",
  "Assistance": "Asistans",
  "Suivre mes demandes": "Swiv demann mwen yo",
  "Espace Ambassadeur": "Espas Anbasadè",
  "Votre tableau de bord et vos collaborations VAlex": "Tablo ou ak kolaborasyon VAlex ou yo",
  "Sécurité du compte": "Sekirite kont lan",
  "Mot de passe et accès": "Modpas ak aksè",
  "Payer la commande de quelqu'un": "Peye kòmand yon lòt moun",
  "Avec le code à 8 chiffres qu'il vous a envoyé.": "Ak kòd 8 chif li te voye ba ou a.",
  "1er mois gratuit après validation": "Premye mwa a gratis apre validasyon",
  "Aucune vidéo pour le moment": "Pa gen videyo pou kounye a",
  "Se connecter pour publier": "Konekte pou pibliye",
  "Publiez une vidéo de produit ou une publication libre pour présenter une application, un service, une promotion ou un tutoriel.": "Pibliye yon videyo pwodwi oswa yon piblikasyon lib pou prezante yon aplikasyon, yon sèvis, yon pwomosyon oswa yon leson.",
  "Votre catalogue est vide.": "Katalòg ou vid.",
  "Rien à vendre pour l'instant": "Pa gen anyen pou vann pou kounye a",
  "Créer mon premier produit": "Kreye premye pwodwi mwen",
  "Acceptez la commande, puis livrez-la vous-même ou préparez-la pour le retrait sur place.": "Aksepte kòmand lan, epi livre l ou menm oswa prepare l pou kliyan an vin pran l.",
  "Ce qui marche dans votre boutique, jour par jour.": "Sa k ap mache nan boutik ou, jou apre jou.",
  "Exporter Excel": "Ekspòte Excel",
  "7 jours": "7 jou",
  "30 jours": "30 jou",
  "90 jours": "90 jou",
  "Ces informations apparaissent en haut de votre page publique.": "Enfòmasyon sa yo parèt anlè paj piblik ou.",
  "VAlex Boutique ne livre pas à votre place : vous restez responsable de la remise du colis. Le client paie sur VAlex, jamais au moment de la livraison.": "VAlex Boutique pa livre nan plas ou: se ou ki responsab remèt pake a. Kliyan an peye sou VAlex, jamè nan moman livrezon an."
});

/* Phrases qui contiennent un nombre, un nom ou une date. */
const HT_MONTHS = {janvier:"janvye",février:"fevriye",mars:"mas",avril:"avril",mai:"me",juin:"jen",juillet:"jiyè",août:"out",septembre:"septanm",octobre:"oktòb",novembre:"novanm",décembre:"desanm"};
const HT_PATTERNS = [
  [/^Bonjour (.+)$/, (m) => "Bonjou " + m[1]],
  [/^Il reste (\d+) choses? à régler\.$/, (m) => "Rete " + m[1] + " bagay pou regle."],
  [/^(\d+) sur (\d+)$/, (m) => m[1] + " sou " + m[2]],
  [/^Gratuit jusqu'au (\d+)(?:er)? (\S+) (\d{4}) inclus$/, (m) => "Gratis jiska " + m[1] + " " + (HT_MONTHS[m[2]] || m[2]) + " " + m[3]],
  [/^Il reste (\d+) jours\. Aucune carte demandée, aucun prélèvement automatique\. Aucune commission sur vos ventes\.$/, (m) => "Rete " + m[1] + " jou. Nou pa mande kat, nou pa pran lajan otomatikman. Pa gen komisyon sou lavant ou."]
];
function translatePattern(value) {
  const text = String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  if (!text || text.length > 160) return null;
  for (const [pattern, build] of HT_PATTERNS) {
    const match = text.match(pattern);
    if (match) return build(match);
  }
  return null;
}


const KEY = "valex_language_preference";
let language = "ht";
try {
  const saved = localStorage.getItem(KEY);
  language = saved === "fr" ? "fr" : "ht";
} catch (_) {}

const dictionary = new Map(
  Object.entries(FRENCH_TO_HT).map(([fr, ht]) => [fr.trim().toLocaleLowerCase("fr"), ht])
);
const originalText = new WeakMap();
const lastText = new WeakMap();
const originalAttributes = new WeakMap();
const lastAttributes = new WeakMap();

function normalize(value) {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim().toLocaleLowerCase("fr");
}
function preserveWhitespace(original, translated) {
  const leading = (String(original).match(/^\s*/) || [""])[0];
  const trailing = (String(original).match(/\s*$/) || [""])[0];
  return leading + translated + trailing;
}
function translateText(textNode) {
  const parent = textNode.parentElement;
  if (!parent || parent.closest("script,style,noscript,textarea,input,[data-no-translate]")) return;
  const current = textNode.nodeValue || "";
  const previous = lastText.get(textNode);
  let base = originalText.get(textNode);
  if (base === undefined || (previous !== undefined && current !== previous)) {
    base = current;
    originalText.set(textNode, base);
  }
  const translated = language === "ht" ? (dictionary.get(normalize(base)) || translatePattern(base)) : null;
  const next = translated ? preserveWhitespace(base, translated) : base;
  if (current !== next) textNode.nodeValue = next;
  lastText.set(textNode, next);
}
function translateAttribute(element, name) {
  const current = element.getAttribute(name);
  if (current === null) return;
  let originals = originalAttributes.get(element);
  if (!originals) { originals = new Map(); originalAttributes.set(element, originals); }
  let applied = lastAttributes.get(element);
  if (!applied) { applied = new Map(); lastAttributes.set(element, applied); }
  const previous = applied.get(name);
  let base = originals.get(name);
  if (base === undefined || (previous !== undefined && current !== previous)) {
    base = current;
    originals.set(name, base);
  }
  const translated = language === "ht" ? dictionary.get(normalize(base)) : null;
  const next = translated ? preserveWhitespace(base, translated) : base;
  if (current !== next) element.setAttribute(name, next);
  applied.set(name, next);
}
function translateRoot(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current;
  while ((current = walker.nextNode())) translateText(current);
  if (root.querySelectorAll) {
    root.querySelectorAll("[placeholder],[aria-label],[title],[alt]").forEach((element) => {
      ["placeholder","aria-label","title","alt"].forEach((name) => translateAttribute(element, name));
    });
  }
  document.documentElement.lang = language === "ht" ? "ht" : "fr";
}
function setLanguage(value) {
  language = value === "fr" ? "fr" : "ht";
  try { localStorage.setItem(KEY, language); } catch (_) {}
  document.documentElement.lang = language === "ht" ? "ht" : "fr";
  translateRoot(document.body);
  window.dispatchEvent(new CustomEvent("valex:language-change", { detail: { language: language } }));
}
function addPaymentLogos() {
  document.querySelectorAll("#view label.pick strong").forEach((strong) => {
    const name = normalize(strong.textContent);
    const src = name === "moncash" ? "/moncash.svg" : name === "natcash" ? "/natcash.svg" : "";
    if (!src || strong.querySelector(".valex-payment-logo")) return;
    const image = document.createElement("img");
    image.className = "valex-payment-logo";
    image.src = src;
    image.alt = "";
    image.width = 28;
    image.height = 28;
    image.setAttribute("aria-hidden", "true");
    strong.prepend(image);
    strong.classList.add("valex-payment-brand");
  });
}
function addStyle() {
  if (document.getElementById("valex-language-style")) return;
  const css = [
    ".tabbar a.on{color:#C29A42!important;position:relative;text-shadow:0 0 10px rgba(194,154,66,.16)}",
    ".tabbar a.on svg{filter:drop-shadow(0 0 5px rgba(194,154,66,.42))!important;transform:translateY(-2px) scale(1.06)!important}",
    ".tabbar a.on:after{content:'';position:absolute;top:1px;left:50%;width:5px;height:5px;border-radius:50%;background:#D4AF55;box-shadow:0 0 9px rgba(212,175,85,.85);transform:translateX(-50%)}",
    ".nav a.item.on{color:#B88B34!important;background:rgba(212,175,85,.10);box-shadow:inset 3px 0 0 #D4AF55}",
    ".valex-payment-brand{display:inline-flex;align-items:center;gap:8px}",
    ".valex-payment-logo{width:28px;height:28px;object-fit:contain;border-radius:7px;flex:0 0 auto}",
    ".valex-programs__heading{background:#FAF7EF;font-weight:800;color:#805F20}",
    ".valex-programs__heading>span{font-weight:800}",
    ".valex-programs .lrow:last-child{border-bottom:0}",
    ".valex-program-page{padding-bottom:18px}",
    ".valex-program-page .valex-status{border:1px solid var(--line);border-radius:12px;padding:12px;background:#FAF7EF;margin:12px 0}",
    ".valex-program-page .valex-field{margin:12px 0}",
    ".valex-program-page .valex-field label{display:block;font-size:13px;font-weight:700;margin-bottom:6px}",
    ".valex-program-page .valex-field input,.valex-program-page .valex-field textarea{width:100%;border:1px solid var(--line);border-radius:9px;padding:11px;font:inherit;background:#fff;color:var(--ink)}",
    ".valex-program-page .valex-field textarea{min-height:90px;resize:vertical}",
    ".valex-program-page .valex-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}",
    ".valex-program-page .valex-statgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}",
    ".valex-program-page .valex-stat{border:1px solid var(--line);border-radius:12px;padding:12px;background:#fff}",
    ".valex-program-page .valex-stat b{display:block;font-size:20px}",
    ".valex-program-page .valex-stat span{font-size:12px;color:var(--ink-3)}"
  ].join("\n");
  const style = document.createElement("style");
  style.id = "valex-language-style";
  style.textContent = css;
  document.head.appendChild(style);
}
function patchAiLanguage() {
  const client = window.sb;
  if (!client || !client.functions || typeof client.functions.invoke !== "function") return;
  const nativeInvoke = client.functions.invoke;
  if (nativeInvoke.__valexLanguagePatched) return;
  const invoke = nativeInvoke.bind(client.functions);
  const wrapped = function(name, options) {
    if (name === "valex-ai") {
      const next = Object.assign({}, options || {});
      next.body = Object.assign({}, (options && options.body) || {}, { language: language });
      return invoke(name, next);
    }
    return invoke(name, options);
  };
  Object.defineProperty(wrapped, "__valexLanguagePatched", { value: true });
  client.functions.invoke = wrapped;
}
function refresh() {
  translateRoot(document.body);
  addPaymentLogos();
  addStyle();
  patchAiLanguage();
}
window.VAlexLocale = {
  getLanguage: () => language,
  setLanguage,
  refresh,
  translate: (value) => language === "ht" ? (dictionary.get(normalize(value)) || value) : value
};
document.documentElement.lang = language === "ht" ? "ht" : "fr";
refresh();
/* Garde-fou : l'observateur ne s'écoute pas lui-même. Les changements sont
   regroupés, puis l'observation est coupée pendant la traduction. Même si une
   fonction réécrit un nœud, elle ne peut plus relancer une boucle infinie. */
const observeOptions = { childList: true, subtree: true, characterData: true };
let refreshTimer = 0;
const observer = new MutationObserver(() => {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = 0;
    observer.disconnect();
    try { refresh(); } catch (error) { console.warn("[VAlex] traduction", error); }
    observer.observe(document.body, observeOptions);
  }, 40);
});
observer.observe(document.body, observeOptions);
