"""Tucked-in beds: every pet on every pillow, in every facing (run by render.py).

The pets have no lying frames, so the head comes from the standing frame with its eyes closed,
and a body-shaped bump is modelled under the kit's own blanket. Each picture is a whole bed,
sliced and depth-sorted exactly like an empty one.
"""
from itertools import product

import numpy as np
from PIL import Image, ImageDraw

import catalog
import glb
import raster
import shading

BEDS = {'f5': 'bedSingle', 'f61': 'bedDouble'}
PETS = {'dog': 'GoldenRetriever_spritesheet', 'cat': 'Cat_spritesheet'}
EMPTY = 'none'

# Both pets' front frames share these pixels.
EYES = (14, 18)
EYE_ROWS = (12, 13)
FUR = (16, 11)
HEAD = (6, 6, 26, 17)
HEAD_SCALE = 3  # sprite px per pet px: a whole number keeps it pixel art
HEAD_RISE = {'front': 2.1, 'back': 4.3}  # world px above the pillow, to clear fold or headboard
HEAD_AT = (.31, -.905)  # height and depth on the pillow, in model units

# The body under the covers, from the fold to the feet (model units): depth, height, half width.
BODY = np.array([
    (-.84, .010, .140), (-.822, .030, .150), (-.79, .045, .160), (-.699, .060, .165),
    (-.698, .062, .165), (-.60, .090, .170), (-.45, .085, .150), (-.30, .075, .135),
    (-.20, .055, .115), (-.15, .025, .090), (-.11, .000, .050),
])
FOLD = -.699
MATTRESS = .249
AROUND = 20


def sleeping_head(sheet):
    frame = Image.open(catalog.UI / f'public/assets/{sheet}.png').convert('RGBA').crop((0, 0, 32, 32))
    fur = frame.getpixel(FUR)
    line = frame.getpixel((EYES[0], EYE_ROWS[0]))
    for x in EYES:
        frame.putpixel((x, EYE_ROWS[0]), fur)
    for x in (EYES[0] - 1, EYES[0], EYES[1], EYES[1] + 1):
        frame.putpixel((x, EYE_ROWS[1]), line)
    head = frame.crop(HEAD)
    return head.resize((head.width * HEAD_SCALE, head.height * HEAD_SCALE), Image.NEAREST)


def sleep_cloud():
    """The game's outline-only Zzz cloud, filled white so it reads on dark floors too."""
    icon = Image.open(catalog.UI / 'public/assets/rest.png').convert('RGBA')
    outside = icon.getchannel('A').point(lambda a: 255 if a > 100 else 0)
    ImageDraw.floodfill(outside, (0, 0), 128)
    inside = outside.point(lambda a: 0 if a == 128 else 255)
    cloud = Image.new('RGBA', icon.size, (255, 255, 255, 0))
    cloud.putalpha(inside)
    cloud.alpha_composite(icon)
    return cloud.resize((128, 128), Image.LANCZOS)


def body_under_covers(centre):
    angles = np.linspace(0, np.pi, AROUND + 1)
    rings = [np.column_stack([centre + w * np.cos(angles), MATTRESS + h * np.sin(angles),
                              np.full(len(angles), z)]) for z, h, w in BODY]
    tris, materials = [], []
    for index in range(len(rings) - 1):
        material = 'carpetWhite' if BODY[index + 1, 0] <= FOLD else 'carpet'
        near, far = rings[index], rings[index + 1]
        for j in range(AROUND):
            tris += [[near[j], far[j], far[j + 1]], [near[j], far[j + 1], near[j + 1]]]
            materials += [material] * 2
    for j in range(1, AROUND):
        tris.append([rings[0][0], rings[0][j], rings[0][j + 1]])
        materials.append('carpetWhite')
    return np.array(tris), materials


def render_bed(root, item, built, shader, camera, scale, slice_strips, cell_boxes, save, out):
    """Writes every variant of one bed and returns its manifest entry."""
    base, colours, materials, (wide, deep) = built
    raw, _, _, nodes = glb.load(f"{root}/{item['name']}.glb")
    raw_low, raw_size = raw.reshape(-1, 3).min(0), np.ptp(raw.reshape(-1, 3), axis=0)
    low, size = base.reshape(-1, 3).min(0), np.ptp(base.reshape(-1, 3), axis=0)

    def fitted(points):
        return (np.asarray(points) - raw_low) / raw_size * size + low

    pillows = []
    for name in sorted({str(n) for n in nodes if str(n).startswith('pillow')}):
        across = raw[nodes == name][..., 0]
        pillows.append(float(across.min() + across.max()) / 2)
    bodies = [body_under_covers(centre) for centre in pillows]
    heads = {pet: sleeping_head(sheet) for pet, sheet in PETS.items()}
    head_w, head_h = next(iter(heads.values())).size
    paint = {m: colours[materials == m][0] for m in ('carpet', 'carpetWhite')}
    world_px = scale / (21 * 2 ** .5)

    views = {}
    for rotation in raster.ROTATIONS:
        back = rotation in ('NW', 'NE')
        rise = HEAD_RISE['back' if back else 'front'] * world_px
        spots = raster.rotate(fitted([[x, *HEAD_AT] for x in pillows]), rotation)
        centres = (spots @ camera.T)[:, :2] * scale - [0, rise]

        everything = raster.rotate(np.vstack([base] + [fitted(tris) for tris, _ in bodies]), rotation)
        extent = (everything @ camera.T).reshape(-1, 3)[:, :2] * scale
        half = np.array([head_w, head_h]) / 2
        start = np.floor(np.minimum(extent.min(0), (centres - half).min(0))).astype(int) - 2
        end = np.ceil(np.maximum(extent.max(0), (centres + half).max(0))).astype(int) + 2
        (width, height), origin = end - start, -start

        for who in product((EMPTY, *PETS), repeat=len(pillows)):
            if set(who) == {EMPTY}:
                continue
            tris, tones, kinds = [base], [colours], list(materials)
            covering = list(materials == 'wood') if back else [str(n).startswith('cover') for n in nodes]
            for pet, (shape, names) in zip(who, bodies):
                if pet == EMPTY:
                    continue
                tris.append(fitted(shape))
                tones.append(np.array([paint[name] for name in names]))
                kinds += names
                covering += [not back] * len(names)
            turned = raster.rotate(np.vstack(tris), rotation)
            shade = shader.faces(turned, np.vstack(tones), np.array(kinds), camera)
            image = shading.render(turned, shade, camera, scale, origin, (width, height))
            bed = Image.fromarray((image.clip(0, 1) * 255).round().astype('uint8'))

            picture = bed.copy()
            for slot in np.argsort(centres[:, 1]):
                if who[slot] != EMPTY:
                    corner = np.round(centres[slot] + origin - half).astype(int)
                    picture.alpha_composite(heads[who[slot]], tuple(int(v) for v in corner))

            # Whatever is over the pet goes back on top: the covers, or the headboard from behind.
            front, _ = raster.raster(turned, camera, scale * 4, origin * 4, (width * 4, height * 4))
            covered = (front >= 0) & np.array(covering)[np.maximum(front, 0)]
            top = np.array(bed)
            top[..., 3] = (top[..., 3] * covered.reshape(height, 4, width, 4).mean((1, 3))).round()
            picture.alpha_composite(Image.fromarray(top))
            save(np.array(picture) / 255, out / f"{item['name']}_{rotation}_{'_'.join(who)}.png")

        cols, rows = (deep, wide) if rotation in ('SE', 'NW') else (wide, deep)
        cells = cell_boxes(everything, cols, rows)
        views[rotation] = dict(
            size=[width, height],
            origin=origin.tolist(),
            parts=slice_strips(width, int(origin[0]), cells),
            pillows=(spots[:, [0, 2]] * 2).tolist(),
            heads=(centres / world_px).tolist(),
        )
    return dict(name=item['name'], views=views)
