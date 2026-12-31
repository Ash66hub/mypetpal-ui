"""Minimal GLB reader for flat-shaded, material-coloured models. No third-party code is executed."""
import json
import struct

import numpy as np

TYPES = {5121: ('u1', 1), 5123: ('<u2', 2), 5125: ('<u4', 4), 5126: ('<f4', 4)}
SIZES = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def _matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], float).reshape(4, 4).T
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]) @ np.diag(node.get('scale', [1, 1, 1]))
    m[:3, 3] = node.get('translation', [0, 0, 0])
    return m


def load(path):
    """Returns (triangles Nx3x3, RGBA Nx4, material name per triangle, node name per triangle)."""
    raw = open(path, 'rb').read()
    if raw[:4] != b'glTF':
        raise ValueError(f'{path} is not a GLB')
    size = struct.unpack('<I', raw[12:16])[0]
    doc, blob = json.loads(raw[20:20 + size]), raw[28 + size:]

    def read(index):
        acc = doc['accessors'][index]
        view = doc['bufferViews'][acc['bufferView']]
        dtype, width = TYPES[acc['componentType']]
        count = SIZES[acc['type']]
        stride = view.get('byteStride', width * count)
        start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        return np.ndarray((acc['count'], count), dtype, blob, start, (stride, width)).copy()

    tris, colours, materials, nodes = [], [], [], []

    def visit(index, parent):
        node = doc['nodes'][index]
        world = parent @ _matrix(node)
        if 'mesh' in node:
            for prim in doc['meshes'][node['mesh']]['primitives']:
                if prim.get('mode', 4) != 4:
                    continue
                points = read(prim['attributes']['POSITION']).astype(float)
                points = points @ world[:3, :3].T + world[:3, 3]
                order = read(prim['indices']).ravel().astype(int) if 'indices' in prim else np.arange(len(points))
                material = doc['materials'][prim['material']] if 'material' in prim else {}
                colour = material.get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1])
                faces = points[order].reshape(-1, 3, 3)
                tris.append(faces)
                colours.append(np.tile(colour, (len(faces), 1)))
                materials.extend([material.get('name', '')] * len(faces))
                nodes.extend([node.get('name', '')] * len(faces))
        for child in node.get('children', []):
            visit(child, world)

    for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
        visit(root, np.eye(4))
    return np.vstack(tris), np.vstack(colours).astype(float), np.array(materials), np.array(nodes)
