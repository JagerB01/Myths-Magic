"""Hidden site markers: a structure carries one, and it reports itself to Frontier when a player first comes near.

Shared by BR (tools/patch-1.1.51.py), Myths and Magic and Habitations. mark(files, bp, ns, sites) edits an in-memory pack
{path: bytes}. sites = {structure id: (kind, name)}. Works on newly generated land only.
"""
import json, re, struct, zlib
from io import BytesIO
import numpy as np

AIR = {"minecraft:air", "minecraft:cave_air"}


def text(v): b = v.encode(); return struct.pack("<H", len(b)) + b
def field(kind, name): return bytes([kind]) + text(name)
def after(raw, kind, name): f = field(kind, name); return raw.index(f) + len(f)


def skip(s, tag):
    size = {1: 1, 2: 2, 3: 4, 4: 8, 5: 4, 6: 8}
    if tag in size: return s.read(size[tag])
    if tag == 8: return s.read(struct.unpack("<H", s.read(2))[0]).decode()
    if tag == 9:
        kind, n = struct.unpack("<BI", s.read(5)); return [skip(s, kind) for _ in range(n)]
    if tag == 10:
        out = {}
        while (k := s.read(1)[0]): name = skip(s, 8); out[name] = skip(s, k)
        return out
    if tag in (7, 11, 12): return s.read(struct.unpack("<I", s.read(4))[0] * {7: 1, 11: 4, 12: 8}[tag])
    raise ValueError(tag)


class Structure:
    def __init__(self, data):
        self.data, self.size = data, struct.unpack_from("<iii", data, after(data, 9, "size") + 5)
        self.packed = field(7, "structure") in data[:100]
        if self.packed:
            self.at = after(data, 7, "structure"); n, = struct.unpack_from("<I", data, self.at)
            self.end = self.at + 4 + n; self.raw = bytearray(zlib.decompress(data[self.at + 4:self.end]))
        else: self.raw = bytearray(data)
        raw, count = self.raw, int(np.prod(self.size))
        at = after(raw, 9, "block_indices"); kind, layers = struct.unpack_from("<BI", raw, at); at += 5
        assert kind in (9, 11) and 1 <= layers <= 2
        self.layers = []
        for _ in range(layers):
            if kind == 9: assert raw[at] == 3; at += 1
            assert struct.unpack_from("<I", raw, at)[0] == count
            self.layers.append((at + 4, np.frombuffer(bytes(raw[at + 4:at + 4 + count * 4]), "<i4").reshape(self.size))); at += 4 + count * 4
        self.pal_at = after(raw, 9, "block_palette"); kind, self.pal_n = struct.unpack_from("<BI", raw, self.pal_at); assert kind == 10
        s = BytesIO(bytes(raw)); s.seek(self.pal_at + 5); self.palette = [skip(s, 10) for _ in range(self.pal_n)]; self.pal_end = s.tell()

    def names(self): return [p["name"] for p in self.palette]

    def spot(self):
        """An air cell, indoors on a floor when there is one, nearest the middle and then the ground."""
        names, blocks = self.names(), self.layers[0][1]
        air = np.isin(blocks, [i for i, n in enumerate(names) if n in AIR])
        thin = {i for i, n in enumerate(names) if n in AIR or re.search("water|lava|jigsaw|structure_|leaves|grass|vine|fern|flower|carpet|torch|button", n)}
        solid = (blocks >= 0) & ~np.isin(blocks, list(thin))
        if len(self.layers) > 1: air &= self.layers[1][1] == -1
        floor = np.zeros_like(air); floor[:, 1:] = solid[:, :-1]
        roof = np.zeros_like(air); roof[:, :-1] = np.logical_or.accumulate(solid[:, ::-1], 1)[:, ::-1][:, 1:]
        # Templates saved without air: a cell the template leaves alone, or one walled in on every side (its block is lost, unseen).
        gap = (blocks < 0) | np.isin(blocks, [i for i, n in enumerate(names) if n == "minecraft:structure_void"])
        if len(self.layers) > 1: gap &= self.layers[1][1] == -1
        full = np.isin(blocks, [i for i, n in enumerate(names) if re.search("planks|_log$|_wood$|stone$|tuff$|dirt$|bricks$|concrete|terracotta$|obsidian$", n)])
        inside = np.zeros_like(full); c = slice(1, -1)
        if min(self.size) > 2: inside[c, c, c] = full[c, c, c] & solid[:-2, c, c] & solid[2:, c, c] & solid[c, :-2, c] & solid[c, 2:, c] & solid[c, c, :-2] & solid[c, c, 2:]
        elif self.size[1] == 2: inside[c, 0, c] = full[c, 0, c] & solid[:-2, 0, c] & solid[2:, 0, c] & solid[c, 1, c] & solid[c, 0, :-2] & solid[c, 0, 2:]
        mid = [(self.size[0] - 1) / 2, (self.size[2] - 1) / 2]
        for ok, reach in ((air & floor & roof, 99), (air & floor, 99), (air & roof, 99), (air, 99), (gap & floor & roof, 12), (gap & floor, 12), (inside, 99), (gap, 99)):
            cells = [tuple(int(v) for v in c) for c in np.argwhere(ok)]
            cells = [c for c in cells if abs(c[0] - mid[0]) + abs(c[2] - mid[1]) <= reach]
            for cell in sorted(cells, key=lambda c: (abs(c[0] - mid[0]) + abs(c[2] - mid[1]) + c[1] * .25, *c))[:200]:
                index = (cell[0] * self.size[1] + cell[1]) * self.size[2] + cell[2]
                if field(10, str(index)) not in self.raw[after(self.raw, 10, "block_position_data"):]: return cell
        raise ValueError("no room to stand a marker in")

    def place(self, pos, block, states):
        x, y, z = pos; sx, sy, sz = self.size; index = (x * sy + y) * sz + z; raw = self.raw
        meta = after(raw, 10, "block_position_data"); entry = field(10, str(index))
        assert entry not in raw[meta:], "cell already has data"
        entry += field(9, "tick_queue_data") + struct.pack("<BI", 10, 1) + field(3, "tick_delay") + struct.pack("<i", 60) + b"\0\0"
        new = field(8, "name") + text(block) + field(10, "states") + b"".join(field(3, k) + struct.pack("<i", v) for k, v in states.items()) + b"\0"
        new += field(3, "version") + self.palette[0]["version"] + b"\0"
        struct.pack_into("<i", raw, self.layers[0][0] + index * 4, self.pal_n); struct.pack_into("<I", raw, self.pal_at + 1, self.pal_n + 1)
        for at, extra in sorted(((meta, entry), (self.pal_end, new)), reverse=True): raw[at:at] = extra
        if not self.packed: return bytes(raw)
        z = zlib.compress(bytes(raw), 9); return self.data[:self.at] + struct.pack("<I", len(z)) + z + self.data[self.end:]


def loads(b): return json.loads(re.sub(r"(?m)^\s*//.*$|(?<=[,{}\[\]])\s*//.*$", "", b.decode("utf-8-sig")))


def block_json(ns, geometry, texture):
    return {"format_version": "1.21.100", "minecraft:block": {
        "description": {"identifier": f"{ns}:site_marker", "menu_category": {"category": "none", "is_hidden_in_commands": True},
                        "states": {f"{ns}:site_a": list(range(16)), f"{ns}:site_b": list(range(4))}},
        "components": {"minecraft:display_name": "Site Marker", "minecraft:destructible_by_explosion": False, "minecraft:destructible_by_mining": False,
                       "minecraft:geometry": geometry, "minecraft:material_instances": {"*": {"texture": texture, "render_method": "alpha_test", "ambient_occlusion": False, "face_dimming": False}},
                       "minecraft:tick": {"interval_range": [80, 120], "looping": True}, "minecraft:light_dampening": 0, "minecraft:collision_box": False,
                       "minecraft:selection_box": False, f"{ns}:report_site": {}}}}


def script(ns, table, names=("system", "BlockTypes")):
    system, types = names
    return f"""/* Site markers: a structure's hidden marker reports it to Frontier when a player first comes within 48 blocks.
   Frontier removes the marker once the site is saved, so each one is reported once. */
const SITE_KINDS = {json.dumps(table)};
{system}.beforeEvents.startup.subscribe(({{ blockComponentRegistry }}) => {{
  blockComponentRegistry.registerCustomComponent("{ns}:report_site", {{
    onTick({{ block }}) {{
      const {{ dimension, location: {{ x, y, z }}, permutation }} = block;
      const site = SITE_KINDS[permutation.getState("{ns}:site_a") + 16 * permutation.getState("{ns}:site_b")];
      if (!site || !{types}.get("jagsby_frontier:village_charter")) return;
      // Tall places can be seen from far below, but a dungeon should not show from high above it.
      const near = dimension.getPlayers().some(({{ location: p }}) => Math.hypot(p.x - x, p.z - z) <= 48 && p.y - y <= 48);
      if (near) {system}.sendScriptEvent("jagsby_frontier:site", JSON.stringify({{ x, y, z, d: dimension.id, k: site[0], n: site[1] }}));
    }}
  }});
}});
"""


def mark(files, bp, ns, sites, pieces=None):
    """Returns the kind table for script(). files is changed in place. pieces = {pool id: (kind, name)} for structures whose first piece is only a jigsaw."""
    pieces = pieces or {}
    pools, jigsaws = {}, {}
    for path in files:
        if path.startswith(bp + "worldgen/") and path.endswith(".json"):
            d = loads(files[path])
            if t := d.get("minecraft:template_pool"): pools[t["description"]["identifier"]] = (path, d)
            if j := d.get("minecraft:jigsaw"): jigsaws[j["description"]["identifier"]] = (path, d)
    table = sorted({*sites.values(), *pieces.values()}); assert len(table) <= 64
    users = {}
    for sid, (_, d) in jigsaws.items(): users.setdefault(d["minecraft:jigsaw"]["start_pool"], set()).add(sid)
    where = {}  # template -> pools naming it
    for pid, (_, d) in pools.items():
        for e in d["minecraft:template_pool"]["elements"]:
            if loc := e["element"].get("location"): where.setdefault(loc, set()).add(pid)
    wanted, changed, report = dict(pieces), set(), []
    for sid, site in sites.items():
        path, d = jigsaws[f"{ns}:{sid}"]; pid = d["minecraft:jigsaw"]["start_pool"]
        if {sites.get(u.split(":")[1]) for u in users[pid]} != {site}:
            copy = json.loads(json.dumps(pools[pid][1])); new = f"{ns}:site_start_{sid}"
            copy["minecraft:template_pool"]["description"]["identifier"] = new
            pools[new] = (f"{bp}worldgen/template_pools/site_start_{sid}.json", copy); d["minecraft:jigsaw"]["start_pool"] = new
            files[path] = json.dumps(d, indent=2).encode(); pid = new; changed.add(new)
        wanted[pid] = site
    for pid, site in wanted.items():
        path, d = pools[pid]
        for e in d["minecraft:template_pool"]["elements"]:
            loc = e["element"].get("location")
            if not loc: continue
            others = {wanted.get(p) for p in where[loc]}
            target = loc if others == {site} else f"{loc}_site{table.index(site)}"
            out = f"{bp}structures/{target}.mcstructure"
            if (out, site) not in report:
                s = Structure(files[f"{bp}structures/{loc}.mcstructure"]); n = table.index(site); spot = s.spot()
                files[out] = s.place(spot, f"{ns}:site_marker", {f"{ns}:site_a": n % 16, f"{ns}:site_b": n // 16}); report.append((out, site))
                print(f"  {site[1]:22} {target} {s.size} at {spot}")
            if target != loc: e["element"]["location"] = target; changed.add(pid)
    for pid in changed: files[pools[pid][0]] = json.dumps(pools[pid][1], indent=2).encode()
    return [list(t) for t in table]
