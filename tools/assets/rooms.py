#!/usr/bin/env python3
"""Straightens the room art onto the game's exact 2:1 grid without repainting it.

  python3 rooms.py

* Floor: warped so that its four corners form the grid's diamond, and so that each tile joint
  (room 2) or plank seam (rooms 1 and 3) falls on an evenly spaced line.
* Walls and rim: slid vertically with the floor's edges, so vertical lines stay vertical.
"""
import numpy as np
from PIL import Image

import catalog
import projection as P

SOURCE = catalog.UI / 'public/assets'
# Floor corners in the original images: back, right, front, left.
CORNERS = {
    'room1': [(642, 125), (1266, 458), (671, 770), (50, 429)],
    'room2': [(643, 125), (1268, 458), (672, 770), (50, 429)],
    'room3': [(643, 125), (1268, 458), (672, 770), (50, 429)],
}
WORLD_BOX = (700, 812, 1300, 1178)  # world rectangle covered by the new images
SAMPLES = 1200
PLANKS_PER_CELL = 2
EDGE = .028  # about one grid cell, as a fraction of the floor
# Where curtains hang onto the floor along each back wall (fractions along that wall).
CURTAINS_LEFT = ((.115, .285), (.59, .76))
CURTAINS_RIGHT = ((.185, .33), (.61, .76))


def bilinear(corners, s, t):
    top, right, front, left = (np.array(c, float) for c in corners)
    s, t = np.asarray(s)[..., None], np.asarray(t)[..., None]
    return top * (1 - s) * (1 - t) + right * s * (1 - t) + front * s * t + left * (1 - s) * t


def read(image, points):
    """Bilinear sampling of a premultiplied image; transparent outside it."""
    height, width = image.shape[:2]
    x, y = points[..., 0] - .5, points[..., 1] - .5
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = (x - x0)[..., None], (y - y0)[..., None]

    def pick(ix, iy):
        ok = (ix >= 0) & (ix < width) & (iy >= 0) & (iy < height)
        out = np.zeros(ix.shape + (4,))
        out[ok] = image[iy[ok], ix[ok]]
        return out

    return (pick(x0, y0) * (1 - fx) * (1 - fy) + pick(x0 + 1, y0) * fx * (1 - fy)
            + pick(x0, y0 + 1) * (1 - fx) * fy + pick(x0 + 1, y0 + 1) * fx * fy)


def seam_profile(image, corners, axis, bright):
    at = (np.arange(SAMPLES) + .5) / SAMPLES
    s, t = np.meshgrid(at, at)
    grey = read(image, bilinear(corners, s, t))[..., :3].mean(2)
    if axis == 't':
        grey = grey.T
    # grey is now [along the seam, across the seams]: compare each pixel with both sides.
    ridge = grey - (np.roll(grey, 6, 1) + np.roll(grey, -6, 1)) / 2
    profile = np.clip(ridge if bright else -ridge, 0, .15).mean(0)
    profile[:6] = profile[-6:] = 0
    return np.convolve(profile, [.25, .5, .25], 'same')


def track_seams(profile, count):
    """Follows count - 1 interior seams, allowing the spacing to drift."""
    step = SAMPLES / count
    nominal = np.arange(1, count) * step
    reach = int(step * .42)
    offsets = np.arange(-reach, reach + 1)
    centres = nominal.astype(int)
    gain = profile[np.clip(centres[:, None] + offsets, 0, SAMPLES - 1)] / (profile.std() + 1e-9)
    # Best path: strong seams whose offset from even spacing changes smoothly.
    change = ((offsets[:, None] - offsets[None, :]) / step) ** 2 * 60
    total, back = gain[0].copy(), []
    for row in gain[1:]:
        options = total[:, None] - change
        back.append(options.argmax(0))
        total = options.max(0) + row
    best = [int(total.argmax())]
    for pointers in reversed(back):
        best.append(int(pointers[best[-1]]))
    found = centres + offsets[best[::-1]] + .5
    return np.concatenate([[0], found, [SAMPLES]]) / SAMPLES


def straightener(name, image, corners):
    """Returns a function from even floor fractions to fractions in the original floor."""
    if name == 'room2':
        columns = track_seams(seam_profile(image, corners, 's', True), P.COLS)
        tiles = track_seams(seam_profile(image, corners, 't', True), P.ROWS // 2)
        even_s, even_t = np.linspace(0, 1, P.COLS + 1), np.linspace(0, 1, P.ROWS // 2 + 1)
        return lambda s, t: (np.interp(s, even_s, columns), np.interp(t, even_t, tiles))

    planks = 49
    seams = track_seams(seam_profile(image, corners, 't', False), planks)
    wanted = P.ROWS * PLANKS_PER_CELL
    # A few extra planks make every grid line land on a seam. They go in the front half, clear
    # of the sunlight patches, shifted along their length so they don't look repeated.
    repeat = [int(planks * f) for f in np.linspace(.6, .93, wanted - planks)]
    order = sorted(list(range(planks)) + repeat)
    shift = np.array([.37 if i and order[i] == order[i - 1] else 0 for i in range(wanted)])
    order = np.array(order)

    def planks_to_source(s, t):
        index = np.clip((t * wanted).astype(int), 0, wanted - 1)
        within = t * wanted - index
        source = order[index]
        moved = shift[index]
        slid = (moved > 0) & (s > EDGE) & (s < 1 - EDGE)
        along = np.where(slid, .04 + ((s + moved) % 1) * .92, s)
        return along, seams[source] + within * (seams[source + 1] - seams[source])

    return planks_to_source


def under_curtain(s, t):
    left = np.any([(t > a) & (t < b) for a, b in CURTAINS_LEFT], axis=0) & (s < EDGE)
    right = np.any([(s > a) & (s < b) for a, b in CURTAINS_RIGHT], axis=0) & (t < EDGE)
    return left | right


def straighten(name, corners):
    image = np.array(Image.open(SOURCE / f'{name}.png').convert('RGBA'), float) / 255
    image[..., 3][image[..., 3] < .02] = 0  # stray alpha=1 speckles around the room
    image[..., :3] *= image[..., 3:]
    to_source = straightener(name, image, corners)

    scale = P.ROOM_PX_PER_WORLD
    left, top, right, bottom = WORLD_BOX
    xs = left + (np.arange(round((right - left) * scale)) + .5) / scale
    ys = top + (np.arange(round((bottom - top) * scale)) + .5) / scale
    x, y = np.meshgrid(xs, ys)
    a, b = (x - P.ORIGIN[0]) / P.HALF_W, (y - P.ORIGIN[1]) / P.HALF_H
    s, t = (a + b) / 2 / P.COLS, (b - a) / 2 / P.ROWS

    points = np.zeros(x.shape + (2,))
    new = [P.to_world(u, v) for u, v in ((0, 0), (P.COLS, 0), (P.COLS, P.ROWS), (0, P.ROWS))]
    old = [np.array(c, float) for c in corners]
    t0, r0, f0, l0 = range(4)

    def slide(mask, first, last):
        along = (x[mask] - new[first][0]) / (new[last][0] - new[first][0])
        base = new[first] + along[:, None] * (new[last] - new[first])
        source = old[first] + along[:, None] * (old[last] - old[first])
        source[:, 1] += (y[mask] - base[:, 1]) * scale
        points[mask] = source

    inside = (s >= 0) & (s <= 1) & (t >= 0) & (t <= 1)
    outer_left, outer_right = x < new[l0][0], x > new[r0][0]
    middle = ~inside & ~outer_left & ~outer_right
    above = (s < 0) | (t < 0)
    slide(middle & above & (x < new[t0][0]), l0, t0)
    slide(middle & above & (x >= new[t0][0]), t0, r0)
    slide(middle & ~above & (x < new[f0][0]), l0, f0)
    slide(middle & ~above & (x >= new[f0][0]), f0, r0)
    for mask, corner in ((outer_left, l0), (outer_right, r0)):
        points[mask] = old[corner] + (np.stack([x[mask], y[mask]], 1) - new[corner]) * scale
    flat_s, flat_t = s[inside], t[inside]
    floor_s, floor_t = to_source(flat_s, flat_t)
    hanging = under_curtain(flat_s, flat_t)  # moves with the wall, or the curtain would tear
    floor_s[hanging], floor_t[hanging] = flat_s[hanging], flat_t[hanging]
    points[inside] = bilinear(corners, floor_s, floor_t)

    out = read(image, points)
    out[..., :3] /= np.maximum(out[..., 3:], 1e-9)
    return Image.fromarray((out.clip(0, 1) * 255).round().astype('uint8'))


def main():
    target = SOURCE / 'rooms/v2'
    target.mkdir(parents=True, exist_ok=True)
    for name, corners in CORNERS.items():
        straighten(name, corners).save(target / f'{name}.png', optimize=True)
        print('wrote', target / f'{name}.png')


if __name__ == '__main__':
    main()
