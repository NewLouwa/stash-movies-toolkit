# Movies Toolkit

**Lire un film** — Ouvre un film ou la liste **Compléter**, puis clique sur **Lire le film**. Numérote les scènes dans le groupe et laisse l’original sans numéro. Avec Ember, sélectionne une scène dans la liste ou clique sur **Quitter le film**.

[English](../README.md) · Français

## À traiter dans la 3.0

- **Films complets** lit les vidéos indexées dans Stash par pages de 100, à partir de 70 minutes par défaut. Sélectionne un film et suis le bouton de la fiche. Movie Splitter reste facultatif pour l’inventaire et nécessaire pour découper.
- **Extraits à vérifier** lit les scènes sans groupe et avec un seul fichier, toutes durées confondues. Les liens film, numéros et identifiants de catalogue passent en premier. Active **Inclure casting seul** pour filtrer aussi par interprète, puis compare les empreintes ou indique un titre pour comparer les éditions. Chaque recherche externe est déclenchée séparément. Les résultats ne modifient aucun groupe.
- **Validation rapide** est facultative. J et K changent de fiche, Entrée ouvre l’action principale, Échap quitte le mode. Les confirmations restent obligatoires. **Lots et tâches** donne accès aux opérations avancées.


Dans la barre de Movies Toolkit, choisis **Français** ou **English**. Le plugin démarre en anglais. Le navigateur mémorise ton choix pour ce site. Cette préférence ne modifie ni les fiches importées ni la langue de Stash.

## Découper un film

Dans le groupe, ouvre le découpage du film. Indique le titre, l’année et le studio ou colle l’URL, l’identifiant TPDB ou le slug du film. Compare le score et l’écart de durée avant de choisir l’édition. Un titre identique ne suffit pas à confirmer l’édition.

Quand le catalogue ne fournit aucune scène liée, Movie Splitter recherche les fiches individuelles. Coche uniquement les propositions que tu reconnais. **Vérifier dans le lecteur** ouvre un brouillon. Vérifie les limites avant l’export. Les tags du film et ceux des scènes restent séparés. Ce parcours nécessite le service facultatif Movie Splitter.

## Installation et mise à jour

1. Dans **Paramètres → Plugins**, ouvre les sources. Si **Stash-Plugins** est déjà présente, passe à l’étape 2. Sinon, ajoute-la une seule fois avec le dossier local `stash-plugins` et cette adresse.

   ```text
   https://newlouwa.github.io/Stash-Plugins/index.yml
   ```

2. Actualise les sources. Dans **Stash-Plugins**, installe **Movies Toolkit** ou choisis **Mettre à jour** pour une installation existante sur cette source.
3. Actualise le navigateur, ouvre **Movies Toolkit** et vérifie la version dans les réglages. Recharge les plugins si le raccourci manque.

Tu utilises une autre source ou une version modifiée ? [Consulte le guide de migration et le secours ZIP](https://github.com/NewLouwa/stash-movies-toolkit/blob/main/fr/docs/installation.md) avant de changer de source.

## Studios vérifiés

Le plugin recherche les noms, alias, variantes de domaine et identifiants distants avant de créer un studio. Avec **Ajouter uniquement les studios vérifiés**, une création exige une fiche unique portant un identifiant distant. Les domaines inconnus, conflits et recherches indisponibles restent à vérifier. Les logos sont repris lorsqu’une source de confiance en propose un.

## Vérifier et enrichir les scènes

Ouvre une proposition probable de TPDB Scènes avec 2 à 12 fichiers pour lancer le contrôle automatique. Seuls les scores inférieurs à 40 % sont rangés dans **Correspondances faibles**. Vérifie les écarts de titre et de studio avant de choisir une édition.

Le contrôle compare les empreintes exactes OSHASH et PHASH, avec une tolérance de deux secondes par empreinte. Une double correspondance permet de chercher une édition complémentaire sur TPDB. Le titre, le studio et la distribution doivent concorder, ainsi que les dates lorsqu’elles sont présentes des deux côtés. Les résultats ambigus sont écartés. La durée d’une autre édition reste indicative. Si toutes les scènes sont confirmées et leur distribution cumulée correspond exactement au film, le score affiché reçoit les 10 points de distribution, sans les compter deux fois.

**Enrichir cette scène** propose les champs vides, les liens et les identifiants confirmés par double empreinte. Les cases sont décochées au départ. Le remplacement de la vignette demande une sélection explicite. Un studio absent reste une suggestion. **Valider les actrices** conserve son propre contrôle et sa propre annulation. L’annulation des associations ne restaure ni les métadonnées ni la vignette. Ces opérations ne changent jamais l’ordre des scènes.

## Identifier un film à partir de plusieurs fichiers

La recherche par titre interroge aussi TPDB Scènes si une clé est configurée. Sur une fiche déjà liée, utilise **Rechercher d’autres éditions**. **Comparer les métadonnées** affiche les champs disponibles. **Créer le film…** ouvre la confirmation. Une fiche de scène ne suffit jamais à elle seule pour créer un film à partir d’un fichier isolé. **Ignorer** masque la suggestion dans la vue en cours.

Le score additionne le titre (35), le studio (25), la durée (20), les interprètes (10), l’année (5) et le nombre de scènes (5). Les critères absents valent zéro. Un titre peu concordant avec un studio contradictoire divise le score par quatre. Dès 75 points, un titre très proche sans contradiction de studio peut apparaître comme probable. Le score indique la concordance des informations disponibles.

Le dossier commun peut contenir le nom du studio seul ou devant le titre. Les variantes normalisées sont rapprochées du catalogue de Stash si le résultat est unique. Pour une seule vidéo par scène, le total est comparé à la durée principale et aux variantes des empreintes PHASH et OSHASH. Un écart maximal de 1 % (minimum 4 secondes) rapporte 20 points, jusqu’à 3 % il rapporte 10 points. Une durée compatible ne prouve ni l’ordre ni l’identité des fichiers. Les identifiants et interprètes de la fiche de scène ne sont jamais recopiés sur chaque partie.


Ouvre **Movies Toolkit** dans la barre supérieure ou `/movies?tab=full`. Le raccourci se configure dans **Réglages**. **Films** ouvre la bibliothèque native (`/groups`).

**À traiter** réunit les fichiers longs et le suivi de Movie Splitter, qui nécessite un service séparé. **Identifier** regroupe Find et By folder. **Compléter** reprend Your movies. Dans **Audit**, confirme la correction puis vérifie les alertes restantes. La validation manuelle d'une édition reste locale au navigateur.

Vérifie chaque lot avant de confirmer. Seul le dernier ajout d'étiquette vérifié est annulable dans la session. Sauvegarde Stash avant les fusions.

Fork MIT de Movies Toolkit par allisless0. Voir LICENSE.



[Référence historique en anglais](../README.md#setup)

## Fichiers longs et jaquettes absentes

Utilisez **Relancer la recherche** pour actualiser une ancienne fiche. La durée seule ne suffit pas à reconnaître un film complet. Vérifiez la durée publiée, les interprètes et l’édition avant de classer un extrait probable. Une durée d’empreinte concordante ne suffit pas. La recherche essaie aussi les variantes orthographiques et, si possible, l’année de sortie sur IAFD. Confirmez les résultats trouvés après retrait du nom d’un interprète. Si Stash refuse le format d’une jaquette, seul le côté concerné est ignoré.
