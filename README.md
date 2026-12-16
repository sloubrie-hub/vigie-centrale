# Vigie Centrale

Agrégateur personnel de veille thématique pour Diablo IV, Hearthstone et Battlegrounds, les offres d'emploi locales, le métier de conseiller en insertion professionnelle et les nouveautés technologiques.

## Données

L'interface distingue strictement les données en direct, les connecteurs nécessitant une API et les données de démonstration.

Sources publiques connectées : Blizzard, chaînes YouTube sélectionnées, ministère du Travail, UNML, Google et Microsoft.

## Développement

```bash
npm install
npm run dev
```

## Variables d'environnement

Copier `.env.example` vers `.env.local` pour le développement. Ne jamais enregistrer les vraies valeurs dans Git.

Sur Vercel, créer les variables suivantes dans les paramètres du projet :

- `FRANCE_TRAVAIL_CLIENT_ID`
- `FRANCE_TRAVAIL_CLIENT_SECRET`
- `DATABASE_URL`
- `CRON_SECRET`

## Collecte et lecture

L’interface et `GET /api/veille` lisent uniquement les dernières données disponibles dans PostgreSQL. Elles ne contactent aucune source externe.

La collecte est déclenchée séparément par Vercel Cron sur `GET /api/cron/archive`, protégée par `CRON_SECRET`. Chaque exécution et chaque source sont journalisées dans `collection_runs` et `source_runs`.

Avant le premier déploiement du Lot 1, exécuter la migration additive :

```text
migrations/001_lot1_collection_runs.sql
```

Cette migration est l’unique source de vérité du schéma. Les collectes n’exécutent aucun DDL au runtime.

## Déploiement

Le projet est conçu pour être importé directement dans Vercel comme application Next.js.

### Emploi : sources complémentaires

Le cron existant collecte les RSS de **Choisir le service public** et **Emploi-Territorial** pour le 33 et le 47, avec quatre états indépendants. Les liens, dates, références et libellés de provenance sont archivés dans `watch_archive` sur des identifiants distincts par source et département. Pas de nouvelle migration ni de nouveau secret. La consultation du panneau « Autres sources » lit les flux (cache de 30 minutes), sans écrire en base ; elle peut fonctionner avant la première collecte planifiée ou pendant une panne de la base. Les erreurs ne sont pas représentées comme une absence d’offres.

L’affichage regroupe les références réglementaires identiques entre portails, sans rapprochement approximatif et sans fusion présumée avec France Travail. Par défaut : 47 et communes girondines identifiées à 30 km à vol d’oiseau de la mairie de Saint-Sauveur-de-Meilhan. Le 33 entier et les lieux non localisés restent visibles via le filtre. Les flux sont bornés et ne représentent pas tout le stock actif. Ils restent hors des statistiques, de l’historique comparable et des filtres salariaux/ROME France Travail. Ne pas traiter une disparition du RSS comme une clôture d’offre.
