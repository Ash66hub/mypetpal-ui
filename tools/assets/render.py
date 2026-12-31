#!/usr/bin/env python3
"""Renders every decor item in four orientations on the game's grid.

  python3 render.py MODELS_DIR

Writes public/assets/decor/v2/** (including the tucked-in beds) and src/app/mypetpal/game/grid/decor-manifest.ts.
Run calibrate.py first if the models change.
"""
import json
import shutil
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

import bedtime
import calibrate
import catalog
import models
import projection as P
import raster
import shading

CAMERA = raster.camera(30)  # exact 2:1
PX_PER_TILE = 2 * P.HALF_W * P.SPRITE_PX_PER_WORLD / 2 ** -.5
STRIP = round(P.HALF_W * P.SPRITE_PX_PER_WORLD)  # sprite px per half cell, horizontally
ANGLE = {'SE': 0, 'SW': 1, 'NW': 2, 'NE': 3}
OUT = catalog.UI / 'public/assets/decor/v2'
MANIFEST = catalog.UI / 'src/app/mypetpal/game/grid/decor-manifest.ts'

STRETCH_TO_CELL = ('kitchenBar', 'kitchenCabinet', 'kitchenSink', 'kitchenStove')
BACK_TO_EDGE = ('kitchen', 'bathroom', 'bookcase', 'toilet', 'washer', 'sideTableDrawers', 'TV', 'desk', 'bathtub')
JOINING_WALLS = ('wall', 'wallHalf', 'wallWindow', 'wallWindowSlide')
SQUEEZE = 1.17  # up to this much overhang is squeezed into the cell rather than claiming another
# These have an exterior (dark) back in the kit. Indoors both sides are the painted one, so they
# only get the two facings that show it.
WALL_ROTATIONS = ('SE', 'SW')
JOIN = .025  # half a wall's thickness: walls overlap by this much so corners close


def build(root, item):
    """Geometry in tiles, centred on the footprint, plus that footprint in cells (width, depth)."""
    name = item['name']
    tris, colours, materials = models.load(root, name)
    points = tris.reshape(-1, 3)
    size = np.ptp(points, axis=0)

    if name == 'stairs':
        return tris * models.STAIRS_SIZE / size, colours, materials, (2, 1)

    if item['category'] == 'wall':
        cells = max(1, round(size[0] * 2))
        tris = tris.copy()
        if name in JOINING_WALLS:
            plane = -.025
            ends = np.abs(np.abs(tris[..., 0]) - size[0] / 2) < 1e-3
            tris[..., 0] *= cells * .5 / size[0]
            tris[..., 0][ends] += np.sign(tris[..., 0][ends]) * JOIN
        else:
            plane = -.0445
            tris[..., 0] *= cells * .5 / size[0]
        raw = models.glb.load(Path(root) / f'{name}.glb')[0][..., 2]
        tris[..., 2] += (raw.min() + raw.max()) / 2 - plane  # the wall's plane, not the sill, on the edge
        return tris, colours, materials, (cells, 0)

    scale, cells = np.ones(3), []
    for axis in (0, 2):
        count = max(1, int(np.ceil(size[axis] * 2 / SQUEEZE)))
        span = count * .5
        if size[axis] > span or (name.startswith(STRETCH_TO_CELL) and size[axis] >= .4):
            scale[axis] = span / size[axis]
        cells.append(count)
    tris = tris * scale
    if name.startswith(BACK_TO_EDGE):
        slack = cells[1] * .5 - size[2] * scale[2]
        tris[..., 2] -= max(slack / 2 - .025, 0)
    return tris, colours, materials, tuple(cells)


def elements(tris, cols, rows):
    """Unit cells (or wall edges) the item occupies, as [u0, v0, u1, v1] from the footprint centre."""
    u0, v0 = -cols / 2, -rows / 2
    if not cols:
        return [[0, v0 + j, 0, v0 + j + 1] for j in range(rows)]
    if not rows:
        return [[u0 + i, 0, u0 + i + 1, 0] for i in range(cols)]
    cells = [[u0 + i, v0 + j, u0 + i + 1, v0 + j + 1] for j in range(rows) for i in range(cols)]
    if len(cells) < 3:
        return cells
    # L shapes: leave out cells the model doesn't reach into (seen from straight above).
    above = np.array([[1., 0, 0], [0, 0, 1], [0, 1, 0]])
    ids, _ = raster.raster(tris, above, 32, (cols * 8, rows * 8), (cols * 16, rows * 16))
    covered = (ids >= 0).reshape(rows, 16, cols, 16).mean((1, 3)).ravel()
    return [cell for cell, amount in zip(cells, covered) if amount > .2]


def front_edge(element):
    return element[2] + element[3]


def strips(width, origin_x, cells):
    """Vertical strips, each sorted as the nearest element in that screen column."""
    low = min(e[0] - e[3] for e in cells)
    high = max(e[2] - e[1] for e in cells)
    base = low % 1  # odd footprints have their cell corners on half strips
    start = origin_x + base * STRIP
    first, last = int(np.floor(-start / STRIP)), int(np.ceil((width - start) / STRIP))
    groups = []
    for column in range(first, last):
        middle = min(max(base + column + .5, low + .01), high - .01)
        over = [e for e in cells if e[0] - e[3] <= middle <= e[2] - e[1]]
        if not over:
            over = [min(cells, key=lambda e: abs((e[0] + e[2] - e[1] - e[3]) / 2 - middle))]
        element = max(over, key=front_edge)
        x0 = int(max(start + column * STRIP, 0))
        x1 = int(min(start + (column + 1) * STRIP, width))
        if groups and groups[-1]['box'] == element:
            groups[-1]['x1'] = x1
        else:
            groups.append(dict(x0=x0, x1=x1, box=element))
    # One pixel of overlap stops hairline seams between strips when scaled.
    return [dict(x=g['x0'], w=min(g['x1'] + 1, width) - g['x0'], dx=g['x0'], box=g['box']) for g in groups]


def unblended(image, parts):
    """A sheet with a frame per strip, if the 1 px overlap would draw something see-through twice."""
    frames, needed = [], False
    for index, part in enumerate(parts):
        frame = image[:, part['x']:part['x'] + part['w']].copy()
        if index + 1 < len(parts):
            alpha = frame[:, -1, 3]
            see_through = (alpha > 0) & (alpha < .99)
            needed |= bool(((alpha > .25) & (alpha < .86)).sum() > 6)
            frame[see_through, -1, 3] = 0
        frames.append(frame)
    if not needed:
        return None
    x = 0
    for part, frame in zip(parts, frames):
        part['x'] = x
        x += frame.shape[1]
    return np.concatenate(frames, 1)


def layers(image, tris, origin, cells):
    """For L shapes: one frame per cell, holding the pixels whose surface lies in that cell."""
    height, width = image.shape[:2]
    front, over = raster.raster(tris, CAMERA, PX_PER_TILE, origin, (width, height))
    x, y = np.meshgrid((np.arange(width) + .5 - origin[0]) / PX_PER_TILE,
                       (np.arange(height) + .5 - origin[1]) / PX_PER_TILE)
    start = x[..., None] * CAMERA[0] + y[..., None] * CAMERA[1]
    normal = raster.normals(tris, CAMERA)
    point = np.full(start.shape, np.nan)
    hit = front >= 0
    face = front[hit]
    lift = ((tris[face, 0] - start[hit]) * normal[face]).sum(1) / (normal[face] @ CAMERA[2])
    point[hit] = start[hit] + lift[:, None] * CAMERA[2]
    u, v = point[..., 0] * 2, point[..., 2] * 2
    away = np.array([(np.maximum(0, np.maximum(a - u, u - c)) + np.maximum(0, np.maximum(b - v, v - d)))
                     for a, b, c, d in cells])
    owner = np.nan_to_num(away, nan=1e6).argmin(0)
    owner[~hit] = -1
    # Anti-aliased edge pixels follow their neighbour.
    for _ in range(4):
        loose = owner < 0
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            shifted = np.roll(owner, step, axis)
            owner = np.where(loose & (owner < 0), shifted, owner)
    owner[owner < 0] = int(np.argmax([front_edge(c) for c in cells]))

    order = np.argsort([front_edge(c) for c in cells], kind='stable')
    frames, meta = [], []
    for rank, index in enumerate(order):
        keep = owner == index
        grown = keep.copy()  # tuck 1 px under the layers drawn after this one
        for axis, step in ((0, 1), (0, -1), (1, 1), (1, -1)):
            grown |= np.roll(keep, step, axis)
        grown &= np.isin(owner, order[rank:]) & (image[..., 3] > .99)
        frame = image.copy()
        frame[~(keep | grown), 3] = 0
        frames.append(frame)
        meta.append(dict(x=rank * width, w=width, dx=0, box=cells[index]))
    return np.concatenate(frames, 1), meta


def save(image, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray((image.clip(0, 1) * 255).round().astype('uint8')).save(path, optimize=True)


def tidy(value):
    if isinstance(value, float):
        value = round(value, 3)
        return int(value) if value == int(value) else value
    if isinstance(value, (list, tuple)):
        return [tidy(v) for v in value]
    if isinstance(value, dict):
        return {k: tidy(v) for k, v in value.items()}
    return value.item() if isinstance(value, np.generic) else value


def render_item(args):
    root, item, shader = args
    base, colours, materials, (wide, deep) = build(root, item)
    flat = item['name'].startswith('rug')
    views = {}
    rotations = WALL_ROTATIONS if item['name'] in JOINING_WALLS else raster.ROTATIONS
    for rotation in rotations:
        tris = raster.rotate(base, rotation)
        cols, rows = (deep, wide) if ANGLE[rotation] % 2 == 0 else (wide, deep)
        extent = (tris @ CAMERA.T).reshape(-1, 3)[:, :2] * PX_PER_TILE
        low = np.floor(extent.min(0)).astype(int) - 2
        high = np.ceil(extent.max(0)).astype(int) + 2
        (width, height), origin = high - low, -low
        image = shading.render(tris, shader.faces(tris, colours, materials, CAMERA), CAMERA,
                               PX_PER_TILE, origin, (width, height))

        folder = OUT / item['category']
        save(image, folder / f"{item['name']}_{rotation}.png")

        cells = elements(tris, cols, rows)
        view = dict(size=[width, height], origin=origin.tolist(), span=[cols, rows])
        if flat:
            view['parts'] = [dict(x=0, w=width, dx=0, box=[-cols / 2, -rows / 2, cols / 2, rows / 2])]
        elif cols and rows and len(cells) < cols * rows:
            sheet, view['parts'] = layers(image, tris, origin, cells)
            save(sheet, folder / f"{item['name']}_{rotation}.layers.png")
            view['layered'] = True
        else:
            view['parts'] = strips(width, int(origin[0]), cells)
            sheet = unblended(image, view['parts'])
            if sheet is not None:
                save(sheet, folder / f"{item['name']}_{rotation}.layers.png")
                view['layered'] = True
        view['cells'] = cells

        ground = tris.reshape(-1, 3)[:, [0, 2]] * 2
        (a, b), (c, d) = ground.min(0), ground.max(0)
        if cols and rows:
            solid = []
            for e in cells:
                box = [max(e[0], a), max(e[1], b), min(e[2], c), min(e[3], d)]
                if box[2] > box[0] and box[3] > box[1]:
                    solid.append(box)
        else:
            solid = cells
        view['solid'] = solid

        views[rotation] = view
    return item['id'], dict(name=item['name'], category=item['category'],
                            flat=bool(flat), wall=item['category'] == 'wall',
                            rotations=list(rotations), views=views)


def legacy_anchor(root, item, rotations):
    """How far the floor centre was from the sprite's position when drawn by the pre-grid game."""
    name = item['name']
    found = {}
    for old in ('SE', 'SW'):
        path = calibrate.OLD / item['category'] / f'{name}_{old}.png'
        image = Image.open(path).convert('RGBA')
        full_w, full_h = image.size
        left, top, right, bottom = 0, 0, full_w, full_h
        if name == 'TV':
            left, top, right, bottom = image.getchannel('A').point(lambda a: 255 if a > 20 else 0).getbbox()
        tris, _, _ = models.load(root, name)
        _, origin = calibrate.fit(raster.rotate(tris, rotations[old]), right - left, bottom - top)
        x, y = origin[0] + left, origin[1] + top

        # The old game's per-item skew and tilt, frozen here for converting saved rooms.
        bed = item['id'] in ('f5', 'f61')
        wall = item['category'] == 'wall'
        if old == 'SE':
            skew = -5 if wall else None
            angle = 7 if wall else (-4 if bed else 2)
        else:
            skew = -5 if bed else 15
            angle = -5 if item['id'] == 'f19' else (2 if bed else -13)
        drawn_w = full_w
        if skew is not None:
            shear = np.tan(np.radians(skew))
            x += -shear * y - min(0, -shear * full_h)
            drawn_w = int(np.ceil(full_w + abs(shear * full_h)))
        scale = .25
        turn = np.radians(angle)
        dx, dy = (x - drawn_w / 2) * scale, (y - full_h / 2) * scale
        found[old] = dict(rotation=rotations[old],
                          offset=[dx * np.cos(turn) - dy * np.sin(turn), dx * np.sin(turn) + dy * np.cos(turn)])
    return found


def write_manifest(result, legacy, beds):
    lines = [
        '// GENERATED by tools/assets/render.py. Do not edit by hand.',
        '// prettier-ignore',
        "import type { BedSpec, DecorSpec, LegacyArt } from './grid-types';",
        '',
        f'export const GRID_COLS = {P.COLS};',
        f'export const GRID_ROWS = {P.ROWS};',
        f'export const CELL_HALF_W = {P.HALF_W};',
        f'export const CELL_HALF_H = {P.HALF_H};',
        f'export const FLOOR_ORIGIN = {{ x: {P.ORIGIN[0]}, y: {P.ORIGIN[1]} }};',
        f'export const SPRITE_SCALE = {1 / P.SPRITE_PX_PER_WORLD};',
        '',
    ]
    for name, kind, table in (('DECOR_SPECS', 'DecorSpec', result), ('LEGACY_ART', 'LegacyArt', legacy),
                              ('BED_SPECS', 'BedSpec', beds)):
        lines += ['// prettier-ignore', f'export const {name}: Readonly<Record<string, {kind}>> = {{']
        body = [f'  {key}: {json.dumps(tidy(value), separators=(",", ":"))}' for key, value in table.items()]
        lines += [',\n'.join(body), '};', '']
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text('\n'.join(lines))


def main():
    if len(sys.argv) < 2:
        raise SystemExit('Usage: python3 render.py MODELS_DIR')
    root = Path(sys.argv[1])
    items = catalog.items()
    missing = [
        name
        for item in items
        for name in (('cabinetTelevision', 'televisionModern') if item['name'] == 'TV' else (item['name'],))
        if not (root / f'{name}.glb').is_file()
    ]
    if missing:
        raise SystemExit(f'Missing {len(set(missing))} model(s) in {root}, e.g. {sorted(set(missing))[:5]}')
    shader = shading.Shader()
    art = json.loads(Path(__file__).with_name('legacy-art.json').read_text())
    shutil.rmtree(OUT, ignore_errors=True)
    with ProcessPoolExecutor() as pool:
        result = dict(pool.map(render_item, [(root, item, shader) for item in items]))
    legacy = {i['id']: legacy_anchor(root, i, art[i['id']]) for i in items}
    beds = {
        i['id']: bedtime.render_bed(root, i, build(root, i), shader, CAMERA, PX_PER_TILE,
                                    strips, elements, save, OUT / 'sleep')
        for i in items if i['id'] in bedtime.BEDS
    }
    save(np.array(bedtime.sleep_cloud()) / 255, OUT / 'sleep/zzz.png')
    write_manifest(result, legacy, beds)
    for item_id, spec in result.items():
        view = spec['views']['SE']
        print(f"{item_id:5}{spec['name']:30} span={view['span']} cells={len(view['cells'])} "
              f"parts={[len(v['parts']) for v in spec['views'].values()]}")


if __name__ == '__main__':
    main()
