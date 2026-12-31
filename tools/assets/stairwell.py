#!/usr/bin/env python3
"""Renders the 4 orientations of the Floor 2 stairwell (stairsDown) matching f105's 2x1 grid footprint."""
import json
from pathlib import Path

import numpy as np

import catalog
import projection as P
import raster
import render as R
import shading

OUT = catalog.UI / 'public/assets/decor/v2/furniture'
MANIFEST = catalog.UI / 'src/app/mypetpal/game/grid/stairwell-manifest.ts'

WOOD = ([0.90, 0.60, 0.39, 1.0], 'wood')
WOOD_DARK = ([0.68, 0.46, 0.30, 1.0], 'woodDark')
PIT = ([0.14, 0.11, 0.12, 1.0], '_defaultMat')
COLLAR = ([0.0, 0.0, 0.0, 1.0], '__collar__')


def box_mesh(x0, x1, y0, y1, z0, z1, mat, faces='all'):
    """Axis-aligned box triangles with outward normals."""
    quads = []
    if faces == 'all' or 'top' in faces:
        quads.append(([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]))
    if faces == 'all' or 'bottom' in faces:
        quads.append(([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]))
    if faces == 'all' or 'px' in faces:
        quads.append(([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]))
    if faces == 'all' or 'nx' in faces:
        quads.append(([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0]))
    if faces == 'all' or 'pz' in faces:
        quads.append(([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]))
    if faces == 'all' or 'nz' in faces:
        quads.append(([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]))
    tris = []
    for a, b, c, d in quads:
        tris.append([a, b, c])
        tris.append([a, c, d])
    arr = np.array(tris, dtype=float)
    colours = np.tile(mat[0], (len(arr), 1))
    materials = np.array([mat[1]] * len(arr), dtype=object)
    return arr, colours, materials


def build_stairwell():
    """2 x 1 cell stairwell: open entry landing at +x (x = +0.5), descending toward -x (x = -0.5)."""
    parts = []

    def add(x0, x1, y0, y1, z0, z1, mat, faces='all'):
        parts.append(box_mesh(x0, x1, y0, y1, z0, z1, mat, faces))

    rim = 0.032
    rim_h = 0.014
    ix0, ix1 = -0.5 + rim, 0.5 - rim
    iz0, iz1 = -0.25 + rim, 0.25 - rim

    # Invisible floor mask outside [-0.5, 0.5] x [-0.25, 0.25] at y = 0 so underground geometry is clipped cleanly.
    pad = 1.2
    add(-0.5 - pad, -0.5, -0.002, 0.0, -0.25 - pad, 0.25 + pad, COLLAR, ('top',))
    add(0.5, 0.5 + pad, -0.002, 0.0, -0.25 - pad, 0.25 + pad, COLLAR, ('top',))
    add(-0.5, 0.5, -0.002, 0.0, -0.25 - pad, -0.25, COLLAR, ('top',))
    add(-0.5, 0.5, -0.002, 0.0, 0.25, 0.25 + pad, COLLAR, ('top',))

    # Flush wooden floor trim around the stairwell cutout.
    add(-0.5, 0.5, -0.02, rim_h, -0.25, iz0, WOOD_DARK)
    add(-0.5, 0.5, -0.02, rim_h, iz1, 0.25, WOOD_DARK)
    add(-0.5, ix0, -0.02, rim_h, iz0, iz1, WOOD_DARK)
    add(ix1, 0.5, -0.02, rim_h, iz0, iz1, WOOD_DARK)

    # Dark stairwell shaft walls & floor below y = 0 (only inside faces visible through the hole).
    pit_y = -0.68
    add(ix0 - 0.01, ix1 + 0.01, pit_y - 0.02, pit_y, iz0 - 0.01, iz1 + 0.01, PIT, ('top',))
    add(ix0 - 0.01, ix0, pit_y, 0.0, iz0, iz1, PIT, ('px',))
    add(ix1, ix1 + 0.01, pit_y, 0.0, iz0, iz1, PIT, ('nx',))
    add(ix0, ix1, pit_y, 0.0, iz0 - 0.01, iz0, PIT, ('pz',))
    add(ix0, ix1, pit_y, 0.0, iz1, iz1 + 0.01, PIT, ('nz',))

    # Top entry landing at the +x end, flush with rim_h, plus descending steps into the shaft.
    landing_w = 0.13
    lx0 = ix1 - landing_w
    add(lx0, ix1, -0.06, rim_h, iz0, iz1, WOOD)

    n_steps = 6
    span_x = lx0 - ix0
    step_dx = span_x / n_steps
    step_dy = 0.082
    tread_t = 0.024
    for s in range(n_steps):
        sx1 = lx0 - s * step_dx
        sx0 = sx1 - step_dx - 0.008
        sy1 = rim_h - (s + 1) * step_dy
        sy0 = sy1 - tread_t
        # Riser under previous tread
        add(sx1 - 0.012, sx1, sy1, sy1 + step_dy, iz0, iz1, WOOD_DARK)
        # Step tread
        add(max(ix0, sx0), sx1, sy0, sy1, iz0, iz1, WOOD)

    # 3-sided wooden guardrail around z = -0.25, z = +0.25, and x = -0.5 (leaving +x landing open).
    rail_h = 0.25
    rail_t = 0.026
    post_w = 0.032
    margin = 0.006
    z_low = -0.25 + margin
    z_high = 0.25 - margin - post_w
    x_back = -0.5 + margin
    x_front = 0.5 - margin - post_w

    for px in (x_back, -0.17, 0.16, x_front):
        add(px, px + post_w, rim_h, rail_h, z_low, z_low + post_w, WOOD)
        add(px, px + post_w, rim_h, rail_h, z_high, z_high + post_w, WOOD)

    # Top & mid rails along both long sides and the closed -x end.
    for ry0, ry1 in ((rail_h - rail_t, rail_h), (rail_h * 0.52, rail_h * 0.52 + rail_t * 0.75)):
        add(x_back, x_front + post_w, ry0, ry1, z_low + 0.003, z_low + post_w - 0.003, WOOD)
        add(x_back, x_front + post_w, ry0, ry1, z_high + 0.003, z_high + post_w - 0.003, WOOD)
        add(x_back + 0.003, x_back + post_w - 0.003, ry0, ry1, z_low, z_high + post_w, WOOD)

    tris = np.concatenate([p[0] for p in parts], 0)
    colours = np.concatenate([p[1] for p in parts], 0)
    materials = np.concatenate([p[2] for p in parts], 0)
    return tris, colours, materials


def render_clipped(tris, shade, is_collar, view, scale, origin, size, samples=4):
    """4x MSAA render where collar faces occlude underground geometry but stay transparent."""
    width, height = size
    front, _ = raster.raster(tris, view, scale * samples, np.asarray(origin) * samples,
                             (width * samples, height * samples))
    out = np.zeros(front.shape + (4,))
    hit = (front >= 0) & (~is_collar[np.maximum(front, 0)])
    out[hit] = np.column_stack([shade[front[hit], :3], np.ones(hit.sum())])
    out = out.reshape(height, samples, width, samples, 4).mean((1, 3))
    out[..., :3] /= np.maximum(out[..., 3:], 1e-9)
    return out


def main():
    base, colours, materials = build_stairwell()
    is_collar = materials == '__collar__'
    safe_materials = np.where(is_collar, '_defaultMat', materials)
    shader = shading.Shader()

    wide, deep = 2, 1
    views = {}
    for rotation in raster.ROTATIONS:
        tris = raster.rotate(base, rotation)
        above_ground = (~is_collar) & (base[:, :, 1].max(1) >= -0.01)
        visible_tris = tris[above_ground]
        cols, rows = (deep, wide) if R.ANGLE[rotation] % 2 == 0 else (wide, deep)
        extent = (visible_tris @ R.CAMERA.T).reshape(-1, 3)[:, :2] * R.PX_PER_TILE
        low = np.floor(extent.min(0)).astype(int) - 2
        high = np.ceil(extent.max(0)).astype(int) + 2
        (width, height), origin = high - low, -low

        shade = shader.faces(tris, colours, safe_materials, R.CAMERA)
        # Keep the pit interior crisp and dark regardless of face normal.
        is_pit = (colours[:, 0] < 0.2) & (~is_collar)
        shade[is_pit, :3] = colours[is_pit, :3]

        image = render_clipped(tris, shade, is_collar, R.CAMERA, R.PX_PER_TILE, origin, (width, height))
        R.save(image, OUT / f'stairsDown_{rotation}.png')

        cells = [[-0.5, -1, 0.5, 0], [-0.5, 0, 0.5, 1]] if cols == 1 else [[-1, -0.5, 0, 0.5], [0, -0.5, 1, 0.5]]
        parts = R.strips(width, int(origin[0]), cells)
        view = dict(
            size=[int(width), int(height)],
            origin=origin.tolist(),
            span=[cols, rows],
            parts=parts,
            cells=cells,
            solid=cells,
        )
        sheet = R.unblended(image, view['parts'])
        if sheet is not None:
            R.save(sheet, OUT / f'stairsDown_{rotation}.layers.png')
            view['layered'] = True
        views[rotation] = R.tidy(view)

    lines = [
        '// GENERATED by tools/assets/stairwell.py. Do not edit by hand.',
        '// prettier-ignore',
        "import type { DecorView, Rotation } from './grid-types';",
        '',
        '// prettier-ignore',
        'export const STAIRWELL_VIEWS: Readonly<Record<Rotation, DecorView>> = {',
        ',\n'.join(f'  {rot}: {json.dumps(views[rot], separators=(",", ":"))}' for rot in raster.ROTATIONS),
        '};',
        '',
    ]
    MANIFEST.write_text('\n'.join(lines))
    print('Wrote stairwell sprites and manifest:', list(views.keys()))


if __name__ == '__main__':
    main()
