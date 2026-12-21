# Installation et migration

[English](../../docs/installation.md) · [Installation depuis le catalogue](../README.md#installation-dans-stash) · [Guide](usage.md)

## Premier lancement

Choisis un dossier de source distinct comme `stash-plugins`. Stash lit le catalogue et vérifie le ZIP. La cible de test est le conteneur officiel Stash v0.32.1. Exécute `python --version` dans l’environnement de Stash. Aucune bibliothèque Python supplémentaire n’est requise. Recharge les plugins puis actualise le navigateur.

Le premier écran indique les versions du moteur et de Python, ainsi que les sources configurées. Il ne teste pas les clés auprès des services distants. Clique sur **Compris** pour le fermer. Les **Réglages** permettent de le retrouver. La langue et la fermeture sont mémorisées par navigateur.

## Installation existante

- Termine les tâches du plugin et sauvegarde la base, la configuration et tout le dossier Movies, fichiers cachés inclus. Garde cette sauvegarde hors du répertoire des plugins.
- Version 1.x, y compris 1.24.0 → 2.0.0 : note les réglages et tâches planifiées. Désinstalle l’ancien plugin `Movies`, puis installe `MoviesToolkit` et reconfigure-le. Le changement d’identifiant empêche la mise à jour directe. Les caches et historiques ne sont pas transférés. Pour les prochaines versions 2.x, utilise la mise à jour de la même source.
- Si tu changes d’édition, note la source et les réglages, puis déplace l’ancien dossier hors des plugins avant d’activer cette édition. Conserve un seul manifeste Movies actif. Archive l’historique séparément et évite de mélanger les caches ou journaux de versions incompatibles.
- Recharge les plugins, actualise la page et vérifie le raccourci, la version et le nombre de films. Prévisualise une fiche connue avant une opération en lot. Pour revenir en arrière, arrête les tâches, restaure le plugin et les réglages précédents, puis recharge. Cela n’annule pas les modifications de la bibliothèque.

## Sources et confidentialité

| Fonction | Configuration |
|---|---|
| Inventaire, étiquettes, chapitres et audit local | Aucun compte externe |
| Recherche par titre | Adult DVD Marketplace intégré, sous réserve de disponibilité |
| Films et scènes | ThePornDB dans Stash-box ou clé dans les réglages du plugin |
| Empreintes | Identifiants StashDB ou ThePornDB dans Stash-box |
| Adult Empire, IAFD, data18 et Adult Film Database | Scraper de groupes correspondant et dépendances |
| Découpage et export | Service Movie Splitter séparé installé par l’administrateur |

Les recherches transmettent des titres ou liens aux fournisseurs. L’ouverture d’une proposition probable basée sur une scène peut envoyer les empreintes des fichiers aux sources configurées. Les images externes peuvent déclencher des requêtes. Vérifie chaque édition avant validation.

## Dépannage

**Raccourci absent** — Actualise le navigateur, ouvre `/movies?tab=full` et vérifie le placement du raccourci et l’activation du plugin.

**Serveur indisponible** — Vérifie les journaux Stash, l’exécutable Python et les droits du dossier. Recharge les plugins après modification.

**Découpage absent** — L’inventaire reste disponible. Si le service est installé, vérifie le chemin et les droits dans le [guide technique](technique.md).

**Sources absentes** — Vérifie les paramètres des scrapers et de Stash-box. Ne joins jamais de clé, de capture personnelle ou d’export réel à un rapport de problème.

## Secours ZIP et changement de source

Avant de changer de source, arrête les tâches du plugin et sauvegarde la configuration, les réglages et le dossier complet, fichiers cachés inclus. Une mise à jour remplace le code local. Garde une seule copie active de `MoviesToolkit`. Si le plugin vient d’une autre source, déplace l’ancien dossier hors de l’arborescence des plugins avant de réinstaller depuis Stash-Plugins. Vérifie les réglages et les tâches après migration.

Si le catalogue est indisponible, récupère le ZIP de la version voulue depuis [les versions publiées](https://github.com/NewLouwa/stash-movies-toolkit/releases). Compare son SHA-256 à celui de la même version dans le catalogue. Extrais le dossier `MoviesToolkit` dans le dossier des plugins. Vérifie le chemin `MoviesToolkit/MoviesToolkit.yml`, recharge les plugins puis actualise le navigateur. Les installations manuelles demandent des mises à jour manuelles.

## Découpage facultatif

Movie Splitter reste séparé. Pour une installation existante, garde le service et ses données en dehors du plugin. Vérifie que le processus Stash peut exécuter `<config Stash>/mediaindexer/toolkit.py`, lire les vidéos et appeler FFmpeg et FFprobe. Configure un dossier de sortie distinct et vérifie le lecteur avant tout export. Le ZIP ne fournit pas ce service ni ses identifiants.

## Docker

Depuis la racine du dépôt avec Docker, lance `python scripts/smoke_local_docker.py DOSSIER_CATALOGUE_2_0`. Place l’index et le ZIP 2.0.0 dans le dossier indiqué. Le conteneur temporaire sans réseau externe ni montage hôte vérifie la mise à jour, les réglages, le fichier Fait, la désinstallation et la réinstallation sur un catalogue local.
