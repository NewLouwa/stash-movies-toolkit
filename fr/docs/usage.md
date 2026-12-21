# Utiliser Movies Toolkit dans Stash

[English](../../docs/usage.md) · Français

Dans la barre de Movies Toolkit, choisis **Français** ou **English**. Le plugin démarre en anglais. Le navigateur mémorise ton choix pour ce site. Cette préférence ne modifie ni les fiches importées ni la langue de Stash.


[Présentation](../README.md) · [Installation et dépannage](technique.md)

## Où commencer ?

Ouvre **Movies Toolkit** dans la barre supérieure de Stash. Si le raccourci est masqué, ouvre `/movies?tab=full`. Dans **Réglages**, choisis le menu principal, la barre supérieure ou le mode masqué. Chaque navigateur garde son propre choix. **Films** ouvre la bibliothèque native (`/groups`).

| Objectif | Écran |
| --- | --- |
| Trouver les fichiers longs ou reprendre un découpage | À traiter |
| Retrouver le film auquel appartiennent des scènes | Identifier |
| Ajouter une jaquette, un lien ou un synopsis | Compléter |
| Repérer des passages dans un fichier | Chapitres |
| Examiner une anomalie ou un doublon | Audit |
| Retrouver une opération | Historique ou historique des corrections dans Audit |

## Comparer les éditions et choisir les champs

1. Dans **Identifier**, ouvre une proposition et choisis l’édition de référence. Dans **Compléter**, ouvre un groupe puis **Rechercher les métadonnées**.
2. Ouvre **Comparer les éditions** ou **Rechercher d’autres éditions**. Cette dernière recherche envoie le titre aux sources configurées. Le pourcentage vient du moteur de recherche. Les indices visibles comparent les données locales disponibles et ne prouvent pas à eux seuls une correspondance.
3. Clique sur **Comparer** pour charger une fiche supplémentaire. Un lien déjà associé reste en place. Choisis chaque valeur à conserver, y compris le recto et le verso. Une coche indique la sélection. **Afficher les jaquettes** recharge les aperçus absents du cache.
4. Vérifie l’aperçu puis confirme la création ou le complément du groupe. Seuls les champs vides d’un groupe existant sont proposés. Les tags et les liens proviennent de la fiche principale. **Réinitialiser** rétablit les priorités automatiques.

Les choix sont temporaires jusqu’à la confirmation. Changer de fiche supplémentaire retire les choix issus de cette fiche. Changer de référence ou relancer la recherche principale réinitialise la sélection. Le lecteur et le découpage restent accessibles dans **À traiter**.

## Traiter un film complet

1. Dans **À traiter**, ajuste la durée minimale (70 minutes par défaut) et clique sur **Analyser la bibliothèque**. La durée donne des candidats. L’analyse ne change aucune fiche.
2. Dans **À identifier**, vérifie le titre, le volume et l’année. Pour une édition ambiguë, compare la liste des scènes et le studio avant de confirmer.
3. Dans **En cours**, utilise **Reprendre** ou **Compléter le découpage**. **Métadonnées** permet de relancer la recherche. Vérifie que les résultats correspondent bien aux segments enregistrés.
4. Vérifie les limites et la fiche de chaque scène avant de valider. **Suivre** affiche l’avancement. Après classement des fichiers, retrouve le résultat sous **Terminés**. Utilise **Tous** pour chercher dans les trois états.

![Films de démonstration](images/films.png)

Le découpage nécessite Movie Splitter. Pour naviguer dans le fichier avec des repères temporels, utilise **Chapitres**.

### Ajouter une étiquette

Coche les lignes ou sélectionne les résultats filtrés sur toutes les pages. Changer de vue vide la sélection. Le filtre par titre peut masquer des lignes cochées. Vérifie le total et la liste dans **Prévisualiser le lot** avant de confirmer.

Saisis le nom ou un alias unique d’une étiquette existante. Les fiches multifichiers sont exclues. Les autres étiquettes et le statut Organisé sont conservés. Seul le dernier lot vérifié est annulable dans la session, si les données restent inchangées. En cas d’interruption, actualise la liste avant de recommencer.

## Identifier et compléter

Dans **Identifier**, choisis une recherche par scène ou par dossier. Ouvre le détail des sources si un service manque. Recherche un fragment du chemin pour cibler un dossier. Plusieurs fichiers numérotés peuvent relever du même film. Vérifie l’ordre, les personnes proposées pour chaque scène et l’édition, même si la jaquette semble correcte.

![Recherche par dossier](images/dossiers.png)

Dans **Compléter**, ouvre une fiche incomplète. Vérifie les liens, le recto et le verso disponibles avant de confirmer les ajouts. Si la source fournit seulement le recto, le verso reste signalé.

![Données manquantes](images/completer.png)

## Pourquoi une fiche corrigée reste-t-elle dans l’audit ?

**Corriger la fiche** ouvre l’éditeur. Modifie les champs pertinents, consulte les changements et confirme. L’audit relit le groupe. La fiche quitte **À traiter** quand la dernière alerte active est résolue. Elle reste accessible dans **Tous**.

![Motifs de contrôle](images/audit.png)

Par exemple, un film réédité en 2024 peut contenir des fichiers datés de 2020. L’écart atteint le seuil de trois ans. Corriger le studio peut laisser cet écart actif.

- Si l’édition est correcte, utilise **Valider cette identification**. Cette décision reste dans le navigateur. Elle n’écrit rien dans Stash. Une modification des éléments contrôlés peut réactiver l’alerte.
- Pour revenir sur ta décision, ouvre **Validées** puis **Réouvrir l’identification**.
- Les doublons et conflits restent à examiner séparément. Un verso manquant reste dans **Données manquantes**.
- Pour une fusion, vérifie le groupe conservé et les scènes avant de confirmer. L’annulation peut recréer le groupe source avec un nouvel identifiant. Conserve une sauvegarde avant toute série de fusions.

## Scène web isolée

Dans **Audit**, une alerte signale les groupes d’une seule vidéo ayant un lien scène TPDB ou Data18 sans lien film distinct reconnu. IAFD peut aussi référencer une publication web. Le serveur ignore ces créations dans les travaux classiques, même si le fichier est long. Il ne supprime aucun groupe existant. Une fiche film TPDB ou Data18, ou une référence ADM, AFDB ou Adult Empire permet de réexaminer la proposition. Les groupes de plusieurs scènes ne sont pas concernés par cette règle.
Dans les détails d’un groupe à une scène, **Vérifier les films associés sur TPDB** interroge la fiche scène et jusqu’à cinq films associés. Une seule scène locale peut appartenir à un DVD de plusieurs scènes. Une liste vide chez TPDB est distincte d’une réponse incomplète ou indisponible. Ce contrôle en lecture seule ne modifie pas les groupes.

## Retrouver les scènes d’un film

Dans **Compléter** ou **Audit**, ouvre un groupe puis **Scènes du film → Rechercher dans Stash**. Le plugin lit le catalogue du film TPDB et compare ses identifiants aux liens et identifiants locaux. Pour une scène unique sans lien film, il peut afficher le seul film parent connu en lecture seule. La bibliothèque reste sur le serveur.

- Le compteur mesure les correspondances établies, avec un décompte séparé des bonus probables. Un fichier long reste à part. Une liste vide chez TPDB ne prouve aucune absence locale.
- Un titre identique après normalisation et une durée à trois secondes près donnent une piste. Une durée seule peut signaler une scène mal classée dans le groupe. Aucune de ces pistes ne suffit pour associer un fichier.
- **Associer…** exige un lien film, une position libre et une correspondance unique par identifiant. Un bonus probable ou des identifiants contradictoires bloquent les associations du film. Le serveur compare une nouvelle lecture à l’aperçu avant écriture.
- Confirme la position proposée. Seule la liste des groupes de la scène change. Les autres associations sont conservées. Pour revenir en arrière, utilise **Historique**.

## Corriger une association TPDB

Ouvre **Movies Toolkit → Compléter → Toutes**, puis un groupe lié à un seul film TPDB. Dans **Scènes du film**, clique sur **Vérifier les empreintes**. Le même contrôle est disponible dans les détails de l’audit. Les aperçus distants peuvent charger une image depuis le site source.

Chaque ligne rapproche un fichier Stash de sa fiche TPDB. Compare les deux durées, les miniatures et les interprètes. Un bonus peut décaler la numérotation du catalogue. Le numéro local du fichier reste inchangé.

Le bouton **Corriger les liens TPDB** vise les lignes marquées **À corriger**. Il exige un fichier unique, une seule fiche concordante, les deux empreintes pHash et OSHash identiques aux valeurs publiées pour cette fiche et un écart maximal de deux secondes avec chaque durée publiée pour les empreintes. Les empreintes locales restent sur le serveur. Une correspondance ambiguë reste à vérifier.

La confirmation remplace uniquement les URL de scènes TPDB et les identifiants TPDB concernés. Les autres liens, la distribution, les titres, les illustrations, les groupes et les fichiers restent en place. La fiche du film est relue avant l’écriture et une modification de la sélection invalide la confirmation. Les mises à jour sont individuelles. En cas d’interruption, vérifie **Historique** pour annuler le lot ou relance le contrôle pour afficher les écarts restants.

## Lire le film

Ouvre un groupe ou la liste Compléter et choisis **Lire le film**. La lecture suit les numéros positifs des scènes. Si des scènes sont numérotées, les fichiers sans numéro et la scène zéro sont écartés pour éviter de lire aussi l’original. Si aucune scène n’est numérotée, la lecture suit les identifiants croissants. Vérifie alors l’ordre avant de commencer.

Utilise Précédente, Suivante ou Quitter le mode film dans cet onglet. La file se termine après la dernière scène. Avec une version compatible d’Ember, sélectionne directement un chapitre dans la liste latérale. Si le navigateur bloque la lecture automatique, appuie sur Lecture dans le lecteur Stash.
