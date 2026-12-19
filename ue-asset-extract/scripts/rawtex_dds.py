"""Décode une texture Unreal brute (octets sortis par le mode « dump ») en PNG, sans CUE4Parse.

Sert quand CUE4Parse ne lit pas l'en-tête du conteneur : on cherche l'en-tête des pixels
(largeur, hauteur, « PF_… »), on prend la plus grande mip, on l'enveloppe dans un DDS et Pillow décode.
Usage : python rawtex_dds.py <fichier ou dossier> <dossier de sortie>
"""
import sys, os, struct, re, io
from PIL import Image

FOURCC = {"PF_DXT1": b"DXT1", "PF_DXT5": b"DXT5", "PF_BC7": b"DX10", "PF_BC5": b"ATI2", "PF_BC4": b"ATI1"}
BPP = {"PF_DXT1": 0.5, "PF_DXT5": 1, "PF_BC7": 1, "PF_BC5": 1, "PF_BC4": 0.5, "PF_B8G8R8A8": 4}

def find_header(b):
    for m in re.finditer(rb"PF_[A-Z0-9_]+\x00", b):
        a = m.start()
        if a < 16: continue
        length = struct.unpack_from("<i", b, a - 4)[0]
        w, h = struct.unpack_from("<ii", b, a - 16)
        if length == len(m.group()) and 0 < w <= 16384 and 0 < h <= 16384:
            return a, m.group()[:-1].decode(), w, h
    return None

def dds(fmt, w, h, data):
    flags = 0x1 | 0x2 | 0x4 | 0x1000 | 0x80000
    pf = struct.pack("<II4sIIIII", 32, 0x4, FOURCC[fmt], 0, 0, 0, 0, 0)
    head = b"DDS " + struct.pack("<IIIIIII", 124, flags, h, w, len(data), 0, 1) + b"\0" * 44 + pf + struct.pack("<IIIII", 0x1000, 0, 0, 0, 0)
    if fmt == "PF_BC7":
        head += struct.pack("<IIIII", 98, 3, 0, 1, 0)   # DXGI_FORMAT_BC7_UNORM
    return head + data

def decode(path):
    b = open(path, "rb").read()
    hit = find_header(b)
    if not hit: return None, "pas d'en-tête de pixels"
    at, fmt, w, h = hit
    if fmt not in BPP: return None, f"format {fmt}"
    size = int(max(w, 4) * max(h, 4) * BPP[fmt]) if fmt != "PF_B8G8R8A8" else w * h * 4
    end = b.find(struct.pack("<iii", w, h, 1), at)
    if end < 0 or end - size < at: return None, "pixels hors du fichier"
    data = b[end - size:end]
    if fmt == "PF_B8G8R8A8":
        return Image.frombytes("RGBA", (w, h), data, "raw", "BGRA"), fmt
    return Image.open(io.BytesIO(dds(fmt, w, h, data))), fmt

if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    files = [src] if os.path.isfile(src) else [os.path.join(r, f) for r, _, fs in os.walk(src) for f in fs]
    os.makedirs(out, exist_ok=True)
    ok = 0
    for f in files:
        try:
            img, info = decode(f)
        except Exception as e:
            img, info = None, repr(e)
        name = os.path.basename(f).rsplit(".", 1)[0].split("_Atlas_")[-1]
        if img is None: print("ECHEC", name, info); continue
        img.save(os.path.join(out, name + ".png")); ok += 1
        print("ok", name, img.size, info)
    print("decodes", ok, "sur", len(files))
