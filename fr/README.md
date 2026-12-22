# Movies Toolkit pour Stash

[English](../README.md) · Français · [Installation](#installation-dans-stash) · [Lecture](#lire-un-film) · [Guide](docs/usage.md) · [Dépannage](#dépannage)

## À traiter dans la 3.0

- **Films complets** lit les vidéos indexées dans Stash par pages de 100, à partir de 70 minutes par défaut. Sélectionne un film et suis le bouton de la fiche. Movie Splitter reste facultatif pour l’inventaire et nécessaire pour découper.
- **Extraits à vérifier** lit les scènes sans groupe et avec un seul fichier, toutes durées confondues. Les liens film, numéros et identifiants de catalogue passent en premier. Active **Inclure casting seul** pour filtrer aussi par interprète, puis compare les empreintes ou indique un titre pour comparer les éditions. Chaque recherche externe est déclenchée séparément. Les résultats ne modifient aucun groupe.
- **Validation rapide** est facultative. J et K changent de fiche, Entrée ouvre l’action principale, Échap quitte le mode. Les confirmations restent obligatoires. **Lots et tâches** donne accès aux opérations avancées.


Regroupe les scènes d’un film et regarde-les dans l’ordre. Depuis Stash, retrouve la bonne édition, compare les jaquettes et corrige les scènes mal classées.

![Ember lit la première scène sur quatre et la met en évidence dans la liste de lecture](docs/images/ember.png)

*La lecture enchaînée nécessite Movies Toolkit 2.2.0 ou une version ultérieure. Vérifie les [notes de version](https://github.com/NewLouwa/stash-movies-toolkit/releases) avant d’installer une archive. [Ember](https://github.com/NewLouwa/StashEmber) ajoute la liste latérale. Movies Toolkit fonctionne aussi avec le lecteur standard de Stash.*

## Découper un film

Dans le groupe, ouvre le découpage du film. Indique le titre, l’année et le studio ou colle l’URL, l’identifiant TPDB ou le slug du film. Compare le score et l’écart de durée avant de choisir l’édition. Un titre identique ne suffit pas à confirmer l’édition.

Quand le catalogue ne fournit aucune scène liée, Movie Splitter recherche les fiches individuelles. Coche uniquement les propositions que tu reconnais. **Vérifier dans le lecteur** ouvre un brouillon. Vérifie les limites avant l’export. Les tags du film et ceux des scènes restent séparés. Ce parcours nécessite le service facultatif Movie Splitter.

## File d’analyse des films complets

Avec l’adaptateur de file Movie Splitter et un lot configuré, clique sur **Analyser la bibliothèque** pour afficher la file. Utilise **Actualiser la file**, **Pause** ou **Démarrer / reprendre**. Actualise la bibliothèque pour ouvrir les nouveaux plans dans **En cours → Reprendre**.

Un seul film est traité à la fois. Les revues existantes sont préservées. La file attend pendant les découpages, les autres tâches Stash et les fortes attentes disque. Les propositions restent à vérifier. Aucun clip ou marqueur n’est créé. Cette intégration nécessite l’interface et l’adaptateur mis à jour. Elle ne figure pas dans le paquet publié 2.2.0.

## Installation dans Stash

Python 3 doit être accessible avec la commande `python` **dans l’environnement qui exécute Stash**. Aucun paquet Python supplémentaire n’est nécessaire. L’inventaire, les chapitres et la lecture des films locaux fonctionnent sans clé de fournisseur.

> **Depuis la 1.x**, sauvegarde d’abord la base, les réglages et le dossier du plugin. Retire `Movies` avant d’installer `MoviesToolkit`. Les deux utilisent la même page. Recrée les réglages et les tâches planifiées. Consulte le [guide de migration et de secours par ZIP](docs/installation.md).

1. Ouvre **Paramètres → Plugins**. Si **Stash-Plugins** manque, ajoute cette source une seule fois avec le dossier local `stash-plugins` et l’adresse suivante.

   ```text
   https://newlouwa.github.io/Stash-Plugins/index.yml
   ```

2. Actualise les sources. Sous **Stash-Plugins**, choisis **Installer** ou **Mettre à jour** pour **Movies Toolkit**.
3. Actualise le navigateur. Ouvre **Movies Toolkit** dans la barre supérieure et vérifie le panneau de démarrage. Choisis **Français** dans l’en-tête. Le navigateur mémorise ce choix.

## Lire un film

1. Ouvre **Films** (`/groups`), choisis un film et vérifie les numéros sur les cartes des scènes.
2. Clique sur **Lire le film**. La lecture commence à la première scène numérotée. Chaque vidéo lance la suivante quand elle se termine.
3. Dans Ember, sélectionne une scène dans la liste ou clique sur **Quitter le film** pour revenir à la lecture habituelle. Sur mobile, la liste se trouve sous la vidéo.

![Fiche du film avec cinq fichiers et le bouton Lire le film au-dessus des scènes](docs/images/group.png)

**Pourquoi cinq fichiers et quatre scènes à lire ?** Ici, le groupe contient quatre scènes numérotées et un original sans numéro. Dès qu’une scène a un numéro positif, la liste ignore les fichiers sans numéro ou numérotés zéro. Sinon, elle inclut tous les fichiers lisibles du groupe. Laisse l’original sans numéro pour éviter de revoir le film en double.

<details>
<summary>Voir le lecteur sur mobile</summary>

<img src="docs/images/mobile.png" width="300" alt="Lecteur mobile Ember avec le numéro de la scène et le bouton Quitter le film sous la vidéo">

</details>

## Organiser sa bibliothèque

### Repérer un film complet

Dans **À traiter**, fixe une durée minimale et clique sur **Analyser la bibliothèque**. Cette étape liste les candidats sans modifier Stash. Un fichier long peut aussi être une scène isolée.

![Trois vidéos fictives dépassent le seuil de 70 minutes](docs/images/inventory.png)

### Identifier une édition

Dans **Identifier**, pars des scènes ou du dossier. Vérifie l’année, le studio, la distribution et l’ordre des scènes avant de confirmer. **Comparer les éditions** permet de choisir les champs à garder, y compris le recto et le verso séparément.

<details>
<summary>Voir une recherche par dossier avec des titres fictifs</summary>

![Recherche par dossier et exemples de titres](docs/images/dossiers.png)

</details>

### Compléter une fiche

Dans **Compléter**, ouvre un film pour voir les informations manquantes. Compare les sources avant de confirmer. Les groupes existants gardent leurs champs déjà renseignés. Tu peux aussi lancer la lecture depuis cette liste.

![Fiches auxquelles il manque la date, la réalisation, le synopsis ou la durée](docs/images/records.png)

### Naviguer dans un fichier unique

Utilise **Chapitres** pour retrouver un passage. Pendant la lecture, appuie sur **C** pour ajouter un chapitre ou sur **Maj+C** pour retirer le chapitre courant. Les chapitres laissent le fichier intact. Pour créer des fichiers vidéo séparés, il faut le service facultatif Movie Splitter et son adaptateur.

![Trois films fictifs avec quatre chapitres chacun](docs/images/chapters-list.png)

### Vérifier les associations

Dans **Audit**, clique sur **Examiner**. Ici, une scène appartient à deux groupes. Vérifie si elle figure dans les deux éditions avant de retirer un lien. **Historique** répertorie les changements enregistrés et les annulations disponibles.

![Audit de deux groupes qui partagent une scène](docs/images/checks.png)

## Dépannage

| Problème | Vérification |
| --- | --- |
| Raccourci absent | Ouvre `/movies?tab=full`, vérifie les réglages du raccourci et recharge les plugins. |
| Bouton de lecture absent | Vérifie la version installée, le groupe et les fichiers locaux. Actualise le navigateur après une mise à jour. |
| Liste latérale absente | Utilise une version compatible d’Ember et lance **Lire le film**. Ouvrir une scène seule ne crée aucune liste. |
| Découpage indisponible | Movie Splitter fonctionne séparément. Vérifie son adaptateur dans le panneau de démarrage. |

**Confidentialité.** Les recherches externes peuvent transmettre des titres et identifiants aux fournisseurs configurés. Consulte les [informations de confidentialité](PRIVACY.md) avant de les activer.

[Guide technique](docs/technique.md) · [Référence du plugin](../plugins/Movies/fr/README.md) · [Versions](https://github.com/NewLouwa/stash-movies-toolkit/releases)

*Les captures de la bibliothèque et du lecteur proviennent de Stash 0.32.1 dans Docker isolé, avec des paysages synthétiques et une version compatible d’Ember. La recherche par dossier utilise des [données fictives hors ligne](../scripts/capture_ui.py).*

## Origine et distribution

Édition indépendante de **Movies Toolkit par allisless0** sous licence MIT.
Dérivée du [projet Stash Plugins](https://gitlab.com/allisless0/stash-plugins/-/tree/603c471dc652bf638d08f50593c55493da80d27e/plugins/Movies)
version 1.11.1. Les auteurs conservent leurs droits. Voir [LICENSE](../LICENSE).
