# Exopont

Application Windows qui transforme des cours en fiches de révision, sans rien envoyer en ligne.

Elle lit les PDF, les diaporamas PowerPoint, les documents Word et LibreOffice, les textes et les images (y compris les pages scannées), et en tire :

- un résumé, les points à retenir, les définitions et une synthèse du cours ;
- des cartes mentales, des cartes mémoire et des quiz ;
- des exercices : tu écris ta réponse, l'application la corrige et montre où sont les erreurs ;
- une version pour l'iPhone, qui marche sans connexion, et un PDF à imprimer ;
- un bilan des réponses, et de nouveaux exercices sur les points faibles.

## Installer

1. Ouvre la page [Releases](../../releases/latest) et télécharge `Exopont-Installation.exe`.
2. Lance-le. Windows affiche « Windows a protégé votre ordinateur », car l'application n'est pas signée : clique sur « Informations complémentaires », puis « Exécuter quand même ».
3. Au premier démarrage, clique sur « Télécharger l'IA » (2,7 Go, une seule fois). Ensuite, l'application marche sans Internet.

Il faut Windows 10 ou 11 en 64 bits, 8 Go de mémoire et 4 Go libres sur le disque.

## Réviser sur l'iPhone

Une seule fois : ouvre [cette page](https://syllstars.github.io/exopont/) dans Safari, touche Partager, puis « Sur l'écran d'accueil ». Elle ne contient aucun cours.

Pour chaque cours, avec l'iPhone sur le même Wi-Fi que le PC :

1. Sur le PC, clique sur « Envoyer vers l'iPhone » et scanne le QR code avec l'appareil photo.
2. Touche « Copier le cours », ouvre Exopont depuis son icône, puis « Ajouter un cours » et « Coller le cours ».
3. Après les révisions, touche « Copier mon bilan » dans Exopont, scanne de nouveau le QR code et colle le bilan sur la page. Le PC corrige les exercices écrits et propose de nouvelles questions sur les points faibles.

Les cours et les réponses passent directement entre le PC et l'iPhone. Ils ne vont jamais sur Internet.

## À savoir

- L'IA travaille sur le processeur du PC : compte plusieurs minutes par partie de cours (environ deux pages). Tu peux mettre en pause, fermer l'application et reprendre plus tard.
- Une IA peut se tromper. L'application retire les chiffres et les dates qui ne sont pas dans le cours, mais vérifie toujours dans le document en cas de doute.
- La correction est faite pour les questions de cours. Ne t'y fie pas pour les calculs : l'IA est trop petite pour les vérifier.
- L'écriture manuscrite n'est pas reconnue.
- Les fiches sont enregistrées dans `%APPDATA%\exopont`.

## Développer

```
npm install
npm start
npm test
npm run dist   # fabrique l'installateur, sous Windows
```

L'IA utilisée est [Qwen 3.5 4B](https://hub.docker.com/r/ai/qwen3.5) (licence Apache 2.0).
