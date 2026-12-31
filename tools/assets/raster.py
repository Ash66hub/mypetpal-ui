"""Orthographic isometric z-buffer rasteriser."""
import numpy as np

ROTATIONS = ('SE', 'SW', 'NW', 'NE')
# Model (x, z) -> floor (u, v). Model +z is the front; u runs down-right and v down-left on screen.
AXES = {
    'SE': np.array([[0, 1], [-1, 0]]),
    'SW': np.array([[1, 0], [0, 1]]),
    'NW': np.array([[0, -1], [1, 0]]),
    'NE': np.array([[-1, 0], [0, -1]]),
}


def rotate(points, rotation):
    out = points.copy()
    out[..., [0, 2]] = points[..., [0, 2]] @ AXES[rotation].T
    return out


def camera(elevation):
    """Rows map (u, height, v) to screen x, screen y and closeness to the camera."""
    s, c, h = np.sin(np.radians(elevation)), np.cos(np.radians(elevation)), 2 ** -.5
    return np.array([[h, 0, -h], [h * s, -c, h * s], [h * c, s, h * c]])


def raster(tris, view, scale, origin, size, opaque=None):
    """Returns (front face index per pixel or -1, nearest see-through face in front of it or -1)."""
    width, height = size
    p = tris @ view.T
    p[..., :2] = p[..., :2] * scale + np.asarray(origin)
    depth = np.full((height, width), -np.inf)
    front = np.full((height, width), -1)
    over = np.full((height, width), -1)
    over_depth = np.full((height, width), -np.inf)
    solid = np.ones(len(tris), bool) if opaque is None else opaque
    for i in sorted(range(len(tris)), key=lambda j: not solid[j]):
        (ax, ay, az), (bx, by, bz), (cx, cy, cz) = p[i]
        area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(area) < 1e-9:
            continue
        x0, x1 = max(int(min(ax, bx, cx)), 0), min(int(max(ax, bx, cx)) + 2, width)
        y0, y1 = max(int(min(ay, by, cy)), 0), min(int(max(ay, by, cy)) + 2, height)
        if x0 >= x1 or y0 >= y1:
            continue
        x = np.arange(x0, x1)[None, :] + .5
        y = np.arange(y0, y1)[:, None] + .5
        w0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area
        w1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area
        w2 = 1 - w0 - w1
        inside = (w0 >= -1e-6) & (w1 >= -1e-6) & (w2 >= -1e-6)
        z = w0 * az + w1 * bz + w2 * cz
        box = (slice(y0, y1), slice(x0, x1))
        hit = inside & (z > depth[box] + 1e-7)
        if solid[i]:
            depth[box][hit] = z[hit]
            front[box][hit] = i
        else:
            hit &= z > over_depth[box]
            over_depth[box][hit] = z[hit]
            over[box][hit] = i
    return front, over


def normals(tris, view):
    """Unit normals, flipped toward the camera (the kit has a few double-sided faces)."""
    n = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    return np.where((n @ view[2] < 0)[:, None], -n, n)
