import { DecorInstance, FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';
import {
  isStandable,
  isStepBlocked,
  nearestReachableStandable,
  nearestStandable,
  rescueStandable,
  slideStep,
  solidBoxes
} from './collision';
import {
  DECOR_SPECS,
  GRID_COLS,
  GRID_ROWS,
  LEGACY_ART
} from './decor-manifest';
import { boxKey, isInFront, standingKey } from './depth-sort';
import { GridBox, GridPoint, Placement, ROTATIONS, Rotation } from './grid-types';
import { encodePlacement, fromOldFloor, readLayout } from './legacy-layout';
import {
  Occupancy,
  claims,
  fitsInRoom,
  fromHome,
  homeOf,
  nearestFree,
  resolvePlacement,
  rotatePlacement,
  snap,
  supportedRotation
} from './placement';
import { isOnFloor, toGrid, toWorld } from './room-projection';
import {
  stairsEndsFitInRoom,
  stairsEntryPoint,
  stairsWalkedInto,
  stairsWalkwayClaims
} from './stairs';

const IDS = Object.keys(LEGACY_ART);
const at = (
  decorId: string,
  rotation: Rotation,
  u: number,
  v: number
): Placement => ({
  decorId,
  rotation,
  u,
  v
});

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

/** Inverse of fromOldFloor for synthesizing pre-grid saved coordinates in tests. */
function toOldFloor({ u, v }: GridPoint): { x: number; y: number } {
  const s = u / GRID_COLS;
  const t = v / GRID_ROWS;
  const [ax, ay] = [642.7, 125];
  const [bx, by] = [1267.3 - ax, 458 - ay];
  const [cx, cy] = [50 - ax, 429 - ay];
  const [dx, dy] = [671.7 - ax - bx - cx, 770 - ay - by - cy];
  const px = ax + bx * s + cx * t + dx * s * t;
  const py = ay + by * s + cy * t + dy * s * t;
  const perWorld = 1313 / 600;
  return {
    x: 1000 + (px - 1313 / 2) / perWorld,
    y: 1000 + (py - 800 / 2) / perWorld
  };
}

describe('room projection', () => {
  it('round-trips between grid and world', () => {
    for (let u = 0; u <= GRID_COLS; u += 0.5) {
      for (let v = 0; v <= GRID_ROWS; v += 0.5) {
        const world = toWorld({ u, v });
        const back = toGrid(world.x, world.y);
        expect(Math.abs(back.u - u) + Math.abs(back.v - v)).toBeLessThan(1e-9);
      }
    }
  });

  it('is exactly 2:1', () => {
    const origin = toWorld({ u: 0, v: 0 });
    const along = toWorld({ u: 1, v: 0 });
    expect((along.x - origin.x) / (along.y - origin.y)).toBe(2);
  });

  it('is 14 x 13 tiles', () => {
    expect([GRID_COLS / 2, GRID_ROWS / 2]).toEqual([14, 13]);
  });
});

describe('snapping', () => {
  it('puts every footprint corner on an intersection, on the floor, for every item and turn', () => {
    const random = seeded(11);
    for (const id of IDS) {
      for (const rotation of DECOR_SPECS[id].rotations) {
        for (let i = 0; i < 150; i++) {
          const point = { u: random() * 34 - 3, v: random() * 32 - 3 };
          const { u, v } = snap(id, rotation, point);
          const [cols, rows] = DECOR_SPECS[id].views[rotation]!.span;
          const low = [u - cols / 2, v - rows / 2];
          const ok =
            low.every(value => Number.isInteger(value) && value >= 0) &&
            u + cols / 2 <= GRID_COLS &&
            v + rows / 2 <= GRID_ROWS;
          if (!ok)
            fail(`${id} ${rotation} at ${point.u},${point.v} -> ${u},${v}`);
        }
      }
    }
    expect(IDS.length).toBe(65);
  });

  it('is stable when applied twice', () => {
    const once = snap('f31', 'SW', { u: 7.3, v: 9.8 });
    expect(snap('f31', 'SW', once)).toEqual(once);
  });

  it('rejects a pointer off the floor', () => {
    expect(
      resolvePlacement('f11', 'SE', { u: -4, v: 5 }, new Occupancy()).valid
    ).toBeFalse();
    expect(
      resolvePlacement('f11', 'SE', { u: 4, v: 5 }, new Occupancy()).valid
    ).toBeTrue();
  });
});

describe('rotation', () => {
  it('returns every item to exactly the same spot after a full turn, from every facing', () => {
    for (const id of IDS) {
      const { rotations } = DECOR_SPECS[id];
      for (const rotation of rotations) {
        const start = {
          decorId: id,
          rotation,
          ...snap(id, rotation, { u: 13.2, v: 12.7 })
        };
        const home = homeOf(start);
        let current = start;
        const seen = new Set<string>();
        for (let turn = 0; turn < rotations.length; turn++) {
          current = rotatePlacement(current, new Occupancy(), home)!;
          seen.add(current.rotation);
          expect(snap(id, current.rotation, current)).toEqual({
            u: current.u,
            v: current.v
          });
        }
        expect(seen.size).toBe(rotations.length);
        expect(current).toEqual(start);
      }
    }
  });

  it('comes back exactly even if a turn had to shift against a wall', () => {
    for (const id of IDS) {
      const start = {
        decorId: id,
        rotation: 'SE' as const,
        ...snap(id, 'SE', { u: 0, v: 13 })
      };
      expect(fitsInRoom(start)).toBeTrue();
      const home = homeOf(start);
      let current: Placement | null = start;
      for (
        let turn = 0;
        turn < DECOR_SPECS[id].rotations.length && current;
        turn++
      ) {
        current = rotatePlacement(current, new Occupancy(), home);
      }
      if (current) expect(current).toEqual(start);
    }
  });

  it('gives walls their two painted facings, and everything else four', () => {
    for (const id of IDS) {
      const expected = ['w3', 'w5', 'w7', 'w13'].includes(id)
        ? ['SE', 'SW']
        : [...ROTATIONS];
      expect([...DECOR_SPECS[id].rotations])
        .withContext(id)
        .toEqual(expected as Rotation[]);
    }
  });

  it('skips a blocked 90° facing to turn 180° in a narrow slot (M7)', () => {
    const bath = {
      decorId: 'f31',
      rotation: 'SE' as const,
      ...snap('f31', 'SE', { u: 10, v: 10 })
    };
    const own = new Set(claims(bath));
    const chairs: Placement[] = [];
    for (let u = 6; u < 15; u++) {
      for (let v = 6; v < 15; v++) {
        const chair = at('f11', 'SE', u + 0.5, v + 0.5);
        if (!claims(chair).some(key => own.has(key))) chairs.push(chair);
      }
    }
    const turned = rotatePlacement(bath, new Occupancy(chairs));
    expect(turned).toEqual({ ...bath, rotation: 'NW' });
  });

  it('refuses when every other facing is blocked, without moving the neighbours', () => {
    const cornerSofa = {
      decorId: 'f19',
      rotation: 'SE' as const,
      ...snap('f19', 'SE', { u: 10, v: 10 })
    };
    const own = new Set(claims(cornerSofa));
    const chairs: Placement[] = [];
    for (let u = 6; u < 15; u++) {
      for (let v = 6; v < 15; v++) {
        const chair = at('f11', 'SE', u + 0.5, v + 0.5);
        if (!claims(chair).some(key => own.has(key))) chairs.push(chair);
      }
    }
    expect(rotatePlacement(cornerSofa, new Occupancy(chairs))).toBeNull();
  });

  it('derives each turn from the home position', () => {
    const start = {
      decorId: 'f21',
      rotation: 'SW' as const,
      ...snap('f21', 'SW', { u: 5, v: 5 })
    };
    expect(fromHome('f21', 'SW', homeOf(start))).toEqual(start);
  });
});

describe('occupancy and tabletop surfaces (M3)', () => {
  it('does not let floor furniture share a cell', () => {
    const room = new Occupancy([at('f11', 'SE', 5.5, 5.5)]);
    expect(room.canPlace(at('p1', 'SE', 5.5, 5.5))).toBeFalse();
    expect(room.canPlace(at('p1', 'SE', 6.5, 5.5))).toBeTrue();
  });

  it('lets small plants sit on tables, desks and counters, and refuses a second plant on the same cell (M3)', () => {
    const table = at('f111', 'SE', 6.5, 6); // 1 x 2 cross table at u=6.5, v in [5..7]
    const room = new Occupancy([table]);

    const smallPlant = at('p3', 'SE', 6.5, 5.5);
    const tallPlant = at('p1', 'SE', 6.5, 5.5);
    expect(room.canPlace(smallPlant)).toBeTrue();
    expect(room.canPlace(tallPlant)).toBeFalse();

    room.add(smallPlant);
    // A second small plant cannot stack on the same cell, while the other half of the table is still free
    expect(room.canPlace(at('p5', 'SE', 6.5, 5.5))).toBeFalse();
    expect(room.canPlace(at('p5', 'SE', 6.5, 6.5))).toBeTrue();

    // Non-surface furniture (chair) still refuses small plants
    const chairRoom = new Occupancy([at('f11', 'SE', 9.5, 9.5)]);
    expect(chairRoom.canPlace(at('p3', 'SE', 9.5, 9.5))).toBeFalse();

    // Dropping a table onto a floor small plant is allowed (lifts plant onto table), unlike a chair
    const plantFirst = new Occupancy([at('p3', 'SE', 6.5, 5.5)]);
    expect(plantFirst.canPlace(table)).toBeTrue();
    expect(plantFirst.canPlace(at('f11', 'SE', 6.5, 5.5))).toBeFalse();
  });

  it('lets furniture stand right against both sides of a wall', () => {
    const room = new Occupancy([at('w7', 'SE', 6, 5)]);
    expect(room.canPlace(at('f11', 'SE', 5.5, 4.5))).toBeTrue();
    expect(room.canPlace(at('f11', 'SE', 6.5, 4.5))).toBeTrue();
  });

  it('does not let a wall cut through furniture', () => {
    const bed = { decorId: 'f61', rotation: 'SE' as const, u: 6, v: 6 };
    expect(new Occupancy([bed]).canPlace(at('w7', 'SE', 6, 6))).toBeFalse();
    expect(new Occupancy([bed]).canPlace(at('w7', 'SE', 7, 6))).toBeTrue();
  });

  it('allows runs, L, T and X joins, but not a wall on a wall', () => {
    const room = new Occupancy([at('w7', 'SE', 6, 5)]);
    expect(room.canPlace(at('w7', 'SE', 6, 7))).toBeTrue();
    expect(room.canPlace(at('w7', 'SW', 7, 4))).toBeTrue();
    expect(room.canPlace(at('w7', 'SW', 7, 5))).toBeTrue();
    expect(room.canPlace(at('w7', 'SW', 6, 5))).toBeTrue();
    expect(room.canPlace(at('w5', 'SE', 6, 5))).toBeFalse();
    expect(room.canPlace(at('w3', 'SE', 6, 4.5))).toBeFalse();
  });

  it('puts rugs under everything', () => {
    const rug = { decorId: 'f83', rotation: 'SE' as const, u: 6, v: 6 };
    expect(new Occupancy([rug]).canPlace(at('f11', 'SE', 5.5, 5.5))).toBeTrue();
    expect(new Occupancy([at('f11', 'SE', 5.5, 5.5)]).canPlace(rug)).toBeTrue();
  });

  it('only lays rugs flat', () => {
    const flat = Object.keys(DECOR_SPECS).filter(id => DECOR_SPECS[id].flat);
    expect(flat.sort()).toEqual(['f77', 'f79', 'f81', 'f83']);
  });

  it('leaves the notch of an L sofa free', () => {
    for (const rotation of ROTATIONS) {
      const room = new Occupancy([at('f19', rotation, 6, 6)]);
      const free = [5.5, 6.5].flatMap(u =>
        [5.5, 6.5].filter(v => room.canPlace(at('f11', 'SE', u, v)))
      );
      expect(free.length).withContext(rotation).toBe(1);
    }
  });
});

describe('Floor 2 stairs geometry', () => {
  it('enters from opposite ends on Floor 1 and Floor 2 across all 4 facings, rejecting side/back bumps', () => {
    for (const rotation of ROTATIONS) {
      const stairs: Placement = {
        decorId: FLOOR2_STAIRS_ID,
        rotation,
        ...snap(FLOOR2_STAIRS_ID, rotation, { u: 14, v: 13 })
      };
      expect(stairsEndsFitInRoom(stairs)).toBeTrue();

      const entry1 = stairsEntryPoint(stairs, 1);
      const entry2 = stairsEntryPoint(stairs, 2);
      expect(stairsWalkwayClaims(stairs, 1).length).toBe(2);
      expect(stairsWalkwayClaims(stairs, 2).length).toBe(2);

      const toward1 = {
        u: entry1.u + (stairs.u - entry1.u) * 0.55,
        v: entry1.v + (stairs.v - entry1.v) * 0.55
      };
      const toward2 = {
        u: entry2.u + (stairs.u - entry2.u) * 0.55,
        v: entry2.v + (stairs.v - entry2.v) * 0.55
      };

      expect(stairsWalkedInto(stairs, 1, [stairs], entry1, toward1))
        .withContext(`${rotation} Floor 1 open end`)
        .toBeTrue();
      expect(stairsWalkedInto(stairs, 1, [stairs], entry2, toward2))
        .withContext(`${rotation} Floor 1 back end`)
        .toBeFalse();

      expect(stairsWalkedInto(stairs, 2, [stairs], entry2, toward2))
        .withContext(`${rotation} Floor 2 open end`)
        .toBeTrue();
      expect(stairsWalkedInto(stairs, 2, [stairs], entry1, toward1))
        .withContext(`${rotation} Floor 2 railed end`)
        .toBeFalse();
    }
  });

  it('rejects stairs placed where either floor entrance would step outside the room boundary', () => {
    const flushAgainstTopEdge: Placement = {
      decorId: FLOOR2_STAIRS_ID,
      rotation: 'SE',
      u: 10.5,
      v: 1
    };
    expect(stairsEndsFitInRoom(flushAgainstTopEdge)).toBeFalse();
  });
});

describe('depth order', () => {
  it('puts a pet behind and in front of a wall', () => {
    for (const wall of [
      [5, 5, 6, 5],
      [5, 5, 5, 6]
    ] as GridBox[]) {
      const middle = { u: (wall[0] + wall[2]) / 2, v: (wall[1] + wall[3]) / 2 };
      const alongU = wall[1] === wall[3];
      const step = (d: number) =>
        alongU
          ? { u: middle.u, v: middle.v + d }
          : { u: middle.u + d, v: middle.v };
      expect(isInFront(step(-0.2), wall)).toBeFalse();
      expect(isInFront(step(0.2), wall)).toBeTrue();
    }
  });

  it('slots a pet between what is behind and what is in front of it', () => {
    const behind: GridBox = [4, 4, 5, 5];
    const ahead: GridBox = [6, 5, 7, 6];
    const parts = [behind, ahead].map(box => ({ box, key: boxKey(box) }));
    const key = standingKey({ u: 5.3, v: 5.3 }, parts);
    expect(key).toBeGreaterThan(boxKey(behind));
    expect(key).toBeLessThan(boxKey(ahead));
  });
});

describe('collision and wall-respecting flood fill (M1)', () => {
  it('blocks a wall from both sides, even for a step that would jump it', () => {
    const boxes = solidBoxes([at('w7', 'SE', 6, 5)]);
    expect(isStepBlocked(boxes, { u: 5, v: 5 }, { u: 7, v: 5 })).toBeTrue();
    expect(isStepBlocked(boxes, { u: 7, v: 5 }, { u: 5, v: 5 })).toBeTrue();
  });

  it('lets pets through the open doorway and over rugs', () => {
    expect(
      solidBoxes([at('w11', 'SE', 6, 5.5), at('f83', 'SE', 6, 6)])
    ).toEqual([]);
  });

  it('slides along a wall and sidesteps into a nearby doorway', () => {
    const walls = [
      at('w7', 'SW', 11, 12),
      at('w11', 'SW', 12.5, 12),
      at('w7', 'SW', 14, 12)
    ];
    const boxes = solidBoxes(walls);
    const from = { u: 12.92, v: 11.75 };
    const step = slideStep(
      from,
      { u: 12.92, v: 12.28 },
      (a, b) => !isStepBlocked(boxes, a, b)
    )!;
    expect(step.u).toBeLessThan(12.86);
    expect(isStepBlocked(boxes, step, { u: step.u, v: 12.28 })).toBeFalse();
  });

  it('never moves a pet through walls when boxed in by walls and stoves (M1)', () => {
    // 2x2 double bed at (12, 12) -> u in [11, 13], v in [11, 13]
    // Sealed by walls on 3 sides (u=11, u=13, v=11) and two 1x1 stoves along v in [13, 14] + wall at v=14!
    const sealed: Placement[] = [
      at('f61', 'SE', 12, 12),
      at('w7', 'SE', 11, 12),
      at('w7', 'SE', 13, 12),
      at('w3', 'SE', 11, 13.5),
      at('w3', 'SE', 13, 13.5),
      at('w7', 'SW', 12, 11),
      at('w7', 'SW', 12, 14),
      at('f17', 'SE', 11.5, 13.5),
      at('f17', 'SE', 12.5, 13.5)
    ];
    const solids = solidBoxes(sealed);
    expect(nearestReachableStandable(sealed, solids, { u: 12, v: 12 })).toBeNull();

    // If the top wall has an open doorway w11, flood fill escapes out through the doorway!
    const withDoor: Placement[] = [
      at('f61', 'SE', 12, 12),
      at('w7', 'SE', 11, 12),
      at('w7', 'SE', 13, 12),
      at('w11', 'SW', 11.5, 11),
      at('w3', 'SW', 12.5, 11),
      at('f17', 'SE', 11.5, 13.5),
      at('f17', 'SE', 12.5, 13.5)
    ];
    const doorOut = nearestReachableStandable(
      withDoor,
      solidBoxes(withDoor),
      { u: 12, v: 12 }
    )!;
    expect(doorOut).not.toBeNull();
    expect(doorOut.v).toBeLessThan(11);

    // Rescue inside a closed 4x4 room stays strictly inside the room instead of phasing outside!
    const closedRoom: Placement[] = [
      at('w7', 'SW', 11, 10),
      at('w7', 'SW', 13, 10),
      at('w7', 'SW', 11, 14),
      at('w7', 'SW', 13, 14),
      at('w7', 'SE', 10, 11),
      at('w7', 'SE', 10, 13),
      at('w7', 'SE', 14, 11),
      at('w7', 'SE', 14, 13),
      at('f61', 'SE', 11, 11) // bed in top-left corner [10..12, 10..12]
    ];
    const rescued = rescueStandable(
      closedRoom,
      solidBoxes(closedRoom),
      { u: 10.4, v: 10.4 }
    );
    expect(rescued.u).toBeGreaterThan(10);
    expect(rescued.u).toBeLessThan(14);
    expect(rescued.v).toBeGreaterThan(10);
    expect(rescued.v).toBeLessThan(14);
  });
});

describe('saved layouts and closed legacy rooms (B1, L2, L3)', () => {
  const row = (
    decorId: string,
    x: number,
    y: number,
    rotation = 'SE',
    id?: number
  ): DecorInstance => ({
    ...(id !== undefined ? { id } : {}),
    userId: 1,
    decorId,
    x,
    y,
    rotation
  });

  const legacyWallRow = (
    decorId: string,
    rotation: 'SE' | 'SW',
    oldPoint: GridPoint
  ): DecorInstance => {
    const world = toOldFloor(oldPoint);
    const art = LEGACY_ART[decorId][rotation];
    return row(
      decorId,
      world.x - art.offset[0],
      world.y - art.offset[1],
      rotation
    );
  };

  it('round-trips every item and facing through 32-bit floats', () => {
    for (const id of IDS) {
      for (const rotation of DECOR_SPECS[id].rotations) {
        const placement = {
          decorId: id,
          rotation,
          ...snap(id, rotation, { u: 9.2, v: 20.9 })
        };
        const saved = encodePlacement(placement, 1);
        saved.x = Math.fround(saved.x);
        saved.y = Math.fround(saved.y);
        expect(readLayout([saved]).placements).toEqual([placement]);
      }
    }
  });

  it('keeps closed rectangular legacy wall rooms 100% sealed at all four corners across sizes (B1)', () => {
    const stretch = 1.25;
    for (let wide = 2; wide <= 5; wide++) {
      for (let deep = 2; deep <= 5; deep++) {
        const u0 = 6;
        const v0 = 5;
        const oldW = wide * 2 * stretch;
        const oldH = deep * 2 * stretch;
        const rows: DecorInstance[] = [];

        // Top and bottom SW runs along u
        for (let i = 0; i < wide; i++) {
          const uMid = u0 + (i + 0.5) * 2 * stretch;
          rows.push(legacyWallRow('w7', 'SW', { u: uMid, v: v0 }));
          rows.push(legacyWallRow('w7', 'SW', { u: uMid, v: v0 + oldH }));
        }
        // Left and right SE runs along v
        for (let j = 0; j < deep; j++) {
          const vMid = v0 + (j + 0.5) * 2 * stretch;
          rows.push(legacyWallRow('w7', 'SE', { u: u0, v: vMid }));
          rows.push(legacyWallRow('w7', 'SE', { u: u0 + oldW, v: vMid }));
        }

        // Add a chair right inside the bottom-right corner of the old room
        const chairOld = toOldFloor({
          u: u0 + oldW - 0.8,
          v: v0 + oldH - 0.8
        });
        const chairArt = LEGACY_ART['f11']['SE'];
        rows.push(
          row(
            'f11',
            chairOld.x - chairArt.offset[0],
            chairOld.y - chairArt.offset[1],
            'SE'
          )
        );

        const { placements } = readLayout(rows);
        const walls = placements.filter(p => p.decorId === 'w7');
        const uWalls = walls.filter(p => p.rotation === 'SW');
        const vWalls = walls.filter(p => p.rotation === 'SE');

        const uMin = Math.min(...vWalls.map(w => w.u));
        const uMax = Math.max(...vWalls.map(w => w.u));
        const vMin = Math.min(...uWalls.map(w => w.v));
        const vMax = Math.max(...uWalls.map(w => w.v));

        expect(uMax - uMin)
          .withContext(`${wide}x${deep} width`)
          .toBe(wide * 2);
        expect(vMax - vMin)
          .withContext(`${wide}x${deep} depth`)
          .toBe(deep * 2);

        // Every boundary edge of the [uMin..uMax] x [vMin..vMax] rectangle must be claimed!
        const claimed = new Set(walls.flatMap(w => claims(w)));
        for (let u = uMin; u < uMax; u++) {
          expect(claimed.has(`${u * 2 + 1},${vMin * 2}`)).toBeTrue();
          expect(claimed.has(`${u * 2 + 1},${vMax * 2}`)).toBeTrue();
        }
        for (let v = vMin; v < vMax; v++) {
          expect(claimed.has(`${uMin * 2},${v * 2 + 1}`)).toBeTrue();
          expect(claimed.has(`${uMax * 2},${v * 2 + 1}`)).toBeTrue();
        }

        // Interior chair remained inside the compacted room!
        const chair = placements.find(p => p.decorId === 'f11')!;
        expect(chair.u).toBeGreaterThan(uMin);
        expect(chair.u).toBeLessThan(uMax);
        expect(chair.v).toBeGreaterThan(vMin);
        expect(chair.v).toBeLessThan(vMax);
      }
    }
  });

  it('never drops a legacy row, however crowded or far off the floor', () => {
    const random = seeded(23);
    for (let room = 0; room < 20; room++) {
      const rows = Array.from({ length: 80 }, () =>
        row(
          IDS[Math.floor(random() * IDS.length)],
          700 + random() * 600,
          820 + random() * 360,
          random() < 0.5 ? 'SE' : 'SW'
        )
      );
      const { placements } = readLayout(rows);
      expect(placements.map(p => p.decorId).sort()).toEqual(
        rows.map(r => r.decorId).sort()
      );
      for (const p of placements) {
        expect(snap(p.decorId, p.rotation, p)).toEqual({ u: p.u, v: p.v });
      }
    }
  });

  it('preserves unknown future format versions (e.g. v3:SE) untouched in unknown (L2)', () => {
    const future = row('f5', 1000, 1000, 'v3:SE');
    const layout = readLayout([future]);
    expect(layout.placements).toEqual([]);
    expect(layout.unknown).toEqual([future]);
  });

  it('orders v2 rugs deterministically by database id regardless of API arrival order (L3)', () => {
    const rugA = { ...encodePlacement(at('f79', 'SE', 10, 10), 1), id: 10 };
    const rugB = { ...encodePlacement(at('f83', 'SE', 10, 10), 1), id: 25 };
    expect(readLayout([rugB, rugA]).placements.map(p => p.decorId)).toEqual([
      'f79',
      'f83'
    ]);
    expect(readLayout([rugA, rugB]).placements.map(p => p.decorId)).toEqual([
      'f79',
      'f83'
    ]);
  });

  it('shows walls saved facing away from their painted side, without moving them', () => {
    for (const id of ['w3', 'w5', 'w7', 'w13']) {
      for (const [saved, shown] of [
        ['NW', 'SE'],
        ['NE', 'SW']
      ] as const) {
        expect(supportedRotation(id, saved)).toBe(shown);
        const placement = {
          decorId: id,
          rotation: shown,
          ...snap(id, shown, { u: 9.2, v: 8.7 })
        };
        const r = {
          ...encodePlacement(placement, 1),
          rotation: `v2:${saved}`
        };
        expect(readLayout([r]).placements).toEqual([placement]);
      }
    }
  });

  it('keeps an old straight run of walls joined', () => {
    const rows = [0, 1, 2, 3].map(i =>
      row('w7', 1040 - i * 26, 950 + i * 13.2)
    );
    const walls = readLayout(rows).placements.sort((a, b) => a.v - b.v);
    expect(new Set(walls.map(wall => wall.u)).size).toBe(1);
    for (let i = 1; i < walls.length; i++)
      expect(walls[i].v - walls[i - 1].v).toBe(2);
  });
});
