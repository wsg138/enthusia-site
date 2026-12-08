"""Add Java 26.x Market icons from verified official client archives. Requires Pillow."""
import argparse
from functools import lru_cache
import hashlib
from io import BytesIO
import json
from math import ceil, cos, floor, radians, sin
from pathlib import Path
from zipfile import ZipFile

from PIL import Image


ROOT = Path(__file__).resolve().parents[1] / "public/assets/market/minecraft"
PREFIX = "assets/minecraft/"
SIZE = 64
BASE_SHA1 = "ba2df812c2d12e0219c489c4cd9a5e1f0760f5bd"
CURRENT_SHA1 = "4c2bf9e253762186ec9d85a4583ace96caa2a82e"


def item_ids(jar):
    return {Path(name).stem for name in jar.namelist()
            if name.startswith(PREFIX + "items/") and name.endswith(".json")}


def digest(path, algorithm):
    with path.open("rb") as source:
        return hashlib.file_digest(source, algorithm).hexdigest()


def rotate(point, axis, angle):
    result = list(point)
    a, b = (axis + 1) % 3, (axis + 2) % 3
    c, s = cos(radians(angle)), sin(radians(angle))
    result[a], result[b] = point[a] * c - point[b] * s, point[a] * s + point[b] * c
    return result


def face_geometry(direction, low, high):
    x, y, z = low
    X, Y, Z = high
    geometry = {
        "north": ([(X,Y,z),(x,Y,z),(x,y,z),(X,y,z)], [16-X,16-Y,16-x,16-y]),
        "south": ([(x,Y,Z),(X,Y,Z),(X,y,Z),(x,y,Z)], [x,16-Y,X,16-y]),
        "west": ([(x,Y,z),(x,Y,Z),(x,y,Z),(x,y,z)], [z,16-Y,Z,16-y]),
        "east": ([(X,Y,Z),(X,Y,z),(X,y,z),(X,y,Z)], [16-Z,16-Y,16-z,16-y]),
        "up": ([(x,Y,z),(X,Y,z),(X,Y,Z),(x,Y,Z)], [x,z,X,Z]),
        "down": ([(x,y,Z),(X,y,Z),(X,y,z),(x,y,z)], [x,16-Z,X,16-z]),
    }
    return geometry[direction]


def element_point(point, rotation):
    if not rotation:
        return point
    axis = "xyz".index(rotation["axis"])
    origin, angle = rotation["origin"], rotation["angle"]
    shifted = rotate([p - o for p, o in zip(point, origin)], axis, angle)
    scale = 1 / cos(radians(angle)) if rotation.get("rescale") else 1
    return [p * (scale if i != axis else 1) + origin[i] for i, p in enumerate(shifted)]


def paint_face(output, depth, points, texture, uv, shade):
    (x,y,z), p, _, q = points
    ax, ay, az = [v - u for u, v in zip(points[0], p)]
    bx, by, bz = [v - u for u, v in zip(points[0], q)]
    determinant = ax * by - ay * bx
    if determinant <= 0.00001:
        return
    pixels = texture.load()
    for row in range(max(0, floor(min(v[1] for v in points))), min(SIZE, ceil(max(v[1] for v in points)))):
        for col in range(max(0, floor(min(v[0] for v in points))), min(SIZE, ceil(max(v[0] for v in points)))):
            dx, dy = col + .5 - x, row + .5 - y
            u, v = (dx * by - dy * bx) / determinant, (ax * dy - ay * dx) / determinant
            if not (0 <= u < 1 and 0 <= v < 1):
                continue
            distance, index = z + az * u + bz * v, row * SIZE + col
            if distance < depth[index]:
                continue
            a, b, _, d = uv
            sx = a[0] + u * (b[0] - a[0]) + v * (d[0] - a[0])
            sy = a[1] + u * (b[1] - a[1]) + v * (d[1] - a[1])
            color = pixels[min(texture.width - 1, max(0, int(sx * texture.width / 16))),
                           min(texture.height - 1, max(0, int(sy * texture.height / 16)))]
            if color[3]:
                depth[index] = distance
                output.putpixel((col, row), (*(round(c * shade) for c in color[:3]), color[3]))


class Inventory:
    def __init__(self, jar):
        self.jar = jar

    def json(self, name):
        return json.loads(self.jar.read(PREFIX + name + ".json"))

    @lru_cache(None)
    def model(self, name):
        if name in ("item/generated", "builtin/generated"):
            return {"textures": {}, "display": {}, "generated": True}
        model = self.json("models/" + name)
        parent = self.model(model["parent"].removeprefix("minecraft:")) if "parent" in model else {}
        return {**parent, **model, "textures": {**parent.get("textures", {}), **model.get("textures", {})},
                "display": {**parent.get("display", {}), **model.get("display", {})}}

    @lru_cache(None)
    def texture(self, name):
        image = Image.open(BytesIO(self.jar.read(PREFIX + "textures/" + name + ".png"))).convert("RGBA")
        if PREFIX + "textures/" + name + ".png.mcmeta" in self.jar.namelist() and image.height > image.width:
            image = image.crop((0, 0, image.width, image.width))
        return image

    def resolve(self, model, key):
        while key.startswith("#"):
            key = model["textures"][key[1:]]
        return self.texture(key.removeprefix("minecraft:"))

    def icon(self, name):
        definition = self.json("items/" + name)["model"]
        if definition.get("tints"):
            raise ValueError("Unsupported item tint")
        parts = definition["models"] if definition["type"] == "minecraft:composite" else [definition]
        models = [self.model(part["model"].removeprefix("minecraft:")) for part in parts]
        if len(parts) == 1 and models[0].get("generated"):
            icon = Image.new("RGBA", (SIZE, SIZE))
            for layer in sorted(key for key in models[0]["textures"] if key.startswith("layer")):
                icon.alpha_composite(self.resolve(models[0], "#" + layer).resize((SIZE, SIZE), Image.Resampling.NEAREST))
            return icon
        return self.geometry(parts, models)

    def geometry(self, parts, models):
        faces = []
        for model, part in zip(models, parts):
            gui = model["display"].get("gui", {"rotation": [30, 225, 0], "scale": [.625] * 3})
            transform = part.get("transformation")
            for element in model["elements"]:
                for direction, face in element["faces"].items():
                    vertices, defaults = face_geometry(direction, element["from"], element["to"])
                    rotated = [element_point(point, element.get("rotation")) for point in vertices]
                    points = [self.gui_point(point, gui, transform) for point in rotated]
                    u,v,U,V = face.get("uv", defaults)
                    uv = [(u,v),(U,v),(U,V),(u,V)]
                    turn = face.get("rotation", 0) // 90
                    shade = {"up": 1, "down": .55, "east": .68, "west": .68, "south": .83, "north": .83}[direction]
                    faces.append((points, self.resolve(model, face["texture"]), uv[-turn:] + uv[:-turn], shade))
        projected = [v for face in faces for v in face[0]]
        span = max(max(v[axis] for v in projected) - min(v[axis] for v in projected) for axis in (0, 1))
        factor = min(4, (SIZE - 5) / span)
        center = [(min(v[i] for v in projected) + max(v[i] for v in projected)) / 2 for i in (0,1)]
        output = Image.new("RGBA", (SIZE, SIZE))
        depth = [float("-inf")] * (SIZE * SIZE)
        for points, texture, uv, shade in faces:
            pixels = [(SIZE/2 + (x-center[0])*factor, SIZE/2 - (y-center[1])*factor, z) for x,y,z in points]
            paint_face(output, depth, pixels, texture, uv, shade)
        return output

    @staticmethod
    def gui_point(point, gui, transform):
        if transform:
            # The two straw-bed inventory pieces share a half-turn around Y.
            if transform["left_rotation"] != [0, 1, 0, 0] or transform["right_rotation"] != [0, 0, 0, 1]:
                raise ValueError("Unsupported composite transform")
            point = [v + 16 * t for v, t in zip(rotate(point, 1, 180), transform["translation"])]
        point = [(v - 8) * scale for v, scale in zip(point, gui.get("scale", [1,1,1]))]
        for axis in (2, 1, 0):
            point = rotate(point, axis, gui.get("rotation", [0,0,0])[axis])
        return point


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def bundle(name, global_name, data):
    write_json(ROOT / (name + ".json"), data)
    js = f"window.{global_name} = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    (ROOT / (name + ".js")).write_text(js, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("current", type=Path)
    args = parser.parse_args()
    if digest(args.current, "sha1") != CURRENT_SHA1:
        parser.error("Expected the official Java 26.4 client archive")
    if digest(args.baseline, "sha1") != BASE_SHA1:
        parser.error("Expected the official Java 1.21.11 client archive")
    with ZipFile(args.baseline) as old, ZipFile(args.current) as new:
        ids = sorted(item_ids(new) - item_ids(old))
        icons = Inventory(new)
        lang = icons.json("lang/en_us")
        icon_manifest = json.loads((ROOT / "material-icon-manifest.json").read_text(encoding="utf-8"))
        catalog = json.loads((ROOT / "item-catalog.json").read_text(encoding="utf-8"))
        source = json.loads((ROOT / "asset-source-manifest.json").read_text(encoding="utf-8"))
        files = {row["path"]: row for row in source["files"]}
        release_files = "vanilla/textures/generated/java26/"
        (ROOT / release_files).mkdir(parents=True, exist_ok=True)
        catalog_items = {item["id"]: item for item in catalog["items"]}
        for item in ids:
            material, item_id = item.upper(), "minecraft:" + item
            label = lang.get("item.minecraft." + item) or lang["block.minecraft." + item]
            catalog_items[item_id] = {"id": item_id, "material": material, "displayName": label}
            if item == "poplar_log":  # Keep the approved flat Market log icon.
                continue
            target = release_files + item + ".png"
            icon = icons.icon(item)
            if not icon.getbbox():
                raise ValueError("Inventory model rendered empty: " + item)
            icon.save(ROOT / target, optimize=True)
            files[target] = {"path": target, "sha256": digest(ROOT / target, "sha256"),
                             "size": (ROOT / target).stat().st_size, "sourceVersion": "26.4"}
            definition = icons.json("items/" + item)["model"]
            model = definition.get("model", "item/" + item).removeprefix("minecraft:")
            icon_manifest["materials"][material] = {
                "layers": [{"src": "minecraft/" + target, "rasterSize": SIZE}],
                "resolution": "OFFICIAL_GUI_MODEL", "model": model,
            }
        source["files"] = list(files.values())
        source["java26Inventory"] = {"clientVersion": "26.4", "clientSha1": CURRENT_SHA1, "addedItemIds": ids}
        write_json(ROOT / "asset-source-manifest.json", source)
        catalog["items"] = sorted(catalog_items.values(), key=lambda item: (item["displayName"].lower(), item["id"]))
        catalog.update(minecraftVersion="26.4", registryCount=len(item_ids(new)) - 1, count=len(catalog_items))
        bundle("item-catalog", "ENTHUSIA_MINECRAFT_ITEM_CATALOG", catalog)
        icon_manifest["minecraftVersion"] = "26.4"
        bundle("material-icon-manifest", "ENTHUSIA_MINECRAFT_ASSETS", icon_manifest)
        print(f"Audited {len(ids)} Java 26.x additions and rendered {len(ids) - 1} new inventory icons.")


if __name__ == "__main__":
    main()
