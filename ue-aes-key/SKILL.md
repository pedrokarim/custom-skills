---
name: ue-aes-key
description: Trouver et vérifier la clé AES qui ouvre les .pak chiffrés d'un jeu Unreal Engine, pour les lire avec FModel, repak ou UModel. Lit le pied d'un .pak (version, index chiffré ou non, GUID de la clé attendue), cherche une clé publiée, dit quand l'extraction depuis l'exécutable peut marcher et quand l'anti-triche la rend impossible, et teste une clé candidate sur le fichier. À utiliser dès qu'on parle de clé AES, de .pak ou .utoc chiffrés, d'AESDumpster, d'aes-finder, d'UEAESKeyFinder, de FModel qui réclame une clé, ou qu'on veut « récupérer la clé » ou « ouvrir les fichiers » d'un jeu, même si Unreal n'est pas cité.
---

# Clé AES d'un jeu Unreal Engine

Un jeu UE chiffre ses `.pak` (et ses `.utoc`) en AES-256. La clé est compilée dans
l'exécutable. Elle sert à lire les données du jeu, jamais à les modifier : un `.pak` modifié
sur un jeu en ligne mène au bannissement.

Avant de chercher la clé, se demander si on en a besoin. Pour un réglage ou une table, un dump
communautaire suffit souvent (skill `unreal-game-files`, étape 5).

## 1. Lire le pied du .pak

```bash
python scripts/pak-key-check.py "<jeu>/Content/Paks/<fichier>.pak"
```

Le script donne :

- `version` : 11 pour UE 5.x, 8 à 9 pour UE 4.2x ;
- `encrypted_index` : `False`, FModel ou `repak list` ouvrent le fichier sans clé ;
- `guid` : tout à zéro pour la clé principale du jeu ; une autre valeur désigne une clé
  secondaire (DLC, patch téléchargé), qu'il faudra aussi trouver.

« Pied de .pak introuvable » ou « index hors du fichier » : le jeu a modifié le format. Il
faut un outil adapté à ce jeu (Silver Palace a sa version de repak).

## 2. Chercher une clé publiée

C'est la voie la plus courte, et la seule possible quand l'exécutable est protégé.

- « <jeu> AES key », « <jeu> FModel », « <jeu> dumper », « <jeu> datamine ».
- Les dépôts GitHub qui recensent les clés UE par jeu et par version.
- Les wikis et Discords de datamining du jeu. La recherche de code GitHub exige d'être
  connecté : passer par le navigateur de l'utilisateur (MCP `brave`), et le dire s'il est coupé.

Un outil communautaire qui prend `--aes-key 0x...` sans la donner ne prouve pas que la clé est
publique ; elle circule ailleurs. La clé change parfois avec les mises à jour : vérifier la
version du jeu.

## 3. Extraire la clé de l'exécutable

Possible seulement si le code de l'exécutable est en clair sur le disque. Le vérifier :

```bash
python -I ../unreal-game-files/scripts/pe-entropy.py "<jeu>/Binaries/Win64/<jeu>-Win64-Shipping.exe"
```

- Section de code vers 6 : la clé est dans le fichier. AESDumpster (ou un outil du même genre)
  la retrouve par le motif de la fonction qui l'écrit, huit mots de 32 bits à la suite. Il
  sort souvent plusieurs candidates : les tester toutes à l'étape 4.
- Section de code à 7,9 ou 8,0 : le code est chiffré par une protection (ACE, Denuvo, un
  packer) et n'est déchiffré qu'en mémoire. Aucune extraction sur le disque ne marchera.

Cas Silver Palace : section de code de 152 Mo à 8,00, chiffrée par ACE. Aucune clé n'a pu en
sortir. Le dépôt GitHub `formagGinoo/silverpalace-keys` les a publiées ensuite (étape 2) :
la clé principale et près de 700 clés secondaires, rangées par GUID, pour le jeu global et le
jeu chinois.

## 4. Tester une clé candidate

```bash
python scripts/pak-key-check.py "<fichier>.pak" 0x<64 chiffres hexa>
python scripts/pak-key-check.py "<fichier>.pak" <clé en base64>
```

Le script déchiffre le début de l'index (AES-256 ECB, comme le moteur) et cherche le point de
montage (`../../../`). « CLÉ BONNE » : FModel, repak ou UModel ouvriront le fichier avec cette
clé. Il faut le module `cryptography` : lancer `python` sans `-I` si le module est installé
dans le profil de l'utilisateur.

Une clé juste pour un fichier et pas pour un autre : regarder le `guid` de l'autre, c'est une
clé secondaire.

Le script affiche le GUID dans l'ordre des octets du fichier. Les listes de clés (format FModel)
l'écrivent en quatre entiers de 32 bits : inverser les octets de chaque groupe de 8 chiffres
hexa avant de chercher (`727C2FF4…` dans le fichier devient `F42F7C72…` dans la liste).

Les fichiers compressés en Oodle demandent `oo2core_9_win64.dll`, livrée avec repak et FModel ;
on l'appelle par `ctypes` (`OodleLZ_Decompress`).

## Limite : la mémoire du jeu

La communauté obtient les clés des jeux protégés en vidant la mémoire du jeu en marche, puis en
y cherchant la clé (`aes-finder`, UEAESKeyFinder). Sous un anti-triche noyau (ACE, EAC,
BattlEye, Vanguard), ouvrir le processus du jeu est détecté et coûte le compte. Ce skill
s'arrête là : clé publiée ou dump communautaire.

## État des essais

- `pak-key-check.py` : pied lu sur les `.pak` de Silver Palace (version 11, index chiffré,
  GUID nul) ; clé fausse rejetée ; clé juste reconnue, en hexa et en base64, sur un `.pak`
  fabriqué pour le test.
- L'extraction par AESDumpster n'a pas encore servie ici : compléter cette section la première
  fois, avec la commande exacte et les pièges.
