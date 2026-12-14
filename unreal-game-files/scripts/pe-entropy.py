"""Entropie de chaque section d'un exécutable Windows (PE).

Une section de code à 7,9 ou 8,0 est chiffrée ou compressée (protection d'un
anti-triche, packer) : rien d'utile ne s'en extrait sur le disque, ni clé AES,
ni chaînes. Un code normal tourne autour de 6 à 6,5.

Usage : python -I pe-entropy.py <chemin.exe>
"""
import collections
import math
import struct
import sys

sys.stdout.reconfigure(encoding="utf-8")

SAMPLE = 8 * 1024 * 1024  # 8 Mo par section suffisent pour l'estimation


def main(path: str) -> None:
    with open(path, "rb") as f:
        header = f.read(4096)
        pe = struct.unpack_from("<I", header, 0x3C)[0]
        if header[pe:pe + 4] != b"PE\0\0":
            sys.exit("pas un fichier PE")
        section_count = struct.unpack_from("<H", header, pe + 6)[0]
        optional_size = struct.unpack_from("<H", header, pe + 20)[0]
        table = pe + 24 + optional_size
        for i in range(section_count):
            name, virt_size, va, raw_size, raw_ptr = struct.unpack_from(
                "<8sIIII", header, table + i * 40
            )
            f.seek(raw_ptr)
            chunk = f.read(min(raw_size, SAMPLE))
            counts = collections.Counter(chunk)
            n = len(chunk) or 1
            entropy = -sum(c / n * math.log2(c / n) for c in counts.values())
            label = name.rstrip(b"\0").decode("ascii", "replace")
            flag = "  <- chiffrée ou compressée" if entropy > 7.8 and raw_size > 1 << 20 else ""
            print(f"{label:8} va={va:#010x} raw={raw_size:>11} entropie={entropy:.2f}{flag}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
