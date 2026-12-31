#!/usr/bin/env python3
"""Proves the 3D models are the sources of the original sprites.

  python3 calibrate.py MODELS_DIR [REPORT.json] [--relight]

With --relight, re-measures lighting.json from the original sprites (this recolours every
rendered sprite, so it is opt-in). Always writes legacy-art.json
(which model rotation each original SE/SW file shows; used to convert rooms saved before the grid).
"""
import json
import sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

import catalog
import models
import raster
import shading

OLD = catalog.UI / 'public/assets/decor'
OLD_CAMERA = raster.camera(45)


def original(item, old):
    path = OLD / item['category'] / f"{item['name']}_{old}.png"
    image = Image.open(path).convert('RGBA')
    # The TV sprites carry transparent padding; every other file is already tight.
    box = image.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
    return np.array(image.crop(box) if item['name'] == 'TV' else image, float) / 255


def fit(tris, width, height):
    flat = (tris @ OLD_CAMERA.T).reshape(-1, 3)[:, :2]
    low, span = flat.min(0), np.ptp(flat, axis=0)
    scale = (width / span[0] + height / span[1]) / 2
    return scale, (np.array([width, height]) - span * scale) / 2 - low * scale


def sample(args):
    root, item, old = args
    tris, colours, materials = models.load(root, item['name'])
    turned = raster.rotate(tris, old)
    image = original(item, old)
    height, width = image.shape[:2]
    scale, origin = fit(turned, width, height)
    front, over = raster.raster(turned, OLD_CAMERA, scale, origin, (width, height), colours[:, 3] >= .99)
    normal = raster.normals(turned, OLD_CAMERA)
    found = []
    glass = over >= 0
    for ids, mask in (
        (front, (front >= 0) & ~glass & (image[..., 3] > .99)),
        (over, glass & (front < 0) & (image[..., 3] > .7) & (image[..., 3] < .82)),
    ):
        for face, rgb in zip(ids[mask], image[..., :3][mask]):
            axis = int(normal[face].argmax())
            if normal[face][axis] > .985:
                found.append((shading.key(materials[face], colours[face]), axis, tuple(colours[face][:3]), tuple(rgb)))
    return found


def evaluate(args):
    root, item, table = args
    tris, colours, materials = models.load(root, item['name'])
    shader = shading.Shader(table)
    report = {}
    for old in ('SE', 'SW'):
        image = original(item, old)
        height, width = image.shape[:2]
        wanted = image[..., :3] * image[..., 3:]
        scored = {}
        for rotation in raster.ROTATIONS:
            turned = raster.rotate(tris, rotation)
            scale, origin = fit(turned, width, height)
            got = shading.render(turned, shader.faces(turned, colours, materials, OLD_CAMERA),
                                 OLD_CAMERA, scale, origin, (width, height), 2)
            a, b = got[..., 3] > .4, image[..., 3] > .4
            scored[rotation] = dict(
                iou=float((a & b).sum() / (a | b).sum()),
                error=float(np.abs(got[..., :3] * got[..., 3:] - wanted).mean()
                            + np.abs(got[..., 3] - image[..., 3]).mean()),
                scale=float(scale))
        usual = old
        best = min(scored, key=lambda r: scored[r]['error'])
        # Only depart from the file name when it is clearly wrong; symmetric items tie.
        chosen = best if scored[best]['error'] < scored[usual]['error'] * .75 else usual
        report[old] = dict(rotation=chosen, **scored[chosen])
    return item['id'], item['name'], report


def main():
    args = [arg for arg in sys.argv[1:] if arg != '--relight']
    relight = '--relight' in sys.argv
    root = args[0]
    items = catalog.items()
    samples, albedo = defaultdict(list), {}
    with ProcessPoolExecutor() as pool:
        for found in pool.map(sample, [(root, i, o) for i in items for o in ('SE', 'SW')]):
            for material, axis, base, rgb in found:
                samples[material, axis].append(rgb)
                albedo[material] = base
        table = dict(materials={}, ratio=[])
        ratios = [[], [], []]
        for (material, axis), values in sorted(samples.items()):
            if len(values) < 12:
                continue
            colour = np.median(values, axis=0)
            table['materials'].setdefault(material, [None] * 3)[axis] = colour.round(3).tolist()
            ratios[axis].append(colour / np.maximum(albedo[material], .05))
        table['ratio'] = [np.median(r, axis=0).round(3).tolist() for r in ratios]
        if relight:
            shading.TABLE.write_text(json.dumps(table, indent=1, sort_keys=True) + '\n')
        else:
            table = json.loads(shading.TABLE.read_text())

        report, legacy, overlaps = {}, {}, []
        for item_id, name, result in pool.map(evaluate, [(root, i, table) for i in items]):
            report[item_id] = result
            legacy[item_id] = {old: result[old]['rotation'] for old in result}
            for old, r in result.items():
                overlaps.append(r['iou'])
                note = '' if r['rotation'] == old else f"  <- file {old} shows {r['rotation']}"
                print(f"{name:30}{old} iou={r['iou']:.3f} err={r['error']:.3f}{note}")
    shading.TABLE.with_name('legacy-art.json').write_text(json.dumps(legacy, indent=1) + '\n')
    print(f'{len(overlaps)} sprites, median IoU {np.median(overlaps):.3f}, min {min(overlaps):.3f}')
    if len(args) > 1:
        with open(args[1], 'w') as out:
            json.dump(report, out)


if __name__ == '__main__':
    main()
