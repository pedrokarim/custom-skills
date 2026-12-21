<p align="center">
  <img src=".github/banner.svg" alt="custom-skills : des procédés éprouvés, écrits pour être refaits sans tâtonner" width="100%">
</p>

Une bibliothèque de skills pour agents de code : Claude Code, Codex, GitHub Copilot, Cursor,
Windsurf et les agents compatibles.
Chaque skill est un procédé qui a fonctionné une fois, écrit pour être refait sans tâtonner :
quand s’en servir, comment, pourquoi chaque étape existe, et les erreurs déjà payées.

## Les skills

| Skill | À quoi il sert |
|---|---|
| [`custom-skills`](custom-skills/SKILL.md) | Le point d’entrée : connaît ce dépôt, sait y ajouter un skill ou en corriger un. Dans n’importe quel projet, « ajoute ça aux custom skills » suffit. |
| [`audience-trends`](audience-trends/SKILL.md) | Savoir si un site ou une fonctionnalité perd de l’élan : export d’activité en lecture seule depuis la base de production, tendances semaine par semaine (actifs, intensité, nouveaux, cohortes), analytics produit, Cloudflare lu dans le navigateur sans le confondre avec une audience, santé des serveurs et rythme des sorties, puis un dossier local avec rapport, graphiques et recommandations chiffrées |
| [`code-shots`](code-shots/SKILL.md) | Des captures de code façon ray.so, faites maison et sans fausse fenêtre : trouver les extraits d’un projet qui racontent quelque chose, en tirer les lignes exactes, les mettre en page (coloration, lignes en avant, notes) et exporter en PNG et PDF. S’appuie sur `poster-diagrams` |
| [`fetch-logo`](fetch-logo/SKILL.md) | Récupérer le vrai logo d’un site (apple-touch-icon, icône 192 px, favicon) depuis la page ouverte dans le navigateur, avec un repli par `fetch` dans la page quand le site refuse `curl`, et Simple Icons en dernier recours ; puis vérifier que le fichier est bien une image à la bonne taille |
| [`flat-pixel-art-scenes`](flat-pixel-art-scenes/SKILL.md) | Créer des scènes en pixel art à grands aplats, profondes et calmes, et les animer en boucle (fond de menu, GIF) |
| [`no-ai-slop`](no-ai-slop/SKILL.md) | Concevoir ou relire une page, une maquette ou un visuel sans les tics des interfaces générées : catalogue des motifs refusés, composition des images à partir de l’officiel, script qui détecte ces motifs dans la page |
| [`no-ai-writing`](no-ai-writing/SKILL.md) | Écrire ou corriger tout texte (doc, README, post, e-mail, commit, PR) sans les tics qui le font passer pour un texte d’IA : 48 tics en français et en anglais tirés de la page Wikipédia « Signs of AI writing » et de son équivalent français, un avant/après et la forme légitime à garder pour chacun, un script qui les repère dans un fichier et des tests de comportement. À appliquer à chaque texte livré |
| [`pixel-art-assets`](pixel-art-assets/SKILL.md) | Faire dessiner par Codex des assets de jeu en vrai pixel art, puis les ramener au pixel près : planches d’objets en grille 3 × 3 ou 4 × 4 découpées en sprites (fond chroma retiré sans percer les objets, trous rebouchés, palette commune), tilesets de terrain à 15 pièces qui se raccordent, textures raccordables animées par le code, animations courtes sur une bande, fonds de jeu détaillés en une image |
| [`poster-diagrams`](poster-diagrams/SKILL.md) | Produire des schémas techniques composés comme des affiches (architecture, flux, pipeline, tâches planifiées, couches), tirés du vrai code, exportés en PNG et PDF avec leur fiche d’article : kit sans dépendance, six gabarits, contrôle automatique des débordements et des fils qui traversent un bloc |
| [`ue-asset-extract`](ue-asset-extract/SKILL.md) | Extraire en masse les images, les tables et les textes d’un jeu Unreal sans FModel : outil en ligne de commande sur CUE4Parse piloté par un profil de jeu, rangement des PNG par catégorie (personnages, objets, ennemis, illustrations), profils vérifiés de six jeux et décodeur des tables de Silver Palace |
| [`ue-aes-key`](ue-aes-key/SKILL.md) | Trouver et vérifier la clé AES des `.pak` d’un jeu Unreal Engine : lire le pied d’un `.pak` (version, index chiffré, GUID de la clé), chercher une clé publiée, savoir si l’exécutable la laisse extraire ou si l’anti-triche l’en empêche, tester une clé candidate sur le fichier |
| [`unreal-game-files`](unreal-game-files/SKILL.md) | Lire les fichiers d’un jeu Unreal Engine pour trouver où vit un réglage (touches, AZERTY) et s’il se modifie à la main : dossiers Saved, Input.ini, `.pak` chiffrés, clé AES (publiée, extraite de l’exécutable, ou hors d’atteinte quand l’anti-triche chiffre le code), dumps communautaires lus sans clé ; script d’entropie et décodeur de tables |
| [`site-indexing`](site-indexing/SKILL.md) | Faire indexer un site par Google et Bing : diagnostic dans la Search Console et Bing Webmaster Tools pilotées depuis Brave (MCP `brave`), vérifications sans navigateur (page, hreflang, robots.txt, sitemap échantillonné, avant / après déploiement), correctifs côté code, demandes d’indexation |

## Installation

### En une phrase, par votre agent

Coller ceci dans Claude Code, Codex ou tout autre agent de code :

```
Installe les skills de https://github.com/pedrokarim/custom-skills en suivant https://raw.githubusercontent.com/pedrokarim/custom-skills/main/INSTALL.md
```

L’agent clone le dépôt, lance le bon script pour votre système, vérifie, puis vous dit comment
appeler les skills. La phrase s’adapte :

- « Installe **seulement le skill site-indexing** de … »
- « Installe les skills de … **dans ce projet** » : copiés dans le projet, pour toute l’équipe.

Ce que l’agent suit est dans [`INSTALL.md`](INSTALL.md).

### À la main

```sh
git clone https://github.com/pedrokarim/custom-skills.git
cd custom-skills
./install.ps1        # Windows
sh install.sh        # macOS, Linux
```

Ajouter des noms pour n’installer que certains skills : `./install.ps1 site-indexing`.

Le script relie chaque skill dans `~/.claude/skills` (Claude Code) et `~/.agents/skills`
(Codex), et dans `~/.codeium/windsurf/skills` si Windsurf est installé. GitHub Copilot et Cursor
lisent déjà l’un de ces dossiers. Ce sont des **liens**, pas des copies : un skill modifié dans
le dépôt est à jour
partout, immédiatement, et un `git pull` suffit pour récupérer les nouveautés. On le relance
après avoir ajouté, renommé ou supprimé un skill ; il vérifie aussi l’en-tête de chaque
`SKILL.md`.

Pour un agent qui ne lit aucun de ces dossiers, `npx skills add pedrokarim/custom-skills`
installe les skills par copie.

### Avec les hooks (Claude Code)

`./install.ps1 -Hooks` (ou `sh install.sh --hooks`) inscrit en plus deux hooks dans
`~/.claude/settings.json`. Le premier met les règles de `no-ai-writing` dans le contexte de chaque
session et de chaque sous-agent, sans attendre que le skill soit chargé. Le second recopie
`~/AGENTS.md`, la source des règles globales, dans les fichiers globaux de Codex, Copilot CLI et
Windsurf. Détails
et désinstallation : [`hooks/README.md`](hooks/README.md).

## S’en servir

- **Sans rien dire** : l’agent propose un skill dès que la demande correspond à sa description.
- **Par son nom** : `/site-indexing` dans Claude Code, `$site-indexing` dans Codex.
- **« custom skills »** dans n’importe quelle conversation : l’agent charge `custom-skills` et
  sait où se trouve ce dépôt.

## Ajouter un skill

Un dossier par skill, nommé en anglais, en minuscules avec des tirets :

```
nom-du-skill/
├── SKILL.md        obligatoire : name, description, puis le procédé
├── scripts/        ce qui doit s'exécuter à l'identique à chaque fois
├── references/     les explications longues, lues seulement au besoin
└── assets/         exemples réussis, et contre-exemples
```

La `description` décide seule si le skill sera proposé : y lister les situations concrètes et
les mots que l’on emploierait vraiment. Ensuite, ajouter une ligne au tableau ci-dessus, lancer
`./install.ps1` et commiter. Le procédé complet est dans
[`custom-skills/SKILL.md`](custom-skills/SKILL.md).

Trois habitudes qui rendent un skill utile six mois plus tard :

- écrire **pourquoi** une étape existe, pas seulement quoi faire ;
- garder un **contre-exemple** : l’erreur déjà commise est ce qui se réapprend le plus cher ;
- joindre des **exemples du résultat**, surtout quand il se juge à l’œil.

Le dépôt est public : aucun nom de client, aucune clé, aucun chemin personnel dans un skill.
