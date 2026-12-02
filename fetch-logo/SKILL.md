---
name: fetch-logo
description: Récupère le vrai logo ou le favicon d'un site web (apple-touch-icon, icône 192 px, favicon.ico) et l'enregistre dans le dossier d'icônes du projet, avec un repli sur Simple Icons quand le site ne donne rien. À utiliser dès qu'on ajoute une plateforme, un service ou un lien à une interface et qu'il lui faut son icône, qu'on parle de logo, de favicon, d'icône de site ou de « l'image du site », même si la demande ne dit que « mets le logo de X ».
---

# Récupérer le logo d'un site

**Entrée** : l'adresse du site (par exemple `https://www.crunchyroll.com`).
**Sortie** : un fichier image dans le dossier d'icônes du projet, nommé d'après le site
(`crunchyroll.png`). Le dossier est celui que le projet utilise déjà pour ses logos ; son
`AGENTS.md` ou son `CLAUDE.md` le nomme souvent (`icons/platforms/` dans une extension, par
exemple). En cas de doute, chercher où sont rangés les logos existants.

On prend toujours **le logo du site lui-même** : c'est le seul qui a ses vraies couleurs et son
dessin. Simple Icons ne donne qu'une silhouette d'une seule couleur ; il ne sert qu'en dernier
recours.

## 1. Lire les icônes déclarées par la page

Ouvrir le site dans un onglet à soi du MCP `brave` (`new_page` en arrière-plan, refermé à la
fin), puis :

```js
() => Array.from(document.querySelectorAll('link[rel*="icon"]'))
  .map(l => ({ rel: l.rel, href: l.href, sizes: l.sizes?.value, type: l.type }))
```

Choisir dans cet ordre : `apple-touch-icon`, icône 192 × 192, 96 × 96, 32 × 32, puis
`/favicon.ico`. Un SVG déclaré vaut mieux que tout le reste s'il est en couleur.

Pourquoi le navigateur et pas `curl` sur la page : beaucoup de sites déclarent leurs icônes en
JavaScript ou derrière Cloudflare ; le HTML brut n'en montre aucune.

## 2. Télécharger

```sh
curl -sL -A "Mozilla/5.0" -e "https://www.site.com/" "<url de l'icône>" -o "<dossier>/<nom>.png"
```

Si `curl` reçoit un 403 ou une page HTML à la place de l'image, la récupérer depuis la page
elle-même, qui a déjà passé la protection :

```js
async () => {
  const res = await fetch('<url de l\'icône>');
  const blob = await res.blob();
  return new Promise(r => {
    const reader = new FileReader();
    reader.onloadend = () => r(reader.result);
    reader.readAsDataURL(blob);
  });
}
```

Puis décoder le base64 (après la virgule du `data:`) et écrire le fichier, avec l'extension qui
correspond au type renvoyé (`image/png`, `image/x-icon`, `image/svg+xml`, `image/webp`).

## 3. Dernier recours : Simple Icons

Seulement si le site est injoignable ou n'a aucune icône exploitable.
[simple-icons-cdn](https://github.com/LitoMore/simple-icons-cdn) renvoie un SVG d'une seule
couleur, celle de la marque :

- `https://cdn.simpleicons.org/<slug>`, ou `https://cdn.simpleicons.org/<slug>/<couleur>` (hex
  sans `#`, ou mot-clé CSS) ;
- le slug est le nom de la marque en minuscules, sans espace ni ponctuation (`aliexpress`,
  `bluesky`, `x`) ; liste complète :
  https://github.com/simple-icons/simple-icons/blob/master/slugs.md ;
- seules les grandes marques y sont : un service de niche (vérificateur d'âge, petit site de
  streaming) n'y figure pas.

Un slug inconnu renvoie une page d'erreur au lieu d'un SVG : vérifier que le fichier commence
par `<svg`, sinon le supprimer.

## 4. Contrôler

- Le fichier est bien une image : en-tête `\x89PNG`, `<svg`, `RIFF…WEBP` ou `\0\0\1\0` (ICO).
  Une page HTML enregistrée en `.png` est l'erreur la plus fréquente.
- Sa taille : 32 px au moins, 128 px ou plus de préférence ; un favicon de 16 px est flou dès
  qu'on l'affiche à 36 px.
- Le regarder (lecture de l'image) : un logo blanc sur transparent disparaît sur un fond clair.

Dire à la fin : le nom du fichier, son format et ses dimensions, et la source (icône du site ou
Simple Icons).

## Pièges déjà rencontrés

- Le `favicon.ico` à la racine est souvent une vieille version du logo ; l'`apple-touch-icon`
  déclaré dans la page est en général le logo actuel.
- Un `.ico` peut contenir plusieurs tailles ; certains outils n'en lisent que la plus petite.
  Préférer un PNG quand le site en propose un.
- Les sites derrière Cloudflare refusent `curl` même avec un User-Agent de navigateur : passer
  directement par le `fetch` dans la page.
