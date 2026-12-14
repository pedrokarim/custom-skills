---
name: unreal-game-files
description: Lire les fichiers d'un jeu Unreal Engine installé pour trouver où il range un réglage (touches, AZERTY, graphismes, langue) et savoir s'il se modifie à la main. Couvre les dossiers Saved, l'Input.ini classique, les .pak et .utoc chiffrés, la clé AES (publiée par la communauté, extraite de l'exécutable, ou introuvable quand l'anti-triche chiffre le code), et les dumps communautaires de tables et de Lua décompilé, qui donnent la réponse sans clé. À utiliser dès qu'un jeu « ne supporte pas l'AZERTY », qu'on veut réaffecter des touches par fichier, modifier une config de jeu, qu'on parle de clé AES, FModel, repak, UModel, .pak, .utoc, datamining, ou de « récupérer les fichiers du jeu », même si la demande ne cite pas Unreal.
---

# Fichiers d'un jeu Unreal Engine

Le but est presque toujours concret : changer une touche, un réglage, lire un texte. La clé
AES et les `.pak` ne sont qu'un moyen. Avant de chercher la clé, chercher si quelqu'un a déjà
sorti les données : c'est ce qui a donné la réponse sur Silver Palace, en dix minutes.

## La règle de l'anti-triche

Beaucoup de jeux récents embarquent un anti-triche noyau (ACE dans
`Binaries\Win64\AntiCheatExpert`, EAC, BattlEye, Vanguard). Avec eux :

- Permis : lire les fichiers sur le disque, jeu fermé ou non (ini, json, `.pak`, l'exécutable
  lui-même) ; modifier les fichiers que le jeu écrit lui-même dans `Saved` (ini, json de réglages).
- Jamais : ouvrir le processus du jeu (lecture de mémoire, dump, injection, débogueur),
  modifier un `.pak`, un `.utoc` ou l'exécutable, lancer un outil qui simule des frappes. Le
  risque est le bannissement du compte.

Ce qui demande de toucher au processus se règle autrement : menu du jeu, dump communautaire.

## 1. Trouver le jeu et ses réglages

`Get-Process` donne un `Path` vide pour un jeu protégé. Passer par le registre :

```powershell
Get-ItemProperty HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*, `
  HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*, `
  HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\* |
  Where-Object DisplayName -match '<nom>' | Select-Object DisplayName, InstallLocation
```

Les réglages écrits par le jeu sont dans l'un de ces dossiers :

- `<installation>\<Projet>\Saved\Config\Windows` ou `WindowsClient` (`GameUserSettings.ini`,
  `Engine.ini`, parfois `Input.ini`) ;
- `%LOCALAPPDATA%\<Projet>\Saved\...` ;
- un dossier propre au jeu, souvent des JSON (`Saved\LocalCache\*.json` chez Silver Palace).

Les lire tous. Un réglage absent de ces fichiers n'a pas encore été changé, ou vit sur le
serveur du jeu.

## 2. L'Input.ini classique, et quand il ne sert à rien

Le procédé connu d'Unreal : créer `Saved\Config\WindowsClient\Input.ini` et y ajouter des
touches.

```ini
[/Script/Engine.InputSettings]
+AxisMappings=(AxisName="MoveForward",Scale=1.000000,Key=Z)
```

Il ne marche qu'à deux conditions :

1. le jeu utilise l'ancien système (`ActionMappings` / `AxisMappings`) ;
2. on connaît les noms exacts des actions. Un nom deviné est ignoré sans message.

Un jeu UE5 passe le plus souvent par l'Enhanced Input ou par un système maison, et un `.ini`
ne change alors rien. Pour le savoir, chercher les noms dans l'exécutable (quand il n'est pas
chiffré, voir l'étape 4) :

```bash
LC_ALL=C grep -aoE '[A-Za-z_]*(KeyMapping|KeyBinding|InputKey|MappableKey)[A-Za-z_]*' <jeu>-Shipping.exe | sort -u
```

Des noms maison (`PlayControlKeyMappingConfig`, `QueryKeyMappingConflict`, `SaveKeyMappings`)
annoncent un menu de réaffectation dans le jeu, et un stockage propre au jeu.

## 3. Chiffrement des .pak

```bash
LC_ALL=C grep -aoE '(Config/[A-Za-z]+\.ini|\.uasset|DefaultInput)' <fichier>.pak | head
```

Aucun chemin lisible : l'index est chiffré, il faut la clé AES 256 bits pour lister quoi que ce
soit. Des chemins lisibles : FModel ou `repak list` les ouvrent sans clé.

## 4. La clé AES

Dans cet ordre, en s'arrêtant dès qu'une étape donne la clé ou les données :

1. Une clé déjà publiée. Chercher « <jeu> AES key », « <jeu> FModel », « <jeu> dumper »,
   les dépôts de clés UE sur GitHub, les wikis de datamining du jeu. La recherche de code GitHub
   exige d'être connecté : passer par le navigateur de l'utilisateur (MCP `brave`). Un outil
   communautaire qui demande `--aes-key 0x...` sans la donner signifie que la clé circule
   ailleurs (Discord, wiki), pas qu'elle est publique.
2. L'extraction statique, seulement si le code de l'exécutable est en clair. Le vérifier
   d'abord :

   ```bash
   python -I scripts/pe-entropy.py "<installation>/.../Binaries/Win64/<jeu>-Shipping.exe"
   ```

   Section de code autour de 6 : la clé est dans le fichier, AESDumpster ou un outil équivalent
   la retrouve par motif. Section à 7,9 ou 8,0 (Silver Palace : 152 Mo à 8,00, chiffrés par
   ACE) : le code n'est déchiffré qu'en mémoire, aucune extraction sur le disque ne marchera.
   Le dire et passer à l'étape 5. Note : l'extraction statique n'a pas encore été éprouvée
   dans ce skill ; la compléter la première fois qu'elle sert.
3. La mémoire du jeu. C'est ainsi que la communauté obtient les clés des jeux protégés
   (dump du processus, puis `aes-finder` ou UEAESKeyFinder). Sous anti-triche, on ne le fait
   pas : voir la règle en tête.

Les jeux qui ont un format de `.pak` modifié demandent aussi un outil adapté (Silver Palace :
une version de repak modifiée pour son format).

## 5. Les dumps communautaires : la réponse sans la clé

Pour un jeu suivi par des dataminers, quelqu'un a souvent publié les tables décodées et les
scripts décompilés (Lua chez beaucoup de jeux chinois). Chercher « <jeu> data », « <jeu>
dumper », « <jeu> datamine » sur GitHub et les forges Gitea/Forgejo.

- Cloner dans un dossier à part (`git clone --depth 1`), ne rien y exécuter.
- Plusieurs dizaines de milliers de fichiers : chercher dans `lua/` et `tables/` séparément,
  sinon la recherche expire.
- Les chaînes sont souvent des tableaux d'octets UTF-8 ; `scripts/decode-table.py` les rend
  lisibles (`python -I decode-table.py tables/x.json ID 110000`).
- Un dump peut dater d'une bêta. Confirmer que les noms trouvés existent toujours dans
  l'exécutable actuel (étape 2) avant de conclure.

Ce qu'on y cherche : le nom des réglages, leur identifiant, leur valeur par défaut et surtout
**où ils sont enregistrés** (local ou serveur). Un réglage enregistré côté serveur se réécrit à
chaque connexion : le modifier dans le fichier local ne tient pas, seul le menu du jeu le change.

## Cas vécu : Silver Palace et l'AZERTY

- Réglages locaux (`GameUserSettings.ini`, `LocalCache\Common.json`) : aucune touche.
- `.pak` chiffrés, exécutable chiffré par ACE : pas de clé possible sans toucher au processus.
- Dump communautaire (tables + Lua) : les touches sont les réglages `110000` à `110045` de
  l'onglet Clavier des paramètres (`110000` MoveForward, défaut `W` ; `110002` MoveLeft, défaut
  `A` ; `110007` défaut `Q` ; `110040` défaut `Z`), type 3, `SaveLevel` 2 = serveur.
- Conclusion : réaffecter dans le menu Clavier du jeu ; le choix suit le compte. Un fichier
  modifié à la main serait écrasé par le serveur à la connexion suivante.

## Pièges déjà rencontrés

- Conclure « impossible » à l'étape 3 : le chiffrement des `.pak` n'empêche ni le menu du jeu ni
  la lecture d'un dump.
- Proposer de passer Windows en QWERTY (Win + Espace) : la disposition déborde sur les autres
  applications. Réaffecter les touches dans le jeu.
- `Get-Process ... .Path` vide sur un jeu protégé : passer par le registre (étape 1).
