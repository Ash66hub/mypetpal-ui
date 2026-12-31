"""Geometry for every catalogue item, including the TV, which is two models."""
from pathlib import Path

import numpy as np

import glb

# Fitted against the original TV sprites.
TV_OFFSET = np.array([0., 0., -.05])
TV_SCREEN_SCALE = .7


def centred(tris):
    """Footprint centred on the origin, resting on the floor."""
    points = tris.reshape(-1, 3)
    low, high = points.min(0), points.max(0)
    return tris - np.array([(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2])


def single(root, name):
    tris, colours, materials, _ = glb.load(Path(root) / f'{name}.glb')
    return centred(tris), colours, materials


def television(root):
    base = single(root, 'cabinetTelevision')
    screen = single(root, 'televisionModern')
    lift = np.array([0, base[0][..., 1].max(), 0]) + TV_OFFSET
    return (np.vstack([base[0], screen[0] * TV_SCREEN_SCALE + lift]),
            np.vstack([base[1], screen[1]]),
            np.concatenate([base[2], screen[2]]))


def load(root, name):
    if name == 'TV':
        return television(root)
    return single(root, name)


STAIRS_SIZE = np.array([1., .83, .5])  # in tiles: 2 x 1 grid cells, no taller than a wall
