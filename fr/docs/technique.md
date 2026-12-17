# Movies Toolkit · Guide technique

[English](../../docs/technique.md) · Français


[Présentation](../README.md) · [Guide d’utilisation](usage.md)

## Installer et mettre à jour

1. Sauvegarder la base Stash, la configuration et le dossier installé du plugin, fichiers cachés compris. Attendre la fin des tâches.
2. Vérifier la version et le SHA-256 de l’archive avec `index.yml`. Le paquet contient `Movies/Movies.yml`, `Movies/Movies.js`, `Movies/Movies.py`, les guides anglais et français et la licence. Python 3 doit être disponible pour Stash.
3. Placer le dossier Movies sous le répertoire des plugins. Lors d’une mise à jour, remplacer les fichiers distribués dans le dossier existant en conservant ses données. Une seule copie du manifeste doit déclarer l’identifiant `Movies`.
4. Recharger les plugins dans Stash, actualiser le navigateur et ouvrir `/movies?tab=full`. Vérifier la version, le raccourci unique et l’état des sources. Consulte le [guide de migration](installation.md) avant de changer de source.
5. En cas de problème, remettre les fichiers de la version sauvegardée puis recharger les plugins. Le retour à une version antérieure ne défait aucune écriture dans la bibliothèque.

## Composants

| Élément | Responsabilité |
| --- | --- |
| Movies.yml | Déclaration du plugin, paramètres et exécution Python |
| Movies.js | Navigation, rendu, appels GraphQL à Stash, sélection et prévisualisation |
| Movies.py | Recherches externes, traitement des tâches et contrôles avant écriture |
| Movie Splitter | Service facultatif séparé de préparation et de validation des segments |

Le plugin renomme le lien français Groupes en Films (`/groups`), ajoute son propre lien Movies Toolkit dans la barre supérieure et le rétablit quand Stash reconstruit le menu. Les préférences sont locales au navigateur. Les valeurs de `tab` sont `full`, `find`, `folder`, `movies`, `chapters`, `audit`, `history` et `sources`. Le paramètre `g` ouvre un groupe.

La lecture de l’inventaire se fait par pages de 100, l’affichage par pages de 30. Les ajouts d’étiquette sont envoyés par lots de 40 avec relecture. Une interruption peut laisser certains lots appliqués. La sélection et l’annulation du dernier lot sont en mémoire.

### Intégration Movie Splitter

Le pont `mediaRequest` transmet notamment `previewScene` et `commitScene`. L’adaptateur privé se trouve à `<configuration Stash>/mediaindexer/toolkit.py`. Il est lancé avec l’interpréteur Python courant et les options `-I -B`. Le paquet ne contient ni ce service ni ses secrets.

Le processus reçoit du JSON avec l’action, la scène et la requête. Les limites sont de 300 000 octets en entrée, 4 000 000 en sortie et 165 secondes. Si les travaux ne remontent plus, vérifier la présence de l’adaptateur, ses droits et les journaux du service avant de relancer un export.

### Audit et persistance

Les alertes sont recalculées à partir des groupes et scènes. La prévisualisation d’une correction produit un jeton contrôlé à l’application. Après confirmation, les groupes sont relus. Les doublons, conflits et identifications à vérifier alimentent la vue active. Les champs manquants sont filtrés séparément.

La clé locale `movies.audit.identity.<id>` mémorise les éléments ayant justifié une validation, dont le titre, les liens, la date, le studio et les scènes associées. Un changement de ces éléments invalide la décision pour le nouvel état. Effacer les données du site ou changer de navigateur fait perdre cet acquittement local.

Préserver `.audit-repair` pour l’historique des corrections et `results.json` pour les résultats. Le serveur utilise `.movie-write.lock` pour coordonner les écritures. Une restauration de fusion peut attribuer un nouvel identifiant au groupe recréé.

### Confidentialité

Les recherches peuvent transmettre des titres, liens ou empreintes aux fournisseurs configurés. Garder les clés dans les réglages serveur. Les journaux, caches, sauvegardes et données du navigateur peuvent contenir des informations de bibliothèque. Les exclure des commits et des captures partagées.

## Vérifier et construire

Depuis la racine du dépôt, avec Git, Node.js, Python et Playwright pour Python avec Edge installé pour les parcours graphiques, exécuter les commandes suivantes.

```sh
node --check plugins/Movies/Movies.js
node scripts/test_audit.js
node scripts/test_cast.js
python scripts/test_audit.py
python scripts/test_dvd.py
python scripts/test_full.py
python scripts/test_editions.py
python scripts/test_inventory.py
python scripts/test_proof.py
python scripts/test_scene_enrichment.py
python scripts/test_sources.py
python scripts/test_sources_ui.py
python scripts/test_verified_studios.py
python scripts/capture_ui.py
```

Le script de capture rend le vrai JavaScript avec des réponses simulées. Il contrôle les vues, les décisions d’audit et la largeur mobile. Examiner les captures de `docs/images` et `fr/docs/images` avant publication. Ces tests ne déclenchent aucun export réel.

Après commit des sources, lancer `python scripts/build_movies.py dist`. Le script lit les fichiers de **HEAD** et produit une archive et son index dans `dist`. Comparer le SHA-256 de l’archive à celui de l’index avant installation.
