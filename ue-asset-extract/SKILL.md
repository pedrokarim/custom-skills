---
name: ue-asset-extract
description: Extraire en masse les images (PNG), les tables et les textes d'un jeu Unreal Engine installé, sans FModel, avec un petit outil en ligne de commande sur CUE4Parse (la bibliothèque de FModel), puis les ranger par catégorie (personnages, objets, ennemis, illustrations d'histoire, fonds). Profils déjà réglés pour Tower of Fantasy, The Seven Deadly Sins Origin, Mongil Star Dive, Neverness to Everness, Duet Night Abyss et Silver Palace. À utiliser dès qu'on veut « récupérer les assets », les portraits, les icônes, les illustrations, les splash arts, les données ou les textes d'un jeu, préparer un wiki, un dossier pour un créateur de contenu ou des cartes de TCG à partir d'un jeu, même si la demande ne cite ni Unreal, ni FModel, ni CUE4Parse.
---

# Extraire les assets d'un jeu Unreal

FModel sert à regarder, pas à extraire en masse : c'est une application graphique, sans aucune
option en ligne de commande. On passe donc par sa bibliothèque, CUE4Parse, dans un petit
programme .NET (`tool/`) piloté par des variables d'environnement. Un même binaire sert pour
tous les jeux : seul le profil change.

## Règle : lire les fichiers, jamais le jeu

L'outil lit les `.pak`, `.utoc` et `.ucas` sur le disque. Il ne touche ni au processus du jeu
ni à ses fichiers. Sous un anti-triche (ACE, EAC, BattlEye…), ne jamais injecter de dumper ni
lire la mémoire du jeu : c'est le compte qui saute. Les clés AES viennent de listes publiées
(voir le skill `ue-aes-key`).

Les extractions vont sur un disque de travail à part : elles pèsent vite plusieurs Go.

## 1. Préparer l'outil

- SDK .NET 10. S'il manque, l'installer pour l'utilisateur seul avec `dotnet-install.ps1`
  (dossier `%LOCALAPPDATA%\Microsoft\dotnet`), poser `DOTNET_ROOT` et appeler `dotnet.exe` par
  son chemin : on ne touche pas aux runtimes du système.
- Compiler une fois : `dotnet build tool/UeExtract.csproj`, puis lancer l'exécutable produit
  dans `tool/bin/Debug/net10.0/`.
- **Lancer l'outil depuis son propre dossier** (`Set-Location` vers `bin/Debug/net10.0`). Les
  DLL natives (SkiaSharp, Detex) se résolvent depuis le répertoire courant ; ailleurs, l'encodage
  PNG meurt sur « type initializer for 'SkiaSharp.SKImageInfo' ».
- Mode `rawtex` seulement : `DETEX_DLL` = chemin de `Detex.dll`, que FModel télécharge dans son
  dossier `.data`.

## 2. Le profil du jeu

| Variable | Rôle |
|---|---|
| `PAKS_DIR` | dossier à monter |
| `PAKS_RECURSIVE=1` | lire aussi les sous-dossiers ; indispensable quand le lanceur télécharge des paquets ailleurs que `Content/Paks` (`Saved/PersistentDownloadDir`) |
| `PAKS_EGAME` | version du moteur, nom de l'énumération `EGame` de CUE4Parse (`GAME_UE5_4`…) |
| `PAKS_KEYS` | fichier de clés au format FModel : `{"mainKey": "0x…", "dynamicKeys": [{"guid": "…", "key": "0x…"}]}`, pour les jeux qui ont une clé par paquet |
| `PAKS_AES` | une seule clé, ou `none` pour monter sans clé (IoStore non chiffré) |
| `PAKS_USMAP` | fichier `.usmap`, pour les jeux aux propriétés « sans version » |

Vérifier le montage avec `list <morceau de chemin>` : le nombre de « fichiers montés » doit être
de l'ordre de centaines de milliers. Une version de moteur fausse se voit au mode `export` : les
textures sortent vides ou en erreur. Quand l'exécutable est chiffré et ne dit pas sa version,
essayer les `GAME_UE5_x` voisins sur une dizaine de textures.

### Profils déjà vérifiés

| Jeu | `PAKS_EGAME` | Particularités |
|---|---|---|
| Tower of Fantasy | `GAME_TowerOfFantasy` | une clé ; les armes réutilisent les illustrations des simulacres |
| The Seven Deadly Sins Origin | `GAME_UE5_5` | `PAKS_RECURSIVE=1` (paquets dans `PakCache`) ; pas de `.usmap` public : mode `rawtex`, limité aux dossiers `UIImg/` (les textures 3D font planter le décodeur natif) |
| Mongil: Star Dive | `GAME_UE5_4` | `.pak` chiffrés sans clé connue, mais IoStore en clair : `PAKS_AES=none`, mode `rawtex` |
| Neverness to Everness | selon le `.usmap` | `.usmap` obligatoire ; ses DataTable ont une classe pour modèle de ligne, lues par le lecteur `NteDataTable` de l'outil |
| Duet Night Abyss | `GAME_UE4_28` | une clé ; mode `export` normal |
| Silver Palace | `GAME_UE5_4` | monter le dossier `SilverPalace` en récursif (`Content/Paks` et `Saved/PersistentDownloadDir/Paks`) ; 1 clé principale + 689 clés par GUID via `PAKS_KEYS` ; mode `export` normal, sans `.usmap` ; 801 735 fichiers montés |

## 3. Les modes

| Mode | Ce qu'il fait |
|---|---|
| `stats` | extensions et premiers dossiers sous `Content`, pour s'orienter |
| `list <filtre> <sortie>` | chemins qui contiennent le filtre ; la liste complète va dans `<sortie>/list.txt` |
| `export <filtre> <sortie>` | chaque texture en PNG, **à plat** (nom seul) : deux fichiers de même nom s'écrasent |
| `exportlist <plan.tsv> <sortie>` | PNG selon un plan « destination relative <TAB> chemin de l'asset » : c'est lui qui range |
| `rawtex <filtre> <sortie>` | décodage des pixels sans `.usmap` (BC7, DXT1, DXT5, BGRA8) |
| `json`, `jsonlist` | exports d'un asset sérialisés comme FModel les montre |
| `dump <filtre> <sortie>` | octets bruts (tables, Lua, `.data` maison) |
| `locres <langue>` | traductions d'une langue en JSON |
| `grep`, `urls` | chaînes dans les octets (ASCII et UTF-16) |
| `schema <type>` | champs d'une classe ou d'une énumération du `.usmap` |

## 4. La méthode : inventorier, choisir, ranger

1. `list SilverPalace/Content/` (ou le nom du projet) : l'inventaire complet dans `list.txt`.
2. Compter par dossier (un script de quelques lignes) et repérer ce qui a du sens. Les images
   utiles sont presque toujours sous `Content/UI/…/Atlas` ou `UIImg` : illustrations de tirage,
   bustes, têtes, icônes d'objets et d'ennemis, fonds plein écran, écrans de chargement,
   illustrations d'histoire. `ArtRes`, `Cha`, `VX` sont des textures de modèles 3D et
   d'effets : inutilisables telles quelles, on les laisse.
3. Relier les noms de fichier aux données du jeu : un nom comme `T_Character_Bust_1502` porte
   l'ID du personnage, la table des objets donne le chemin de l'icône de chaque objet. On
   construit alors un plan `exportlist` en français : `Personnages/Gratia/Buste`,
   `Objets/Cadeaux/<nom de l'objet>`.
   `scripts/silver_palace_assets_plan.py` est l'exemple complet : il écrit le plan entier et
   un plan restreint aux catégories qui ont du sens.
4. `exportlist` une fois pour tout le plan : un seul montage, quelques minutes pour 15 000
   textures.
5. Regarder un échantillon (planche `ffmpeg … hstack`) avant d'annoncer le résultat.

Ce qui intéresse un créateur de contenu ou un wiki : personnages, objets, ennemis, illustrations
d'histoire, fonds et écrans de chargement, documents (journaux, affiches). Les milliers de
morceaux d'interface (boutons, cadres, coins) sont du bruit : on les extrait à part si on les
demande.

## 5. Les tables et les textes

Selon le jeu :

- DataTable Unreal : mode `json`, avec `.usmap` si le jeu est sans version.
- `.locres` : mode `locres`.
- Formats maison : mode `dump`, puis un décodeur. Silver Palace range ses tables dans des
  `.data` : un schéma proto2 en texte en tête de fichier, puis un message `*_ARRAY`. Les champs
  de texte sont des identifiants vers `c_<langue>.data` et `c_scenario_chapterNNN_<langue>.data`.
  `scripts/silver_palace_tables.py` lit n'importe laquelle de ces tables par son propre schéma
  (noms de champs, commentaires en chinois) et résout les textes.

Quand un jeu livre ses correctifs en paquets successifs (`…_7_P`, `…_20_P`), le fichier du
correctif le plus haut remplace les autres : garder une seule version par fichier avant de
décoder.

## Pièges déjà rencontrés

- `DetexHelper.LoadDll()` ne suffit pas, il faut `Initialize(chemin)`. Sinon « Detex
  decompression failed: not initialized » sur une partie des textures seulement, ce qui égare.
- `LoadPackageObject<UTexture2D>(chemin.uasset)` échoue : passer par
  `provider.LoadPackage(chemin).GetExports().OfType<UTexture2D>()`.
- `rawtex` sur un jeu qui se lit normalement plante (accès mémoire, code 5) : essayer `export`
  d'abord, `rawtex` seulement sans `.usmap`.
- `export` à plat a déjà écrasé des fichiers homonymes : pour un vrai rangement, `exportlist`.
- Un caractère invisible (U+200B) traîne dans certains noms de fichiers du jeu : le retirer du
  chemin de destination.
- Un conteneur IoStore dont l'en-tête ne se lit pas (« ParserException: Invalid bool value », dans
  `FIoContainerHeaderSoftPackageReferences`) bloque `export` pour tous ses fichiers, quelle que
  soit la version du moteur. Les octets, eux, sortent par `dump` : `scripts/rawtex_dds.py` y
  trouve l'en-tête des pixels, enveloppe la plus grande mip dans un DDS et la décode avec Pillow
  (lancer `python` sans `-I` si Pillow est installé pour l'utilisateur). Vécu sur Silver Palace :
  les 78 illustrations d'histoire (`ScenarioDynamic`, DXT1 en 2560 × 1440).
- Les vidéos (`.usm` de CRI, Bink 2) ne passent ni par l'outil ni par ffmpeg.
- Un jeu à téléchargement progressif n'a sur le disque que ce que le joueur a déjà ouvert : une
  nouvelle sortie se récupère après l'avoir lancée en jeu.
- Pour convertir en WebP en gardant la transparence :
  `ffmpeg -c:v libwebp -quality 90 -compression_level 6 -pix_fmt yuva420p`.
