"""Affiche les lignes d'une table JSON issue d'un dump de jeu, chaînes décodées.

Les dumpers écrivent souvent les chaînes en tableaux d'octets UTF-8
([77, 111, 118, 101] pour "Move"). Ce script les rend lisibles et peut filtrer
sur une valeur de champ.

Usage :
  python -I decode-table.py <table.json>
  python -I decode-table.py <table.json> ID 110000 110001
"""
import json
import sys

sys.stdout.reconfigure(encoding="utf-8")


def decode(value):
    if isinstance(value, list) and value and all(isinstance(x, int) and 0 <= x < 256 for x in value):
        try:
            return bytes(value).decode("utf-8")
        except UnicodeDecodeError:
            return value
    if isinstance(value, list):
        return [decode(v) for v in value]
    return value


def main(argv):
    rows = json.load(open(argv[1], encoding="utf-8"))
    if isinstance(rows, dict):
        rows = list(rows.values())
    field = argv[2] if len(argv) > 2 else None
    wanted = set(argv[3:])
    for row in rows:
        if field and str(row.get(field)) not in wanted:
            continue
        print({k: decode(v) for k, v in row.items()})


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv)
