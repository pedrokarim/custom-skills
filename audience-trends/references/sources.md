# Lire chaque source

## Base de production

### Le format d'export

Une ligne JSON par action, dans `raw/activity.jsonl` :

```json
{"u":"3f9a1c0b2d4e","t":"2026-12-14T18:02:11.000Z","k":"pack_open","n":1}
```

- `u` : identifiant haché (sel aléatoire à chaque export). `anon` si l'action n'a pas d'auteur.
  Préfixer les visiteurs sans compte (`guest_…`) pour ne pas les mêler aux comptes.
- `k` : un type par geste. Garder un type commun pour l'action cœur, et des types à part pour
  le canal si on veut le voir (`pack_open_discord` en plus de `pack_open`).
- `n` : la quantité, 1 par défaut.

### Modèle Prisma (Node ou Bun)

```ts
// Lecture seule : export de l'activité au format attendu par analyze.mjs.
import { createHash } from "node:crypto";
import { prisma } from "../src/prisma";

const salt = String(Date.now());
const h = (id: string | null | undefined) => (id ? createHash("sha256").update(salt + id).digest("hex").slice(0, 12) : "anon");
const line = (u: string, t: Date, k: string, n = 1) => process.stdout.write(JSON.stringify({ u, t: t.toISOString(), k, n }) + "\n");

// Grosse table : par lots, au curseur.
let cursor: string | undefined;
for (;;) {
  const rows = await prisma.order.findMany({
    select: { id: true, userId: true, createdAt: true },
    orderBy: { id: "asc" },
    take: 5000,
    ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
  });
  if (!rows.length) break;
  for (const r of rows) line(h(r.userId), r.createdAt, "order");
  cursor = rows.at(-1)!.id;
}
// Petites tables : d'un coup.
for (const r of await prisma.review.findMany({ select: { authorId: true, createdAt: true } })) line(h(r.authorId), r.createdAt, "review");
process.exit(0); // un client Redis ou une file ouverte garderait le processus en vie
```

### En SQL

```sql
-- PostgreSQL : une ligne JSON par action, identifiant haché.
SELECT json_build_object('u', left(md5(:'salt' || user_id::text), 12), 't', created_at, 'k', 'order', 'n', 1)
FROM orders;
```

`psql -At -v salt=$RANDOM -f export.sql > activity.jsonl`.

### Lancer dans un conteneur

```sh
scp export-activity.ts serveur:/tmp/
ssh serveur 'docker cp /tmp/export-activity.ts <conteneur-api>:/app/<api>/scripts/ \
  && docker exec -w /app/<api> <conteneur-api> bun run scripts/export-activity.ts 2>/dev/null | grep "^{\"u\"" ; \
  docker exec <conteneur-api> mv /app/<api>/scripts/export-activity.ts /tmp/' > raw/activity.jsonl
```

- `grep "^{\"u\""` garde les lignes d'export et laisse les journaux de démarrage.
- `mv` ressort le script sans rien effacer par erreur ; jamais `rm`.
- Sur un déploiement à deux emplacements (blue/green), viser le conteneur actif :
  `docker ps --format '{{.Names}} {{.Status}}'`.

### À vérifier avant de croire un chiffre

- Le total exporté par type correspond à un `count` direct sur la table.
- Une colonne de date est remplie (`count` où elle est nulle ou absente). Avec MongoDB, « null »
  et « absent » sont deux cas différents.
- Le contenu ajouté (catalogue, articles) a une date de création fiable : un import en masse
  le jour du lancement met tout le catalogue au même jour.

## Analytics produit

### Sarutobi (MCP `sarutobi`)

| Besoin | Outil | Réglage |
|---|---|---|
| identifiant du site | `list_sites` | |
| événements émis | `list_event_names` | `period: "30d"` |
| propriétés d'un événement | `list_event_properties` | pour trouver la quantité et le contenu |
| visites et pages vues par jour | `get_overview` | `period: "30d"` |
| volume réel d'un événement à quantité | `run_trend` | `measure: "somme"`, `property: "<quantité>"` |
| ce qui tire l'activité | `run_trend` | `breakdown: "prop:<contenu>"` |
| personnes par jour | `run_trend` | `measure: "personnes"` (ne s'additionne pas d'un jour à l'autre) |
| nouvelles, récurrentes, réactivées, dormantes | `run_lifecycle` | `event: <événement métier>`, `unit: "week"` |
| cohortes | `run_retention` | `startEvent` et `returnEvent` = l'événement métier |
| d'où viennent les gens | `get_breakdown` | `dimension: "source"` |
| erreurs JavaScript | `list_errors` | `period: "30d"` |
| actions échouées | `run_trend` sur l'événement d'échec | `breakdown: "prop:operation"` |

Pièges :

- `pageview` n'est pas un événement personnalisé : `run_trend` dessus rend zéro. Les pages vues
  passent par `get_overview`.
- « Direct » écrase tout quand les liens partent d'une application (Discord, Telegram) qui ne
  transmet pas d'origine : il ne veut pas dire « tapé à la main ».
- Un pic de visites sans hausse de l'action cœur ni des connexions est presque toujours
  automatisé.

### Autres outils

PostHog, Plausible, Umami et Matomo ont les mêmes notions (tendance, propriété sommée, cohorte,
source). Garder la même discipline : noms d'événements lus avant d'être utilisés, quantité
sommée, date de début des données notée.

## Cloudflare, par le tableau de bord

Le compte de l'utilisateur est déjà ouvert dans son navigateur : on lit l'API depuis un onglet
`dash.cloudflare.com`, sans jeton. Un `fetch('/api/v4/...')` y passe avec les cookies de session.
Sur la page de connexion, il rend 403.

### Lancer le script

1. Ouvrir `https://dash.cloudflare.com/` dans un onglet en arrière-plan (`new_page`,
   `background: true`) et vérifier que l'adresse n'est pas `/login`.
2. Copier `scripts/cloudflare-traffic.js` dans `<dossier>/scripts/` : `evaluate_script` avec
   `sourcePath` n'accepte que des fichiers sous le dossier du projet.
3. Poser la configuration :
   `() => { window.trendConfig = { zone: "exemple.com", hosts: ["exemple.com", "www.exemple.com"], days: 30 }; }`
   (`countries: ["FR", "BE"]` en plus pour ne garder que certains pays).
4. `evaluate_script` avec `sourcePath` sur la copie et `filePath: <dossier>/raw/cloudflare.json`.
   Le fichier commence par une ligne d'en-tête : lire le JSON entre la première `{` et la
   dernière `}`.

### Les données disponibles

- `httpRequests1dGroups` (totaux par jour) : **toute la zone**, tous les sous-domaines, tous les
  robots. On ne peut pas y filtrer un hôte. Utile pour les 5xx et les menaces, jamais pour
  l'audience.
- `httpRequestsAdaptiveGroups` : filtrable par hôte, type de contenu, pays, agent. Les données
  sont échantillonnées (comptes ronds) : une tendance, pas un compte. Une requête couvre au plus
  quelques jours sur l'offre gratuite ; le script découpe en fenêtres de 7 jours et additionne
  les jours coupés en deux.
- `edgeResponseContentTypeName: "html"` compte les chargements complets de page. Dans une
  application à navigation côté client, changer de page ne recharge pas de HTML : ce chiffre est
  bien plus bas que les pages vues de l'analytics, c'est normal.
- `declaredBotShare` ne compte que les robots qui se déclarent. Un robot qui se présente comme
  Chrome passe pour un humain : le pays (États-Unis, Chine, Finlande pour un site francophone)
  et les chemins visés (`/.env`, `/.git/config`) le trahissent.

## Serveurs

```sh
# Redémarrages et date de démarrage des conteneurs du site
for c in $(docker ps --format '{{.Names}}' | grep <préfixe>); do echo "$c $(docker inspect -f '{{.RestartCount}} {{.State.StartedAt}}' $c)"; done
# Erreurs de l'API sur 7 jours (adapter au format des journaux)
docker logs <conteneur-api> --since 168h 2>&1 | grep -ciE '"level":(50|60)|error'
df -h /
```

Les 5xx par jour viennent du script Cloudflare (`zoneDaily[].errors5xx`). Un redémarrage ou un
pic de 5xx le jour d'une baisse se signale dans le rapport avant toute explication par la hype.
