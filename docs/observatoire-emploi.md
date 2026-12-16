# Observatoire Emploi — premier lot

Le cahier fonctionnel d’origine sépare l’observation des annonces de l’application métier CIP. Le premier lot réutilise le corpus France Travail existant : département 47 entier, plus le rayon France Travail de 30 km autour de Saint-Sauveur-de-Meilhan (dont une partie de la Gironde). Ce rayon collecté n’est ni tout le Sud-Gironde, ni le filtre routier IGN. Aucun changement de collecte, de stockage, de notification ou d’automatisation.

| Indicateur | Définition |
| --- | --- |
| Métiers les plus présents | Dix codes ROME déclarés par France Travail, par nombre d’identifiants d’annonces uniques du dernier lot cohérent. Les annonces sans code restent dans le total et sont comptées séparément. |
| Publications par mois | Une annonce par source/identifiant, à sa date de publication enregistrée (calendrier Paris). Les dates précèdent la dernière journée de collecte ; les mois sans lot postérieur au passage au périmètre stable sont non couverts, jamais affichés comme zéro. Le nombre de jours collectés reste visible. Ces chiffres ne reconstituent pas le stock historique de chaque jour et ne comptent ni postes, ni placements, ni embauches. |
| Hausses et baisses | Écart absolu des publications entre les deux dernières périodes closes de 28 jours à partir du dernier lot réussi, minimum 5 annonces par métier sur l’ensemble. Masqué sans 56 jours de collectes réussies de couverture territoriale comparable. |
| Salaires | Médiane des minima numériques annoncés par unité (heure, mois, an), excluant la mention « net » et les formats non reconnus ; taille d’échantillon par unité. Pas de conversion, ni de salaire imputé, ni d’affirmation de salaire brut si la source ne le garantit pas. |

La frontière d’historique est le lot territorial vérifié le 1er décembre 2026 à 17 h 21 (Paris), pas la première date de publication techniquement présente en base. Les filtres existants s’appliquent en lecture. Le filtre de date agit sur la liste et les agrégats du dernier lot ; l’historique a sa propre période. Une recherche par intitulé (p. ex. « conseiller insertion ») ne prétend pas identifier toutes les annonces CIP ; le code ROME désigne une famille métier plus large.

## Suite

1. Vérifier la latence et la réconciliation (dernier lot, CIP et Gironde, trous de couverture et échantillons de rémunération) dans la Preview avec un accès de lecture autorisé. Ne pas déclencher une collecte pour tester cette interface.
2. Ajouter la série salariale historique seulement après contrôle des formats, de la comparabilité des échantillons et de l’historisation autorisée.
3. Construire une vue saisonnière par mois de l’année une fois au moins deux cycles annuels suffisamment couverts pour la même zone et la même définition métier. Ne pas interpréter un pic isolé.
4. Si nécessaire, compléter le Sud-Gironde au-delà du rayon après définition des communes avec un changement de périmètre versionné ; ne pas fusionner silencieusement les séries.
