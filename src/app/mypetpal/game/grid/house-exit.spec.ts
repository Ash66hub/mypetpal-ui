import {
  HOUSE_EXIT,
  clearDoormat,
  doormatArrival,
  doormatClaims,
  exitWalkedInto
} from './house-exit';
import { Occupancy, claims, snap } from './placement';
import { GRID_COLS, GRID_ROWS, isOnFloor } from './room-projection';

describe('house exit doormat', () => {
  const edge = GRID_ROWS;
  const mid = HOUSE_EXIT.u;

  it('sits on the front-left floor edge, inside the room', () => {
    expect(HOUSE_EXIT.v).toBe(GRID_ROWS);
    expect(mid - HOUSE_EXIT.halfWidth).toBeGreaterThan(0);
    expect(mid + HOUSE_EXIT.halfWidth).toBeLessThan(GRID_COLS);
  });

  it('triggers when the pet walks out over the mat', () => {
    expect(
      exitWalkedInto({ u: mid, v: edge - 0.4 }, { u: mid, v: edge + 0.1 })
    ).toBeTrue();
    // Slightly off-centre, still over the mat.
    expect(
      exitWalkedInto(
        { u: mid + 0.8, v: edge - 0.3 },
        { u: mid + 0.7, v: edge - 0.05 }
      )
    ).toBeTrue();
  });

  it('does not trigger beside the mat', () => {
    const beside = mid + HOUSE_EXIT.halfWidth + 0.5;
    expect(
      exitWalkedInto({ u: beside, v: edge - 0.4 }, { u: beside, v: edge + 0.1 })
    ).toBeFalse();
  });

  it('does not trigger when walking along or away from the edge', () => {
    expect(
      exitWalkedInto(
        { u: mid - 0.5, v: edge - 0.1 },
        { u: mid + 0.5, v: edge - 0.1 }
      )
    ).toBeFalse();
    expect(
      exitWalkedInto({ u: mid, v: edge - 0.1 }, { u: mid, v: edge - 0.6 })
    ).toBeFalse();
  });

  it('does not trigger while the pet is still well inside the room', () => {
    expect(
      exitWalkedInto({ u: mid, v: edge - 2 }, { u: mid, v: edge - 1.5 })
    ).toBeFalse();
  });

  it('brings the pet back in on the floor, over the mat, without re-triggering', () => {
    const arrival = doormatArrival();
    expect(isOnFloor(arrival, 0.14)).toBeTrue();
    expect(Math.abs(arrival.u - mid)).toBeLessThanOrEqual(HOUSE_EXIT.halfWidth);
    expect(
      exitWalkedInto(arrival, { u: arrival.u, v: arrival.v - 0.3 })
    ).toBeFalse();
  });

  it('reserves the cells under the mat and its edges, in doubled-midpoint keys', () => {
    const claims = doormatClaims();
    const cellV = 2 * GRID_ROWS - 1;
    expect(claims).toContain(`${2 * mid - 1},${cellV}`);
    expect(claims).toContain(`${2 * mid + 1},${cellV}`);
    // The front-left edge, so no wall can close off the doorway.
    expect(claims).toContain(`${2 * mid - 1},${2 * GRID_ROWS}`);
    // No lattice corners (both coordinates even).
    for (const key of claims) {
      const [u, v] = key.split(',').map(Number);
      expect(u % 2 === 0 && v % 2 === 0)
        .withContext(key)
        .toBeFalse();
    }
  });

  it('keeps furniture off the mat', () => {
    const occupancy = new Occupancy([], { reservedKeys: doormatClaims() });
    const cellV = 2 * GRID_ROWS - 1;
    expect(occupancy.areKeysClear([`${2 * mid - 1},${cellV}`])).toBeFalse();
    // A cell further into the room is still free.
    expect(occupancy.areKeysClear([`${2 * mid - 1},${cellV - 4}`])).toBeTrue();
  });

  describe('clearing furniture off the mat', () => {
    const onMat = (decorId: string) => ({
      decorId,
      rotation: 'SE' as const,
      ...snap(decorId, 'SE', doormatArrival())
    });
    const overlapsMat = (placement: Parameters<typeof claims>[0]) => {
      const mat = new Set(doormatClaims());
      return claims(placement).some(key => mat.has(key));
    };

    it('moves furniture that sits on the mat to a free spot nearby', () => {
      const chair = onMat('f11');
      expect(overlapsMat(chair)).toBeTrue();
      const elsewhere = {
        decorId: 'f11',
        rotation: 'SE' as const,
        ...snap('f11', 'SE', { u: 6, v: 6 })
      };

      const { placements, moved } = clearDoormat([chair, elsewhere]);

      expect(moved).toBe(1);
      expect(overlapsMat(placements[0])).toBeFalse();
      expect(
        Math.hypot(placements[0].u - chair.u, placements[0].v - chair.v)
      ).toBeLessThan(4);
      expect(placements[1]).toEqual(elsewhere);
      expect(new Occupancy([placements[1]]).canPlace(placements[0])).toBeTrue();
    });

    it('leaves rugs and an already clear room alone', () => {
      const rug = onMat('f83');
      expect(clearDoormat([rug])).toEqual({ placements: [rug], moved: 0 });
      expect(clearDoormat([])).toEqual({ placements: [], moved: 0 });
    });
  });
});
