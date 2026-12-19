"""Exemple de rangement (Silver Palace) : construit la liste d'export des images (TSV « destination <TAB> chemin de l'asset ») avec un classement lisible."""
import sys, os, re, collections
sys.path.insert(0, os.path.dirname(__file__))
sys.stdout.reconfigure(encoding="utf-8")
import silver_palace_tables as T

# Dossier de travail (SP_RESEARCH) : list.txt produit par « list SilverPalace/Content/ ».
ROOT = os.environ.get("SP_RESEARCH", ".").rstrip("/\\") + "/"
LIST = ROOT + "assets-probe/all/list.txt"

def t(tid):
    v = T.tr(tid)
    if v is None: return None
    v = re.sub(r"<[^>]*>", "", v)
    return re.sub(r'[\\/:*?"<>|#^\[\]]', "", v).strip()

chars = {}
for c in T.table("c_characterclienttable")[0]:
    name = t(c.get("Name"))
    if not name or "TextMask" in (T.tr(c.get("Name")) or ""): name = t(c.get("Title"))
    if name and c["ID"] >= 1000: chars.setdefault(c["ID"], name)
chars.setdefault(1501, "Cendrillon")

items = T.table("c_itemuitable")[0]
ptype = {r["ID"]: r for r in T.table("p_itemtable")[0]}
types = {r["ID"]: t(r.get("Desc")) for r in T.table("p_itemtypetable")[0]}
icon_name = {}
for it in items:
    name = t(it.get("Name"))
    icon = (it.get("Icon") or "").split(".")[0].rsplit("/", 1)[-1]
    if name and icon and icon not in icon_name:
        icon_name[icon] = (types.get(ptype.get(it["ID"], {}).get("ShowType")) or "Autres", name)

ICON_GROUPS = {
    "Objets": ["Item_L", "Item_Furniture", "Item_Food", "Item_Socia", "Commodity", "ShopItemIcon", "Gem", "BuffShopItem_Icon", "ItemBg", "SilverCreature", "Constellation"],
    "Ennemis": ["Enemy", "EnemyBust"],
    "Carte et navigation": ["BigMap", "Navigation", "Navigation_Hud", "Navigation_Task_Hud", "MIniMap", "Map_RealtySystem", "RegionalExploration", "POITask", "Weather", "Vehicle", "HorseRace"],
    "Enquête": ["ClueBoardNew", "WantedPoster", "NewsPaper", "HuntBillboard", "DetectiveGuide", "DetectiveGuideUI", "CompendiumUI"],
    "Fonds/Écrans de chargement": ["Loading"],
    "Titres et succès": ["Title", "Achievement", "ProfileBg"],
    "Mini-jeux": ["Balatro", "Rogue", "AbyssEntrance", "Photo"],
    "Tutoriels": ["BeginnerSteer_image", "GuideTips"],
}
SPRITE_GROUPS = {"Scenario": "Histoire (illustrations)/Scènes", "LetterUI": "Enquête/Lettres", "NewsPaper": "Enquête/Journaux",
                 "MainMenu": "Fonds/Menu principal", "MainModule_LoginV1": "Fonds/Connexion", "GachaUI": "Bannières de tirage",
                 "Announcement": "Annonces", "CharacterSkin": "Personnages/_Tenues", "CharacterAcquisition": "Personnages/_Obtention"}
group_of = {sub: g for g, subs in ICON_GROUPS.items() for sub in subs}

LABELS = {"CharacterAvatar": "Avatar", "CharacterBust": "Buste", "CharacterBust_HUD": "Buste HUD", "CharacterHead": "Tête",
          "GachaResultCharacter": "Illustration", "GachaResultCharacter_New": "Vignette de tirage", "GachaResultCharacter_illustration": "Illustration",
          "TransparentIllustration": "Illustration détourée", "SkinDisplayIcon": "Tenue"}

def safe(s): return re.sub(r'[\\/:*?"<>|]', "", s).strip()[:100]

rows, stats, used = [], collections.Counter(), set()
for line in open(LIST, encoding="utf-8"):
    path = line.strip()
    if not path.endswith(".uasset"): continue
    m = re.search(r"/Content/UI/(Common|PC)/Atlas/(.*)\.uasset$", path)
    if not m: continue
    rel = m.group(2).replace("\u200b", "")
    parts = rel.split("/")
    base = parts[-1]
    dest = None
    if parts[0] == "Icon" and parts[1] in ("Character", "Team"):
        cid = re.search(r"_(\d{4,5})(?:_|$)", base)
        sub = "/".join(parts[2:-1]) or parts[1]
        if cid and int(cid.group(1)) in chars:
            dest = f"Personnages/{safe(chars[int(cid.group(1))])}/{LABELS.get(sub, safe(sub.replace('/', ' - ')))} - {base}"
        elif cid and int(cid.group(1)) // 10 in chars:
            dest = f"Personnages/{safe(chars[int(cid.group(1)) // 10])}/{safe(sub.replace('/', ' - '))} - {base}"
        else:
            dest = f"Personnages/_Commun/{'/'.join(parts[2:])}"
    elif parts[0] == "Icon" and base in icon_name:
        typ, name = icon_name[base]
        dest = f"Objets/{safe(typ)}/{safe(name)} ({base})"
    elif parts[0] == "Icon":
        g = group_of.get(parts[1], "Interface/Icônes")
        dest = f"{g}/{'/'.join(parts[1:])}" if g.startswith("Interface") else f"{g}/{'/'.join(parts[1:])}"
    elif parts[0] == "ScenarioDynamic":
        dest = f"Histoire (illustrations)/{'/'.join(parts[1:])}"
    elif parts[0] == "FullscreenBg":
        dest = f"Fonds/Plein écran/{'/'.join(parts[1:])}"
    elif parts[0] == "Sprites" and len(parts) > 2 and parts[2] in SPRITE_GROUPS:
        sub = parts[2]
        if sub == "Announcement" and len(parts) > 4 and parts[3] not in ("FR", "EN", "Resources"): continue
        if sub == "GachaUI" and parts[3] == "Common": continue
        dest = f"{SPRITE_GROUPS[sub]}/{'/'.join(parts[3:])}"
    elif parts[0] == "Sprites":
        dest = f"Interface/{'/'.join(parts[1:])}"
    else:
        dest = f"Interface/{rel}"
    key = dest.lower()
    if key in used: dest = dest + "_" + str(len(used))
    used.add(dest.lower())
    rows.append(f"{dest}\t{path}")
    stats[dest.split("/")[0]] += 1
    if "Atlas/Sprites/" in path and dest.startswith("Interface"): pass
KEEP = ("Personnages", "Objets", "Ennemis", "Histoire (illustrations)", "Fonds", "Bannières de tirage", "Annonces", "Enquête", "Titres et succès")
curated = [r for r in rows if r.split("/")[0] in KEEP]
open(ROOT + "assets-probe/export-plan.tsv", "w", encoding="utf-8").write("\n".join(rows))
open(ROOT + "assets-probe/export-plan-curated.tsv", "w", encoding="utf-8").write("\n".join(curated))
print("retenues", len(curated), collections.Counter(r.split("/")[0] for r in curated))
print(len(rows), dict(stats))
