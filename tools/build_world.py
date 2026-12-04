#!/usr/bin/env python3
"""Gera os dados do mundo a partir de dados abertos da swisstopo (região de Zermatt / Matterhorn):
  assets/world/heights.z      relevo 3072² a 3 m/texel (uint16 em 0,1 m, delta por linha, bytes separados, zlib)
  assets/world/albedo.jpg     imagem aérea (swissIMAGE) 3072² a 3 m/px — usada como cor de base do solo
  assets/world/manifest.json  geometria do mundo, lago, marcos
Fonte dos dados: © swisstopo (swissALTI3D, swissIMAGE) — dados abertos, uso livre com indicação da fonte.
Pré-requisito: python3 tools/fetch_swiss.py 2614000 1087000 2626000 1099000"""
import numpy as np, glob, os, io, json, zlib, urllib.request, urllib.parse
from PIL import Image
from scipy import ndimage as ndi

E0, N0, SIZE, NPIX = 2616500, 1089000, 9216, 3072     # janela (LV95), lado em m, texels por lado
CELL = SIZE / NPIX                                    # 3 m
EC, NC = E0 + SIZE / 2, N0 + SIZE / 2                 # centro do mundo (origem x=z=0). x = E-EC ; z = NC-N (norte = -z)
OUT = "assets/world"; os.makedirs(OUT, exist_ok=True)
MATTERHORN = (2617048, 1091674); RIFFELSEE = (2625062, 1092474); RIFFELALP = (2621642, 1094420)

# 1) Mosaico 2 m → 3 m -----------------------------------------------------------------------------------
M2 = 2
tiles = {}
for p in glob.glob("data/raw/swissalti3d/*.tif"):
    e, n = map(int, os.path.basename(p)[:-4].split("-")); tiles[(e * 1000, n * 1000)] = p
W2 = SIZE // M2
dem = np.full((W2, W2), np.nan, np.float32)
for (e, n), p in tiles.items():
    x, y = (e - E0) // M2, (N0 + SIZE - (n + 1000)) // M2
    if x + 500 <= 0 or y + 500 <= 0 or x >= W2 or y >= W2: continue
    a = np.array(Image.open(p)); x0, y0 = max(x, 0), max(y, 0); x1, y1 = min(x + 500, W2), min(y + 500, W2)
    dem[y0:y1, x0:x1] = a[y0 - y:y1 - y, x0 - x:x1 - x]
miss = np.isnan(dem); print("sem dados: %.1f%%" % (100 * miss.mean()))
if miss.any():                                         # preenche (território italiano atrás do Matterhorn): vizinho mais próximo + suavização
    idx = ndi.distance_transform_edt(miss, return_distances=False, return_indices=True)
    fill = dem[tuple(idx)]; sm = ndi.gaussian_filter(fill, 25); dem = np.where(miss, sm, dem)
im = Image.fromarray(dem, mode="F").resize((NPIX, NPIX), Image.BILINEAR, reducing_gap=None)
H = np.array(im, np.float32)

# 2) Lago (Riffelsee): superfície de água é exatamente plana no DEM → escava um leito só ali -------------
def to_ij(e, n): return (N0 + SIZE - n) / CELL, (e - E0) / CELL
li, lj = to_ij(*RIFFELSEE)
r = int(150 / CELL); y0, x0 = int(li) - r, int(lj) - r
sub = H[y0:y0 + 2 * r, x0:x0 + 2 * r].copy()
c = sub[r - 3:r + 4, r - 3:r + 4]; level = float(np.median(c))
flat = np.abs(sub - level) < 0.08                       # água: plana ao centímetro
lab, nlab = ndi.label(flat)
cnt = ndi.sum(flat, lab, range(1, nlab + 1)); k = 1 + int(np.argmax(cnt))
lake = ndi.binary_dilation(lab == k, iterations=1)      # +1 texel de margem para cobrir o contorno
dist = ndi.distance_transform_edt(lake) * CELL
bed = level - (0.35 + 2.4 * np.sqrt(np.clip(dist / 12, 0, 1)))                      # ~2,7 m no centro
sub[lake] = bed[lake]
H[y0:y0 + 2 * r, x0:x0 + 2 * r] = sub
ys, xs = np.nonzero(lake); lcx = (xs.mean() + x0 + 0.5) * CELL - SIZE / 2; lcz = (ys.mean() + y0 + 0.5) * CELL - SIZE / 2
lr = float(np.max(np.hypot((xs + x0 + 0.5) * CELL - SIZE / 2 - lcx, (ys + y0 + 0.5) * CELL - SIZE / 2 - lcz)) + 6)
print("lago: nível %.2f m, centro x=%.0f z=%.0f, raio %.0f m, área %d m²" % (level, lcx, lcz, lr, lake.sum() * CELL * CELL))
np.save("/tmp/claude-0/s/192814807143/scratchpad/lake_mask.npy", lake)

# 3) Altura → uint16 (0,1 m), delta por linha, bytes separados, zlib --------------------------------------
OFF, SC = 1400.0, 10.0
q = np.clip(np.round((H - OFF) * SC), 0, 65535).astype(np.uint16)
d = q.copy(); d[:, 1:] = q[:, 1:] - q[:, :-1]
d = d.astype(np.uint16); b = np.concatenate([(d & 255).astype(np.uint8).ravel(), (d >> 8).astype(np.uint8).ravel()])
z = zlib.compress(b.tobytes(), 9); open(f"{OUT}/heights.z", "wb").write(z)
print("heights.z: %.2f MB (alturas %.0f–%.0f m)" % (len(z) / 1e6, H.min(), H.max()))

# 4) Imagem aérea ----------------------------------------------------------------------------------------
import sys
TILE = 3072  # m por requisição
big = Image.new("RGB", (NPIX, NPIX))
KEEP = "--keep-image" in sys.argv and os.path.exists(f"{OUT}/albedo.jpg")
for ty in range(0 if KEEP else 3):
    for tx in range(3):
        e0, n0 = E0 + tx * TILE, N0 + (2 - ty) * TILE
        q_ = urllib.parse.urlencode({"SERVICE": "WMS", "VERSION": "1.3.0", "REQUEST": "GetMap", "LAYERS": "ch.swisstopo.images-swissimage",
             "STYLES": "", "CRS": "EPSG:2056", "BBOX": f"{e0},{n0},{e0 + TILE},{n0 + TILE}", "WIDTH": 2048, "HEIGHT": 2048, "FORMAT": "image/jpeg"})
        raw = urllib.request.urlopen("https://wms.geo.admin.ch/?" + q_, timeout=120).read()
        t = Image.open(io.BytesIO(raw)).convert("RGB").resize((1024, 1024), Image.LANCZOS)
        big.paste(t, (tx * 1024, ty * 1024)); print("  imagem", tx, ty, flush=True)
if not KEEP: big.save(f"{OUT}/albedo.jpg", quality=84, optimize=True, progressive=False)
print("albedo.jpg: %.2f MB" % (os.path.getsize(f"{OUT}/albedo.jpg") / 1e6))

def local(e, n): return [round(e - EC, 1), round(NC - n, 1)]
man = {"source": "swisstopo swissALTI3D + swissIMAGE (dados abertos)", "world": SIZE, "n": NPIX, "heightOffset": OFF, "heightScale": SC,
       "lake": {"x": round(lcx, 1), "z": round(lcz, 1), "r": round(lr, 1), "level": round(level, 2)},
       "matterhorn": local(*MATTERHORN) + [4477.2], "riffelsee": local(*RIFFELSEE), "riffelalp": local(*RIFFELALP),
       "origin": {"E": EC, "N": NC}}
json.dump(man, open(f"{OUT}/manifest.json", "w"), indent=1, ensure_ascii=False); print(json.dumps(man))
