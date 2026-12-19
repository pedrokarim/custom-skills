"""Lecture des tables .data de Silver Palace par leur schéma embarqué, et des textes par langue."""
import os, re, struct

# Dossier de travail : contient latest.tsv (clé <TAB> correctif <TAB> chemin relatif) et dump/.
ROOT = os.environ.get("SP_RESEARCH", ".").rstrip("/\\") + "/"
LATEST = {}
for line in open(ROOT + "latest.tsv", encoding="utf-8").read().splitlines():
    key, _, path = line.split("\t")
    LATEST[key] = ROOT + "dump/" + path

def varint(b, o):
    r = s = 0
    while True:
        c = b[o]; o += 1; r |= (c & 0x7F) << s; s += 7
        if c < 0x80: return r, o

def raw_fields(b):
    o, out = 0, []
    while o < len(b):
        k, o = varint(b, o); f, w = k >> 3, k & 7
        if w == 0: v, o = varint(b, o)
        elif w == 1: v = b[o:o+8]; o += 8
        elif w == 5: v = b[o:o+4]; o += 4
        elif w == 2: n, o = varint(b, o); v = b[o:o+n]; o += n
        else: raise ValueError(f"wire {w}")
        out.append((f, w, v))
    return out

FIELD_RE = re.compile(r"/\*\*\s*(.*?)\s*\*/\s*(optional|repeated|required)\s+(\w+)\s+(\w+)\s*=\s*(\d+)\s*(\[[^\]]*\])?;", re.S)
MSG_RE = re.compile(r"message\s+(\w+)\s*\{(.*?)\}(?=\s*message|\s*$)", re.S)

def parse_schema(text):
    msgs = {}
    for name, body in MSG_RE.findall(text):
        fields = {}
        for comment, label, typ, fname, num, _ in FIELD_RE.findall(body):
            fields[int(num)] = (fname, typ, label == "repeated", comment)
        for label, typ, fname, num in re.findall(r"(?<!\*/)\s(optional|repeated|required)\s+(\w+)\s+(\w+)\s*=\s*(\d+)", body):
            fields.setdefault(int(num), (fname, typ, label == "repeated", ""))
        msgs[name] = fields
    return msgs

def zigzag(v): return (v >> 1) ^ -(v & 1)

def scalar(typ, w, v):
    if typ in ("bytes", "string"):
        try: return v.decode("utf-8")
        except UnicodeDecodeError: return v.hex()
    if typ == "bool": return bool(v)
    if typ == "float": return round(struct.unpack("<f", v)[0], 4) if w == 5 else v
    if typ == "double": return struct.unpack("<d", v)[0] if w == 1 else v
    if typ in ("int32", "int64") and w == 0: return v - (1 << 64) if v >= 1 << 63 else v
    if typ in ("sint32", "sint64"): return zigzag(v)
    if typ in ("fixed32", "sfixed32") and w == 5: return struct.unpack("<I" if typ == "fixed32" else "<i", v)[0]
    if typ in ("fixed64", "sfixed64") and w == 1: return struct.unpack("<Q" if typ == "fixed64" else "<q", v)[0]
    return v

PACKABLE = {"uint32": "v", "uint64": "v", "int32": "v", "int64": "v", "bool": "v", "sint32": "v", "sint64": "v", "float": "f", "double": "d"}

def decode(msgs, mname, b):
    fields = msgs.get(mname, {})
    out = {}
    for f, w, v in raw_fields(b):
        name, typ, rep, _ = fields.get(f, (f"f{f}", "?", True, ""))
        if typ in msgs and w == 2:
            val = [decode(msgs, typ, v)]
        elif w == 2 and typ in PACKABLE:
            vals, o = [], 0
            if PACKABLE[typ] == "f": vals = [round(x, 4) for x in struct.unpack(f"<{len(v)//4}f", v)]
            elif PACKABLE[typ] == "d": vals = list(struct.unpack(f"<{len(v)//8}d", v))
            else:
                while o < len(v):
                    x, o = varint(v, o); vals.append(scalar(typ, 0, x))
            val = vals
        else:
            val = [scalar(typ, w, v)]
        if rep: out.setdefault(name, []).extend(val)
        else: out[name] = val[0]
    return out

_cache = {}
def table(name):
    """Renvoie (lignes, schéma) d'une table, par nom de fichier sans extension."""
    if name in _cache: return _cache[name]
    b = open(LATEST[name + ".data"], "rb").read()
    top = raw_fields(b)
    schema_text = next(v.decode("utf-8", "replace") for f, w, v in top if w == 2 and b"syntax" in v[:60])
    msgs = parse_schema(schema_text)
    arr_name = next(n for n in msgs if n.endswith("_ARRAY"))
    item_name = arr_name[:-6]
    rows = []
    for f, w, v in top:
        if w == 2 and b"syntax" not in v[:60]:
            try:
                cand = [decode(msgs, item_name, x[2]) for x in raw_fields(v) if x[0] == 1]
            except Exception:
                continue
            if len(cand) > len(rows): rows = cand
    _cache[name] = (rows, msgs[item_name])
    return _cache[name]

_texts = {}
def texts(lang):
    """Tous les textes d'une langue : table globale, démarrage et chapitres."""
    if lang in _texts: return _texts[lang]
    d = {}
    for key in sorted(LATEST):
        if re.fullmatch(rf"c_(startup_|scenario_chapter\d+_|scenario_|task_)?{lang}\.data", key):
            rows, _ = table(key[:-5])
            for r in rows:
                if "TransInfo" in r: d[r["ID"]] = r["TransInfo"]
    _texts[lang] = d
    return d

def tr(tid, lang="fr"):
    if not isinstance(tid, int) or tid == 0: return None
    return texts(lang).get(tid)
