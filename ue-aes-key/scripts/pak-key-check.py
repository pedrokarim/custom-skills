"""Lit le pied d'un .pak Unreal et, si on lui donne une clé, vérifie qu'elle ouvre l'index.

Sans clé : version du format, index chiffré ou non, GUID de la clé attendue
(tout à zéro = clé principale du jeu ; autre valeur = clé secondaire d'un DLC
ou d'un patch).

Avec clé : déchiffre le début de l'index (AES-256 ECB, comme le moteur) et
contrôle qu'il commence par le point de montage, une chaîne du genre
« ../../../ ». Une mauvaise clé donne du bruit.

Usage :
  python -I pak-key-check.py <fichier.pak>
  python -I pak-key-check.py <fichier.pak> 0x<64 chiffres hexa>
  python -I pak-key-check.py <fichier.pak> <clé en base64>
"""
import base64
import struct
import sys

sys.stdout.reconfigure(encoding="utf-8")

MAGIC = struct.pack("<I", 0x5A6F12E1)
TAIL = 1024  # le pied tient dans les derniers centaines d'octets


def parse_key(text: str) -> bytes:
    text = text.strip()
    if text.lower().startswith("0x"):
        key = bytes.fromhex(text[2:])
    else:
        try:
            key = bytes.fromhex(text)
        except ValueError:
            key = base64.b64decode(text)
    if len(key) != 32:
        sys.exit(f"clé de {len(key)} octets, il en faut 32 (AES-256)")
    return key


def read_footer(path: str) -> dict:
    with open(path, "rb") as f:
        f.seek(0, 2)
        size = f.tell()
        f.seek(max(0, size - TAIL))
        tail = f.read()
    pos = tail.rfind(MAGIC)
    if pos < 17:
        sys.exit("pied de .pak introuvable : format modifié par le jeu, ou pas un .pak")
    guid = tail[pos - 17:pos - 1]
    encrypted = tail[pos - 1]
    version, offset, index_size = struct.unpack_from("<iqq", tail, pos + 4)
    return {
        "size": size,
        "version": version,
        "guid": guid.hex(),
        "encrypted_index": bool(encrypted),
        "index_offset": offset,
        "index_size": index_size,
    }


def check_key(path: str, info: dict, key: bytes) -> bool:
    try:
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
    except ImportError:
        sys.exit("module cryptography absent : pip install cryptography (et lancer python sans -I)")

    with open(path, "rb") as f:
        f.seek(info["index_offset"])
        block = f.read(256)  # un point de montage peut dépasser 60 caractères
    decryptor = Cipher(algorithms.AES(key), modes.ECB()).decryptor()
    plain = decryptor.update(block) + decryptor.finalize()
    length = struct.unpack_from("<i", plain, 0)[0]
    if 0 < length <= 250:
        mount = plain[4:4 + length - 1]
        ok = mount.startswith(b"../") or mount.startswith(b"/")
    elif -30 <= length < 0:  # chaîne UTF-16
        mount = plain[4:4 + (-length - 1) * 2].decode("utf-16-le", "replace").encode()
        ok = mount.startswith(b"../") or mount.startswith(b"/")
    else:
        mount, ok = plain[:16], False
    print(f"point de montage lu : {mount!r}")
    return ok


def main(argv):
    path = argv[1]
    info = read_footer(path)
    for k, v in info.items():
        print(f"{k:16} {v}")
    sane = 0 < info["index_offset"] < info["size"] and info["index_offset"] + info["index_size"] <= info["size"]
    if not sane:
        print("index hors du fichier : le jeu a modifié le format du pied, un outil adapté est nécessaire")
        return
    if not info["encrypted_index"]:
        print("index en clair : FModel ou repak listent le contenu sans clé")
        return
    if len(argv) < 3:
        print("index chiffré : donner une clé candidate en second argument pour la tester")
        return
    ok = check_key(path, info, parse_key(argv[2]))
    print("CLÉ BONNE" if ok else "clé mauvaise pour ce fichier (ou format d'index modifié)")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv)
