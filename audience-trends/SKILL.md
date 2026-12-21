---
name: audience-trends
description: Analyser les tendances d'audience et d'usage d'un site, d'une application ou d'une seule fonctionnalité (jeu, boutique, communauté, outil) en croisant toutes les sources disponibles (base de données de production, analytics produit comme Sarutobi, PostHog, Plausible ou Umami, Cloudflare lu dans le navigateur, état des serveurs, historique des sorties), puis produire un dossier local avec les chiffres semaine par semaine, les cohortes, des graphiques, un diagnostic et des recommandations chiffrées pour relancer l'activité. À utiliser dès qu'on demande « est-ce qu'on perd la hype », « est-ce que ça baisse », « on acquiert de nouveaux utilisateurs ? », « analyse trafic », « analyse tendance », « check les stats », « les joueurs décrochent ? », « bilan d'audience », ou qu'on veut savoir comment maintenir l'intérêt d'une fonctionnalité, même si la demande ne cite aucune source.
---

# Analyser les tendances d'audience

Ce skill vient d'une question simple sur le jeu de cartes d'un site communautaire : « est-ce qu'on
est en train de perdre la hype ? ». Les visiteurs uniques de Cloudflare avaient quadruplé en un
mois, et pourtant les ouvertures de paquets avaient perdu 25 % en une semaine. La réponse tenait
en trois chiffres tirés de la base : autant de joueurs actifs, chacun jouant un quart de moins,
et plus aucun nouveau joueur depuis deux semaines. La hausse de Cloudflare venait des robots et
des autres sous-domaines de la zone.

Le skill produit un dossier local : rapport, tableaux, données brutes, graphiques en une page
HTML, recommandations avec le chiffre à suivre pour chacune.

## La règle mère

**Une baisse de volume se range dans l'une de quatre questions, et chacune appelle une réponse
différente.**

| Question | Mesure | Ce qu'une baisse veut dire |
|---|---|---|
| Combien de gens viennent ? | actifs par semaine | des départs |
| Combien font-ils ? | médiane par actif | de la lassitude |
| Combien arrivent ? | nouveaux par semaine (premier geste) | l'acquisition s'arrête |
| Combien restent ? | cohortes, actifs des 7 derniers jours | un problème d'accroche ou de fond |

Les quatre se lisent dans la **base de production**, qui est la référence. L'analytics produit
dit d'où viennent les gens et ce qu'ils regardent. Cloudflare sert surtout à séparer l'humain
du reste. Les serveurs écartent une cause technique. L'historique des sorties donne le contexte.

## Avant de commencer

Fixer, en lisant le projet plutôt qu'en demandant :

- l'objet : le site entier ou une fonctionnalité (le jeu de cartes, la boutique) ;
- l'action cœur : le geste qui veut dire « utiliser » (ouvrir un paquet, écouter un titre,
  poster, commander). Un utilisateur est actif une semaine s'il l'a fait au moins une fois ;
- les actions secondaires qui montrent l'engagement (vendre, échanger, commenter) ;
- les sources accessibles : base (accès au serveur ou au conteneur), MCP d'analytics,
  navigateur connecté au tableau de bord Cloudflare, dépôt git.

Ne demander que ce qui ne se trouve pas : l'objet, si la demande est vague.

## Procédé

### 0. Le dossier

`<projet>/<dossier ignoré par git>/trends/<AAAA-MM-JJ>-<objet>/`, avec `raw/`, `series/` et
`scripts/`. Vérifier avec `git check-ignore -v <dossier>/x` qu'il est bien ignoré : il contient
des chiffres d'usage. Sans dossier ignoré, un dossier voisin hors du dépôt.

### 1. La base de production, en lecture seule

Écrire un petit script d'export propre au projet (modèle dans `references/sources.md`) qui sort
une ligne JSON par action : `{"u": <utilisateur haché>, "t": <date ISO>, "k": <type>, "n": <quantité>}`.
Le lancer là où l'environnement est déjà chargé (conteneur de l'API), puis **ressortir le
script** du conteneur.

- Lecture seule, toujours : aucun `update`, aucun `delete`, aucune migration.
- Hacher les identifiants avec un sel aléatoire : l'analyse n'en a pas besoin, et personne ne
  doit pouvoir être retrouvé à partir de l'export.
- Vérifier ce que vaut une ligne : une ouverture de « 10 + 1 » peut être une ligne ou onze.
- Vérifier qu'une colonne est remplie avant de s'en servir : une date de création de compte
  vide partout donne « 0 inscription » sans erreur.
- Exporter aussi les dates d'ajout de contenu (catalogue, articles, niveaux) : c'est le
  contexte de l'étape 6.

### 2. Les tendances

```sh
node scripts/analyze.mjs raw/activity.jsonl --core <type> --label "<nom lisible>" \
  --kind-labels "market_sale=Ventes,trade=Échanges" --since <date du lancement> --out <dossier> --tz-offset 60
```

Il écrit `metrics.json` (semaines, cohortes, 42 derniers jours, signaux) et `tables.md`
(tableaux prêts à coller). Les signaux sont des faits à vérifier, pas des conclusions : baisse
du volume, lassitude (actifs stables, médiane en baisse), acquisition à l'arrêt, concentration
sur les 5 plus gros utilisateurs, rétention de la plus grosse cohorte.

La dernière semaine est presque toujours partielle : ne jamais la comparer à une semaine pleine.
`--since` écarte les essais d’avant le lancement, qui faussent la première semaine et créent une
fausse cohorte.

### 3. L'analytics produit

Avec le MCP de l'outil (Sarutobi : `list_sites`, puis les outils ci-dessous ; détail dans
`references/sources.md`) :

1. `list_event_names` d'abord : un nom inventé renvoie zéro sans erreur.
2. Pour un événement qui porte une quantité, **sommer la propriété**, pas compter les
   événements : 5 458 événements « paquet ouvert » valaient 38 286 paquets.
3. `get_overview` (visites par jour), `get_breakdown` par source (d'où viennent les gens),
   `run_trend` découpé par contenu (quel jeu, quel produit tire l'activité),
   `run_lifecycle` et `run_retention` sur l'événement métier, `list_errors`.
4. Noter la date de début des données : l'outil a pu être installé après le lancement.

### 4. Cloudflare

Dans un onglet du tableau de bord Cloudflare **déjà connecté**, par le MCP `brave` :
`scripts/cloudflare-traffic.js` rend les totaux de la zone, les pages HTML des seuls hôtes
étudiés et la composition du trafic récent (robots, pays, pages). Mode d'emploi et limites dans
`references/sources.md`.

- Si la page affiche la connexion, **ne pas se connecter à la place de l'utilisateur** :
  lui demander de le faire dans l'onglet, et laisser cet onglet ouvert jusqu'à son retour.
- Les visiteurs uniques de la zone ne sont jamais une audience : ils comptent tous les
  sous-domaines et tous les robots.

### 5. Les serveurs

But : écarter une cause technique avant de parler de hype. Redémarrages et date de démarrage
des conteneurs, erreurs dans les journaux de l'API, réponses 5xx de Cloudflare par jour, actions
échouées côté client (événement d'échec dans l'analytics), place disque. Une panne d'une heure
le jour d'une sortie suffit à expliquer une semaine creuse.

### 6. Le contexte

Mettre en face des courbes ce qui a été livré :

- nouveautés par semaine : `git log --since=<lancement> --format='%ad|%s' --date=format:'%G-W%V' | grep -iE '\|feat\(<domaine>' | cut -d'|' -f1 | sort | uniq -c` ;
- contenu ajouté par le back-office (dates en base, étape 1) ;
- événements, annonces, giveaways, vacances scolaires, sorties concurrentes.

Le rythme des nouveautés précède souvent l'activité d'une à deux semaines.

### 7. Le diagnostic

Lire `references/reading.md` : la grille des cas (lassitude, départs, acquisition arrêtée,
accroche ratée, concentration, trafic non humain) et ce qui répond à chacun.

### 8. Le rapport

`report.md` à partir de `assets/report-template.md` : le verdict en trois phrases, les chiffres
clés, une partie par question, la santé des serveurs, le contexte, les recommandations, les
limites, les sources.

- Chaque recommandation part d'un chiffre mesuré et dit **le chiffre à suivre** et sa cible.
- Dans « limites », tout ce qui n'a pas pu être mesuré, et pourquoi.
- Passer le skill `no-ai-writing` et son script (`tell-scan.mjs report.md`) : zéro signal,
  hormis un mot employé au sens propre.

### 9. La page

```sh
node scripts/render.mjs <dossier>
```

La page est le rapport lui-même, avec ses graphiques posés dans le texte, là où ils servent. Une
ligne `<!-- chart:<id> -->` dans `report.md` en place un :

| Marqueur | Graphique | Pour montrer |
|---|---|---|
| `kpis` | quatre chiffres de la semaine, écart et courbe | le verdict, juste sous le chapeau |
| `core-weekly` | colonnes, dernière semaine en couleur, pic chiffré | le volume |
| `daily` | barres par jour et moyenne sur 7 jours | quand la pente a commencé |
| `actives-split` | colonnes empilées habitués et nouveaux | l’acquisition |
| `cohorts` | carte de chaleur des cohortes | la rétention |
| `median` | courbe de la médiane par actif | l’intensité |
| `kinds:a,b,c` | petits multiples des actions secondaires choisies | le marché, les échanges… |
| `series:<nom>` | une série de `series/` | une autre source |
| `group:<a>,<b>,<c>` | plusieurs séries côte à côte | les sources à comparer sans double axe |

Une série d’une autre source se dépose dans `series/<nom>.json` :
`{"type": "column" | "line" | "ranked", "label", "unit", "note", "points": [["2026-12-01", 123], …]}`
(troisième valeur `true` pour un point partiel ; pour `ranked`, `[["Nom", valeur], …]`).

Choisir la forme selon ce que le graphique doit faire lire (skill `dataviz`) : une évolution en
courbe, un volume par période en colonnes, une part de l’ensemble en colonnes empilées, un
classement en barres horizontales triées, deux mesures d’échelles différentes en petits
multiples (jamais deux axes). Le titre d’un graphique nomme la mesure ; la phrase qui le précède
dit ce qu’il faut y voir.

Avant de montrer la page :

1. la regarder, dans les deux thèmes, à 1440 et 390 px : aucun débordement hors des tableaux et
   graphiques (qui défilent dans leur cadre), aucun nom coupé sans infobulle, des petits
   multiples alignés et en lignes pleines, aucune date d’axe qui en chevauche une autre ;
2. passer `slop-scan.js` du skill `no-ai-slop` (copié dans `<dossier>/scripts/`) : zéro entrée,
   contraste compris, dans les deux thèmes ;
3. survoler un graphique de chaque type : l’infobulle doit répondre ;
4. l’ouvrir pour l’utilisateur : `start <dossier>/index.html`.

### 10. Ranger

Scripts ressortis des conteneurs, onglets à soi refermés (pas celui où l'utilisateur se
connecte), dossier ignoré par git. Pour une analyse suivante, la comparer à la précédente : même
action cœur, mêmes semaines.

## Erreurs déjà commises

- Lire la hausse des visiteurs uniques de Cloudflare comme une audience : c'étaient des robots
  d'indexation et d'autres sous-domaines de la zone.
- Compter les événements « paquet ouvert » sans sommer leur propriété « nombre de paquets » :
  volume sous-estimé de sept fois.
- Filtrer la sortie d'un script avec `grep -v "^\["` pour retirer les journaux : la ligne de
  résultat, un tableau JSON, commençait aussi par `[`.
- Fermer l'onglet Cloudflare pendant que l'utilisateur finissait de s'y connecter.
- Passer un script à `evaluate_script` par `sourcePath` depuis le dossier du skill : le MCP
  n'accepte que des fichiers sous le dossier du projet ouvert. Copier d'abord le script dans
  `<dossier>/scripts/`.
- Tirer une conclusion de rétention d'une cohorte d'une seule personne : regarder la plus grosse.
- Conclure « personne ne s'inscrit » sur une colonne de date vide en base.
- Livrer une page faite d’histogrammes identiques empilés à la fin du rapport : refusée comme
  « moche ». Chaque graphique a sa forme, sa place dans le texte et une phrase qui le lit.
- Garder un compte d’essai d’avant le lancement : première semaine à 11 paquets, cohorte d’une
  personne à 100 %. `--since` les écarte.
