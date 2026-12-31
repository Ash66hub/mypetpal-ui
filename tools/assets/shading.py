"""Camera-fixed flat lighting, measured from the original SE/SW sprites (see calibrate.py)."""
import json
from pathlib import Path

import numpy as np

import raster

GLASS_ALPHA = 195 / 255  # measured from the original sprites
TABLE = Path(__file__).with_name('lighting.json')


def key(material, colour):
    return f"{material}:{','.join(f'{v:.2f}' for v in colour[:3])}"


class Shader:
    def __init__(self, table=None):
        self.table = table or json.loads(TABLE.read_text())

    def faces(self, tris, colours, materials, view):
        """RGBA per face: a blend of the material's right / top / left colour by screen-space normal."""
        weight = np.maximum(raster.normals(tris, view), 0) ** 2
        weight /= np.maximum(weight.sum(1, keepdims=True), 1e-9)
        axes = []
        for colour, material in zip(colours, materials):
            known = self.table['materials'].get(key(material, colour), [None] * 3)
            axes.append([
                known[a] or list(np.minimum(colour[:3] * np.array(self.table['ratio'][a]), 1))
                for a in range(3)
            ])
        rgb = (np.array(axes) * weight[:, :, None]).sum(1)
        alpha = np.where(colours[:, 3] < .99, GLASS_ALPHA, 1.)
        return np.column_stack([rgb, alpha])


def render(tris, shade, view, scale, origin, size, samples=4):
    """Anti-aliased, straight-alpha RGBA image in 0..1."""
    width, height = size
    opaque = shade[:, 3] >= .99
    front, over = raster.raster(tris, view, scale * samples, np.asarray(origin) * samples,
                                (width * samples, height * samples), opaque)
    out = np.zeros(front.shape + (4,))  # premultiplied
    hit = front >= 0
    out[hit] = np.column_stack([shade[front[hit], :3], np.ones(hit.sum())])
    hit = over >= 0
    glass = shade[over[hit]]
    a = glass[:, 3:]
    out[hit] = np.column_stack([glass[:, :3] * a, a]) + out[hit] * (1 - a)
    out = out.reshape(height, samples, width, samples, 4).mean((1, 3))
    out[..., :3] /= np.maximum(out[..., 3:], 1e-9)
    return out
