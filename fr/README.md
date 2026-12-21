# Movies Toolkit pour Stash

[English](../README.md) · Français

Dans la barre de Movies Toolkit, choisis **Français** ou **English**. Le plugin démarre en anglais. Le navigateur mémorise ton choix pour ce site. Cette préférence ne modifie ni les fiches importées ni la langue de Stash.


**Movies Toolkit** aide à retrouver un film à partir de scènes, vérifier un découpage et compléter les fiches existantes. **Films** ouvre la bibliothèque native de Stash (`/groups`).

[Guide d’utilisation](docs/usage.md) · [Installation, architecture et tests](docs/technique.md)

## Installation dans Stash

**Depuis la 1.x** sauvegarde la base, la configuration et le dossier du plugin. Retire l’ancienne version `Movies` avant d’installer `MoviesToolkit`. Les deux utilisent la page `/movies`. Reconfigure les réglages et les tâches. [Migration](docs/installation.md) · [Confidentialité](PRIVACY.md)

1. Dans **Paramètres → Plugins**, ouvre les sources. Si **Stash-Plugins** est déjà présente, passe à l’étape 2. Sinon, ajoute-la une seule fois avec le dossier local `stash-plugins` et cette adresse.

   ```text
   https://newlouwa.github.io/Stash-Plugins/index.yml
   ```

2. Actualise les sources. Dans **Stash-Plugins**, installe **Movies Toolkit** ou choisis **Mettre à jour** pour une installation existante sur cette source.
3. Actualise le navigateur, ouvre **Movies Toolkit** et vérifie la version dans les réglages. Recharge les plugins si le raccourci manque.

Tu utilises une autre source ou une version modifiée ? [Consulte le guide de migration et le secours ZIP](docs/installation.md) avant de changer de source.

**Prérequis** — Stash avec Python 3 disponible sous le nom `python` dans son environnement. Le plugin utilise la bibliothèque standard de Python. L’inventaire, les chapitres et les étiquettes fonctionnent sans clé API. Movie Splitter est un service facultatif séparé. Ses commandes apparaissent lorsque l’adaptateur répond.


## Du fichier au film classé

Ouvre **Movies Toolkit → À traiter** et lance l’analyse. Retrouve les travaux commencés dans **En cours** et les exports classés dans **Terminés**.

![Suivi des films par état et actions disponibles](docs/images/films.png)

### Identifier par dossier

Recherche un dossier par son chemin et contrôle l’édition proposée avant de l’associer aux scènes.

![Recherche dans les dossiers fictifs](docs/images/dossiers.png)

### Compléter les fiches

Repère les fiches sans lien ou sans jaquette et consulte les détails avant de les modifier.

![Fiches à compléter](docs/images/completer.png)

### Comprendre une alerte

L’audit sépare les problèmes d’identification des champs manquants. Une fiche corrigée peut encore avoir besoin d’un verso.

![Audit des groupes et motifs de vérification](docs/images/audit.png)

Ces captures utilisent uniquement des données fictives créées par [le script de démonstration](../scripts/capture_ui.py).

## Origine et distribution

Édition indépendante de **Movies Toolkit par allisless0** sous licence MIT.
Dérivée du [projet Stash Plugins](https://gitlab.com/allisless0/stash-plugins/-/tree/603c471dc652bf638d08f50593c55493da80d27e/plugins/Movies)
version 1.11.1. Les auteurs conservent leurs droits. Voir [LICENSE](../LICENSE).

[Guide du plugin](../plugins/Movies/fr/README.md)
