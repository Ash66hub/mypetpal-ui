"""The one projection shared by rooms, sprites and the game's grid.

Grid units are half tiles. u runs down-right on screen, v down-left.
Keep in step with src/app/mypetpal/game/grid/room-projection.ts (render.py generates its numbers).
"""
import numpy as np

COLS, ROWS = 28, 26  # half tiles: the terracotta room has 14 x 13 tiles
HALF_W, HALF_H = 10.5, 5.25  # world px from a cell's centre to its corners (exactly 2:1)
ORIGIN = (989.5, 878.25)  # world position of the back corner
ROOM_PX_PER_WORLD = 16 / 7  # a cell is exactly 48 x 24 px in the room images
SPRITE_PX_PER_WORLD = 32 / 7  # and 96 x 48 px in the decor sprites


def to_world(u, v):
    return np.stack([ORIGIN[0] + (u - v) * HALF_W, ORIGIN[1] + (u + v) * HALF_H], -1)
