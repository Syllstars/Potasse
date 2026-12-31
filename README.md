# Potasse

Application Windows qui transforme des cours en fiches de révision, sans rien envoyer en ligne.

Elle lit les PDF, les diaporamas PowerPoint, les documents Word et LibreOffice, les textes et les images (y compris les pages scannées), et en tire :

- un résumé, les points à retenir, les définitions et une synthèse du cours ;
- des cartes mentales en fleur, avec sur chaque idée le nombre de tes bonnes réponses, et des cartes mémoire ;
- une révision du jour : dix questions mélangées, d'abord celles qui ont été ratées ;
- des quiz, des vrai ou faux, des phrases où trouver l'erreur et des exercices créés à la demande et gardés pour être refaits : tu écris ta réponse, l'application la corrige et montre où sont les erreurs ; après chaque réponse, juste ou fausse, le passage du cours s'affiche dessous ;
- une version pour l'iPhone, qui marche sans connexion, et un PDF à imprimer ;
- des examens blancs notés sur 20, sur un cours ou sur tout un dossier, avec la possibilité d'importer des annales comme modèle ;
- un bilan des réponses, et de nouveaux exercices sur les points faibles ;
- des réponses à tes questions sur le cours, avec les passages d'où elles viennent (sur le PC).

Une série de jours et un anneau par dossier montrent l'avancement : vert pour ce qui est acquis, orange pour ce qui est à revoir, rouge pour ce qui est raté. Un entraînement interrompu reprend à la même question.

Les documents se rangent dans des dossiers de travail. Dans un dossier : lire chaque document, s'entraîner ou s'évaluer sur l'ensemble. On peut aussi s'entraîner sur un seul document.

## Installer

1. [Télécharge Potasse](https://github.com/Syllstars/Potasse/releases/latest/download/Potasse-Installation.exe) (200 Mo). Pas besoin de compte GitHub. Si Edge dit que le fichier « n'est pas couramment téléchargé », clique sur les trois points à côté du fichier, puis « Conserver ».
2. Ouvre `Potasse-Installation.exe`. Windows affiche « Windows a protégé votre ordinateur », car l'application n'est pas signée : clique sur « Informations complémentaires », puis « Exécuter quand même ».
3. Au premier démarrage, clique sur « Télécharger l'IA » (2,7 Go, une seule fois). Ensuite, l'application marche sans Internet.
4. Clique sur « Ajouter un document », choisis un cours et le dossier où le ranger. Compte plusieurs dizaines de minutes par document sur un petit PC : laisse-le allumé et branché. Tu peux lire et t'entraîner dès que la première partie est prête.

Il faut Windows 10 ou 11 en 64 bits, 8 Go de mémoire et 4 Go libres sur le disque.

## Réviser sur l'iPhone

Une seule fois : ouvre [cette page](https://syllstars.github.io/Potasse/) dans Safari, touche Partager, puis « Sur l'écran d'accueil ». Elle ne contient aucun cours.

Pour chaque cours, avec l'iPhone sur le même Wi-Fi que le PC :

1. Sur le PC, clique sur « Envoyer vers l'iPhone » et scanne le QR code avec l'appareil photo. Coche d'autres dossiers, ou « Tous les dossiers », pour tout envoyer avec le même code.
2. Touche « Copier le cours », ouvre Potasse depuis son icône, puis « Ajouter un cours » et « Coller le cours ».
3. Après les révisions, « Mon bilan » montre tes résultats sur l'iPhone. Pour les envoyer au PC, touche « Copier pour le PC », scanne de nouveau le QR code et colle le bilan sur la page. Sur le PC, « Exercices » corrige les réponses écrites et « Mon bilan » crée un examen sur les points faibles.

Les cours et les réponses passent directement entre le PC et l'iPhone. Ils ne vont jamais sur Internet.

### Le téléphone charge sans fin après le QR code

- Au bout de 20 secondes, Potasse propose le bouton « Autoriser le téléphone » : il ouvre le pare-feu de Windows à Potasse, seulement pour les appareils de ton réseau.
- Si le lien s'ouvre dans Chrome, essaie-le dans Safari, ou autorise Chrome : Réglages de l'iPhone, « Confidentialité et sécurité », « Réseau local ».
- Un antivirus comme Avast a son propre pare-feu : Potasse le détecte et affiche quoi y changer.
- Sans Wi-Fi commun, ou s'il reste bloqué, clique sur « Passer par la caméra » : l'iPhone filme une suite de codes sur l'écran du PC (« Ajouter un cours », « Filmer l'écran du PC »). Pour le bilan, c'est la caméra du PC qui filme l'iPhone. Rien ne passe par un réseau.
- Le PC et l'iPhone doivent être sur le même Wi-Fi, sans VPN, et la fenêtre du QR code doit rester ouverte.

## Rappels

- **Sur l'iPhone**, « Rappels », en bas de l'accueil, ajoute un rappel de révision au calendrier : il sonne même si Potasse est fermé. Pour l'arrêter, supprime « Réviser avec Potasse » dans l'application Calendrier, avec les événements suivants.
- À l'ouverture, Potasse signale un entraînement jamais fait depuis 3 jours, et un téléphone qui n'a rien reçu depuis 7 jours.
- Chaque message se coupe dans « Réglages » sur le PC, et dans « Rappels » sur l'iPhone.

## Classeurs, couleur et Anki

- **Classeurs** : « + Nouveau classeur » regroupe des dossiers par thème. Le crayon à côté de son nom change le nom ou les dossiers. L'iPhone reçoit ce rangement avec les cours.
- **Couleur** : jaune, bleu, vert, rose ou violet, dans « Réglages » sur le PC et en bas de l'accueil sur l'iPhone.
- **Anki** (facultatif, coupé au départ) : « Connecter Anki » dans « Réglages » ajoute « Envoyer vers Anki » sur chaque dossier et chaque cours. Renvoyer un cours met les cartes à jour sans doublon, et garde la progression dans Anki. Potasse ne met rien en ligne ; la synchronisation d'Anki, elle, passe par Internet si tu l'as activée.

## Changer de PC ou d'IA

Dans « Réglages », en bas à gauche :

- **Sauvegarder** met tous les cours, quiz et résultats dans un fichier. Copie-le sur une clé USB, installe Potasse sur le nouveau PC, puis choisis « Reprendre une sauvegarde ». Ce qui est déjà sur le nouveau PC n'est pas modifié.
- **Sauvegarde automatique** : une copie par jour d'utilisation, dans le dossier `Potasse` de l'utilisateur, ou sur une clé USB si tu la choisis. Seules les trois dernières sont gardées. « Reprendre une sauvegarde » les ouvre aussi.
- **Taille du texte** : normale, grande ou très grande. Sur l'iPhone, elle se règle en bas de l'accueil.
- **L'IA** : un modèle plus puissant peut être téléchargé si le PC a 16 Go de mémoire. On peut aussi ajouter un autre modèle au format .gguf. Potasse l'essaie d'abord et garde l'ancien s'il ne marche pas. Sur un PC avec une carte graphique d'au moins 6 Go, l'IA tourne dessus, et les réglages indiquent le modèle conseillé : jusqu'au modèle Expert (17 Go à télécharger) avec une carte de 20 Go.

## Mettre à jour

Le numéro de version est affiché en bas à gauche sur le PC, et en bas de l'accueil sur l'iPhone. S'il y a plus récent, un bouton « Mettre à jour » apparaît, puis disparaît une fois à jour. Les cours et les réponses sont gardés. Le bouton du PC trouve seulement les versions publiées sur la page Releases, pas les brouillons.

## À savoir

- L'IA travaille sur le processeur du PC : compte plusieurs minutes par partie de cours (environ trois pages). Les cours sont préparés l'un après l'autre, avec l'heure de fin prévue pour chacun ; « Préparer en premier » fait passer un cours avant les autres. Tu peux fermer l'application : elle reprend au prochain démarrage. « Tout créer », sur un dossier ou un document, prépare d'un coup un entraînement de chaque type, en indiquant la durée. « Tout mettre en pause », à gauche, arrête d'un coup la lecture des documents et les créations, et « Tout reprendre » les relance au même point.
- Une IA peut se tromper. L'application retire les chiffres et les dates qui ne sont pas dans le cours, puis l'IA répond elle-même à chaque question de quiz et à chaque vrai ou faux : si elle ne trouve pas la réponse prévue, la question est écartée. Il peut donc y avoir un peu moins de questions que prévu, et une création dure environ une fois et demie plus longtemps.
- S'il reste une question fausse, clique sur « Signaler une erreur » sous la question, sur le PC ou sur l'iPhone : elle ne revient plus et ne compte plus dans le bilan.
- La correction est faite pour les questions de cours. Ne t'y fie pas pour les calculs : l'IA est trop petite pour les vérifier.
- L'écriture manuscrite n'est pas reconnue.
- Les fiches sont enregistrées dans `%APPDATA%\Potasse`. Installer une nouvelle version les garde, avec l'IA déjà téléchargée. L'application s'appelait Exopont jusqu'à la version 0.1.0 : ses cours sont repris au premier démarrage.

## Développer

```
npm install
npm start
npm test
npm run dist   # fabrique l'installateur, sous Windows
```

L'IA utilisée est [Qwen 3.5 4B](https://hub.docker.com/r/ai/qwen3.5) (licence Apache 2.0).
