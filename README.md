# Duathlon Coach : installation en 6 étapes
1. Décompressez le zip, puis affichez les fichiers cachés (Mac : Cmd+Maj+point) pour voir le dossier `.github`.
2. Sur github.com, cliquez sur « New repository », nommez-le `duathlon-coach`, choisissez « Public », cochez « Add a README », validez.
3. Dans le dépôt : Settings > Pages > Source, choisissez « GitHub Actions » (à faire avant le dépôt des fichiers).
4. Onglet Code > Add file > Upload files : glissez tout le CONTENU du dossier (y compris `.github`), puis « Commit changes ».
5. Onglet Actions : attendez la coche verte (environ 2 minutes) ; l'adresse du site s'affiche dans Settings > Pages.
6. Ouvrez l'adresse sur le téléphone, puis « Ajouter à l'écran d'accueil » ; l'application fonctionne ensuite hors ligne.
Sans GitHub Actions : le dossier `dist` est déjà compilé, son contenu peut être déposé tel quel chez un hébergeur statique.
Vos données restent dans le navigateur de l'appareil : exportez régulièrement un fichier JSON depuis Profil > Données.
Développement : `npm install`, `npm run dev`, `npm test`, `npm run build`.
