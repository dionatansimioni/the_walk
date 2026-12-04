#!/usr/bin/env python3
"""Baixa os blocos do swissALTI3D (2 m) que cobrem uma janela em LV95 (EPSG:2056).
Fonte: Escritório Federal de Topografia swisstopo (dados abertos, uso livre com atribuição).
Uso: python3 tools/fetch_swiss.py E0 N0 E1 N1   (metros; ex.: 2615000 1088000 2626000 1098000)"""
import json, sys, os, urllib.request, concurrent.futures as cf

E0, N0, E1, N1 = map(int, sys.argv[1:5])
API = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items"
OUT = "data/raw/swissalti3d"; os.makedirs(OUT, exist_ok=True)

def lv95_to_wgs(e, n):  # fórmulas aproximadas oficiais da swisstopo (precisão ~1 m), só para montar a bbox
    y, x = (e - 2600000) / 1e6, (n - 1200000) / 1e6
    lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
    lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3
    return lon * 100 / 36, lat * 100 / 36

lo, la = zip(lv95_to_wgs(E0, N0), lv95_to_wgs(E1, N1), lv95_to_wgs(E0, N1), lv95_to_wgs(E1, N0))
bbox = f"{min(lo):.5f},{min(la):.5f},{max(lo):.5f},{max(la):.5f}"
url = f"{API}?bbox={bbox}&limit=100"
best = {}
while url:
    d = json.load(urllib.request.urlopen(url, timeout=60))
    for f in d["features"]:
        km = f["id"].split("_")[-1]                      # ex.: 2620-1093
        e, n = map(int, km.split("-"))
        if not (E0 // 1000 <= e < E1 // 1000 and N0 // 1000 <= n < N1 // 1000): continue
        a = [v for k, v in f["assets"].items() if k.endswith("_2_2056_5728.tif")]
        if a and (km not in best or f["id"] > best[km][0]): best[km] = (f["id"], a[0]["href"])
    url = next((l["href"] for l in d.get("links", []) if l["rel"] == "next"), None)
print(f"{len(best)} blocos de 1 km")

def get(item):
    km, (_, href) = item
    path = f"{OUT}/{km}.tif"
    if not os.path.exists(path) or os.path.getsize(path) < 1000:
        urllib.request.urlretrieve(href, path + ".part"); os.replace(path + ".part", path)
    return km
with cf.ThreadPoolExecutor(8) as ex:
    for i, km in enumerate(ex.map(get, best.items())): 
        if i % 20 == 0: print(" ", i, km, flush=True)
print("ok")
