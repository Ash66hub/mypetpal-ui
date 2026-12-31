import {
  bedWalkedInto,
  findPillow,
  headSpot,
  nearestPillow,
  pillowSpots,
  wakeSpot
} from './bed';
import { isStandable, solidBoxes } from './collision';
import { GridPoint, Placement, ROTATIONS, Rotation } from './grid-types';
import { snap, viewOf } from './placement';
import { petAtFoot, petFoot } from './room-projection';
import { Bedtime } from '../services/bedtime';

describe('beds', () => {
  const BEDS = ['f5', 'f61'];
  const place = (
    decorId: string,
    rotation: Rotation = 'SE',
    u = 12,
    v = 12
  ): Placement => ({
    decorId,
    rotation,
    ...snap(decorId, rotation, { u, v })
  });
  const room = (...placements: Placement[]) =>
    placements.map(placement => ({ placement }));

  /** A step into the middle of each of the four sides. */
  function approaches(
    bed: Placement
  ): Array<{ from: GridPoint; to: GridPoint }> {
    const [cols, rows] = viewOf(bed.decorId, bed.rotation).span;
    const { u, v } = bed;
    const [w, h] = [cols / 2, rows / 2];
    return [
      { from: { u: u - w - 0.3, v }, to: { u: u - w + 0.3, v } },
      { from: { u: u + w + 0.3, v }, to: { u: u + w - 0.3, v } },
      { from: { u, v: v - h - 0.3 }, to: { u, v: v - h + 0.3 } },
      { from: { u, v: v + h + 0.3 }, to: { u, v: v + h - 0.3 } }
    ];
  }

  it('has one pillow on a single and two on a double', () => {
    expect(pillowSpots(place('f5')).length).toBe(1);
    expect(pillowSpots(place('f61')).length).toBe(2);
  });

  it('tucks in from every side, in every facing', () => {
    for (const id of BEDS) {
      for (const rotation of ROTATIONS) {
        const entries = room(place(id, rotation));
        for (const { from, to } of approaches(entries[0].placement)) {
          expect(bedWalkedInto(entries, from, to))
            .withContext(`${id} ${rotation}`)
            .toBe(entries[0]);
        }
      }
    }
  });

  it('ignores a pet brushing along the side, or one already inside', () => {
    const bed = place('f61');
    const beside = { u: bed.u - 1.1, v: bed.v };
    expect(
      bedWalkedInto(room(bed), beside, {
        u: beside.u + 0.05,
        v: beside.v + 0.6
      })
    ).toBeNull();
    expect(
      bedWalkedInto(room(bed), bed, { u: bed.u + 0.5, v: bed.v })
    ).toBeNull();
  });

  it('cannot be reached through a solid wall, but CAN be entered and exited through an open doorway w11 (M4)', () => {
    const bed = place('f61');
    const walls: Placement[] = [
      { decorId: 'w7', rotation: 'SE', u: bed.u - 1, v: bed.v },
      { decorId: 'w7', rotation: 'SE', u: bed.u + 1, v: bed.v },
      { decorId: 'w7', rotation: 'SW', u: bed.u, v: bed.v - 1 },
      { decorId: 'w7', rotation: 'SW', u: bed.u, v: bed.v + 1 }
    ];
    approaches(bed).forEach(({ from, to }, side) => {
      expect(bedWalkedInto(room(bed, walls[side]), from, to))
        .withContext(`solid wall ${side}`)
        .toBeNull();
    });

    // Open doorway directly against the bed allows both tucking in and waking through it!
    const openDoor: Placement = {
      decorId: 'w11',
      rotation: 'SE',
      u: bed.u + 1,
      v: bed.v - 0.5
    };
    const fromRight = { u: bed.u + 1.3, v: bed.v - 0.5 };
    const toRight = { u: bed.u + 0.7, v: bed.v - 0.5 };
    const doorRoom = room(bed, openDoor);
    expect(bedWalkedInto(doorRoom, fromRight, toRight)).toBe(doorRoom[0]);

    const out = wakeSpot(
      bed,
      0,
      [bed, openDoor],
      solidBoxes([bed, openDoor]),
      { u: 1, v: 0 }
    );
    expect(out).not.toBeNull();
    expect(out!.u).toBeGreaterThan(bed.u + 1);
  });

  it('puts sleepers where they could never walk to, recognisable after 32-bit storage', () => {
    for (const id of BEDS) {
      for (const rotation of ROTATIONS) {
        const entries = room(place(id, rotation));
        const solids = solidBoxes([entries[0].placement]);
        pillowSpots(entries[0].placement).forEach((spot, pillow) => {
          expect(isStandable(solids, spot)).toBeFalse();
          const { x, y } = petAtFoot(spot);
          const found = findPillow(
            entries,
            petFoot(Math.fround(x), Math.fround(y))
          );
          expect(found?.pillow).toBe(pillow);
        });
      }
    }
  });

  it('takes the nearer free pillow, and none when full', () => {
    const bed = place('f61');
    const [first, second] = pillowSpots(bed);
    expect(nearestPillow(bed, first, new Set())).toBe(0);
    expect(nearestPillow(bed, second, new Set())).toBe(1);
    expect(nearestPillow(bed, first, new Set([0]))).toBe(1);
    expect(nearestPillow(bed, first, new Set([0, 1]))).toBeNull();
  });

  it('never gets up through a solid wall', () => {
    const bed = place('f61');
    const wall: Placement = {
      decorId: 'w7',
      rotation: 'SE',
      u: bed.u + 1,
      v: bed.v
    };
    const out = wakeSpot(bed, 0, [bed, wall], solidBoxes([bed, wall]), {
      u: 1,
      v: 0
    })!;
    expect(out.u).toBeLessThan(bed.u + 1);
  });
});

describe('Bedtime controller edge cases (M1, M2, L4)', () => {
  const bedPlacement: Placement = {
    decorId: 'f61',
    rotation: 'SE',
    u: 12,
    v: 12
  };
  let bedEntry: any;
  let petSprite: any;
  let trappedSpy: jasmine.Spy;
  let tuckedSpy: jasmine.Spy;
  let reachableSpot: GridPoint | null;
  let pickedDecor: any;
  let remotePets: any[];
  let bedtime: Bedtime;

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(100_000));
    bedEntry = { item: { id: 'f61', imagePath: 'assets/decor/v2/furniture/bedDouble_SE.png' }, placement: bedPlacement };
    const start = petAtFoot({ u: 10.6, v: 12 });
    petSprite = {
      x: start.x,
      y: start.y,
      active: true,
      texture: { key: 'GoldenRetriever_spritesheet' },
      anims: { stop() {} },
      setPosition(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
      setVisible() {}
    };
    trappedSpy = jasmine.createSpy('trapped');
    tuckedSpy = jasmine.createSpy('tucked');
    reachableSpot = { u: 10.2, v: 12 };
    pickedDecor = bedEntry;
    remotePets = [];

    const fakeScene: any = {
      time: { now: 0 },
      textures: { get: () => ({ setFilter() {} }) },
      add: {
        image: () => ({
          setOrigin() { return this; },
          setScale() { return this; },
          setDepth() { return this; },
          setPosition() { return this; },
          destroy() {}
        })
      },
      tweens: {
        killTweensOf() {},
        addCounter: ({ onComplete }: any) => {
          const tween: any = { remove() {} };
          onComplete?.();
          return tween;
        }
      }
    };

    const fakeLayer: any = {
      get all() {
        return [bedEntry];
      },
      get solidBoxes() {
        return solidBoxes([bedPlacement]);
      },
      loadTuckedIn: () => Promise.resolve(),
      setTuckedIn() {},
      isTuckedInShown: () => true,
      isLifted: () => false,
      pick: () => pickedDecor,
      nearestReachableStandable: () => reachableSpot,
      rescueStandable: () => ({ u: 10, v: 10 })
    };

    bedtime = new Bedtime(fakeScene, fakeLayer, petSprite, {
      pets: () => [{ id: '1', sprite: petSprite, local: true }, ...remotePets],
      moved: () => {},
      tuckedIn: tuckedSpy,
      bedFull: () => {},
      trapped: trappedSpy
    });
  });

  afterEach(() => {
    bedtime.destroy();
    jasmine.clock().uninstall();
  });

  it('ignores a brief single-frame push when starting a diagonal walk alongside a bed, and tucks in on sustained push (M2)', () => {
    const beside = { u: 12, v: 13.2 };
    const intoBed45 = { u: 11.7, v: 12.8 }; // first frame of pressing Up before Left
    const parallel = { u: 11.4, v: 13.2 }; // 30ms later Up+Left walks parallel along the bed

    // Frame 1 (t=0ms): brief 45° push starts pendingPush without hopping into bed
    expect(bedtime.tryTuckIn(beside, intoBed45)).toBeTrue();
    expect(bedtime.isAsleep).toBeFalse();
    expect(tuckedSpy).not.toHaveBeenCalled();

    // Frame 2 (t=30ms): second key added -> parallel movement does not hit bed and clears pendingPush
    jasmine.clock().tick(30);
    expect(bedtime.tryTuckIn(beside, parallel)).toBeFalse();
    expect(bedtime.isAsleep).toBeFalse();

    // Sustained push >= 135ms into the bed tucks right in!
    expect(bedtime.tryTuckIn(beside, intoBed45)).toBeTrue();
    expect(bedtime.isAsleep).toBeFalse();
    jasmine.clock().tick(150);
    expect(bedtime.tryTuckIn(beside, intoBed45)).toBeTrue();
    expect(bedtime.isAsleep).toBeTrue();
    expect(tuckedSpy).toHaveBeenCalledTimes(1);
  });

  it('stays in bed and notifies trapped hook when boxed in with no reachable floor (M1)', () => {
    // Tuck in via discrete arrow click (immediate = true)
    expect(
      bedtime.tryTuckIn({ u: 10.6, v: 12 }, { u: 11.2, v: 12 }, true)
    ).toBeTrue();
    expect(bedtime.isAsleep).toBeTrue();

    // Now surround the bed in solidBoxes so wakeSpot is null, and set reachableSpot = null
    spyOnProperty<any>(bedtime['layer'], 'solidBoxes', 'get').and.returnValue([
      [0, 0, 28, 26]
    ]);
    reachableSpot = null;

    bedtime.wake('left');
    expect(bedtime.isAsleep).toBeTrue();
    expect(trappedSpy).toHaveBeenCalledTimes(1);
  });

  it('ignores head taps covered by foreground walls or closer to the other pet in a double bed (L4)', () => {
    bedtime.tryTuckIn({ u: 12, v: 13.3 }, { u: 12, v: 12.7 }, true);
    expect(bedtime.isAsleep).toBeTrue();

    const [p0, p1] = pillowSpots(bedPlacement);
    const ownPillow =
      Math.hypot(
        petFoot(petSprite.x, petSprite.y).u - p0.u,
        petFoot(petSprite.x, petSprite.y).v - p0.v
      ) < 0.05
        ? 0
        : 1;
    const otherPillow = 1 - ownPillow;
    const remotePos = petAtFoot(pillowSpots(bedPlacement)[otherPillow]);
    remotePets = [
      {
        id: '2',
        local: false,
        sprite: {
          x: remotePos.x,
          y: remotePos.y,
          active: true,
          texture: { key: 'Cat_spritesheet' },
          setVisible() {}
        }
      }
    ];
    bedtime.update();

    const ownHead = headSpot(bedPlacement, ownPillow);
    const otherHead = headSpot(bedPlacement, otherPillow);

    expect(bedtime.isOnOwnHead(ownHead.x, ownHead.y)).toBeTrue();

    // Covered by a foreground wall -> false
    pickedDecor = { item: { id: 'w7' }, placement: { decorId: 'w7', rotation: 'SW', u: 12, v: 13 } };
    expect(bedtime.isOnOwnHead(ownHead.x, ownHead.y)).toBeFalse();
    pickedDecor = bedEntry;

    // Midpoint shifted slightly toward the bedmate's head (still within 6.5px of ownHead!) -> false
    const closerToMate = {
      x: ownHead.x + (otherHead.x - ownHead.x) * 0.6,
      y: ownHead.y + (otherHead.y - ownHead.y) * 0.6
    };
    expect(bedtime.isOnOwnHead(closerToMate.x, closerToMate.y)).toBeFalse();
  });
});
