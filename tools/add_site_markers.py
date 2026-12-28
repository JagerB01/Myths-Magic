"""Give Myths and Magic's structures a hidden marker that reports them to Jagsby's Frontier (see site_markers.py).

Already applied in 1.0.49. Run it only on structures that have no marker yet: python3 tools/add_site_markers.py
"""
import json
from pathlib import Path
import site_markers

ROOT = Path(__file__).resolve().parent.parent
SITES = {
    "abandoned_graves": ("abandoned_graves", "Abandoned Graves"), "altercult_lair": ("altercult_lair", "Altercult Lair"), "arid_remnants": ("arid_remnants", "Arid Remnants"),
    "coven_ruins": ("coven_ruins", "Coven Ruins"), "guardian_lookout": ("guardian_lookout", "Guardian Lookout"), "polar_dungeon": ("polar_dungeon", "Polar Dungeon"),
    "sanctuary": ("sanctuary", "Sanctuary"), "sparkling_geode": ("sparkling_geode", "Sparkling Geode"), "sparkling_tower": ("sparkling_tower", "Sparkling Tower"),
    "tower_ruin": ("tower_ruin", "Tower Ruin"), "badlands_treasure_pile": ("scrubel_treasure_pile", "Scrubel Treasure Pile"), "desert_treasure_pile": ("scrubel_treasure_pile", "Scrubel Treasure Pile"),
}

bp = ROOT / "BP"
files = {p.relative_to(ROOT).as_posix(): p.read_bytes() for d in ("worldgen", "structures") for p in (bp / d).rglob("*") if p.is_file()}
before = dict(files)
table = site_markers.mark(files, "BP/", "mm", SITES)
files["BP/blocks/site_marker.json"] = json.dumps(site_markers.block_json("mm", "geometry.mm.site_marker", "mm:site_marker"), indent=2).encode()
files["BP/scripts/misc/siteMarkers.js"] = ('import { system, BlockTypes } from "@minecraft/server";\n' + site_markers.script("mm", table)).encode()
for path, data in files.items():
    if before.get(path) != data:
        (ROOT / path).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / path).write_bytes(data)
