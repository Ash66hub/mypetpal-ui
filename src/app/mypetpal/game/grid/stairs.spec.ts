import { FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';
import { ROTATIONS, Placement, Rotation } from './grid-types';
import { snap } from './placement';
import {
  STAIRS_CLIMB,
  isNearStairsEntry,
  stairsEntryPoint,
  stairsWalkedInto
} from './stairs';

const ART = '/assets/decor/v2/furniture';

function load(path: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${path}`));
    image.src = path;
  });
}

/** Mean height of the sprite's top edge over its left and right quarters (smaller = taller). */
function topEdge(image: HTMLImageElement): { left: number; right: number } {
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, image.width, image.height);

  const tops: number[] = [];
  for (let x = 0; x < image.width; x++) {
    for (let y = 0; y < image.height; y++) {
      if (data[(y * image.width + x) * 4 + 3] > 128) {
        tops.push(y);
        break;
      }
      if (y === image.height - 1) tops.push(NaN);
    }
  }
  const mean = (values: number[]) => {
    const present = values.filter(v => !Number.isNaN(v));
    return present.reduce((sum, v) => sum + v, 0) / present.length;
  };
  const quarter = Math.floor(tops.length / 4);
  return {
    left: mean(tops.slice(0, quarter)),
    right: mean(tops.slice(-quarter))
  };
}

describe('Floor 2 stairs against the real art', () => {
  it('climb towards the high end of every sprite (the direction the pet walks in)', async () => {
    for (const rotation of ROTATIONS) {
      const { left, right } = topEdge(
        await load(`${ART}/stairs_${rotation}.png`)
      );
      // On screen x grows with u - v, so a climb towards +x has u - v > 0.
      const climb = STAIRS_CLIMB[rotation];
      const climbsRight = climb.u - climb.v > 0;
      expect(climbsRight)
        .withContext(`${rotation}: high end left=${left} right=${right}`)
        .toBe(right < left);
    }
  });

  it('has a stairwell sprite in every facing, with the same footprint as the stairs', async () => {
    for (const rotation of ROTATIONS) {
      const down = await load(`${ART}/stairsDown_${rotation}.png`);
      const up = await load(`${ART}/stairs_${rotation}.png`);
      expect(down.width).withContext(rotation).toBe(up.width);
    }
  });
});

describe('walking into the stairs', () => {
  const stairsAt = (rotation: Rotation): Placement => ({
    decorId: FLOOR2_STAIRS_ID,
    rotation,
    ...snap(FLOOR2_STAIRS_ID, rotation, { u: 14, v: 13 })
  });
  const towards = (from: { u: number; v: number }, to: Placement) => ({
    u: from.u + (to.u - from.u) * 0.55,
    v: from.v + (to.v - from.v) * 0.55
  });

  it('detects walking into the open end in all four facings on both floors', () => {
    for (const rotation of ROTATIONS) {
      const stairs = stairsAt(rotation);
      for (const floor of [1, 2] as const) {
        const entry = stairsEntryPoint(stairs, floor);
        expect(
          stairsWalkedInto(stairs, floor, [stairs], entry, towards(entry, stairs))
        )
          .withContext(`${rotation} floor ${floor} walk-in`)
          .toBeTrue();
      }
    }
  });

  it('is stopped by a wall between the pet and the steps', () => {
    const stairs = stairsAt('SE');
    const entry = stairsEntryPoint(stairs, 1);
    const wall: Placement = {
      decorId: 'w7',
      rotation: 'SW',
      u: stairs.u + 0.5,
      v: stairs.v + 1
    };
    expect(
      stairsWalkedInto(stairs, 1, [stairs], entry, towards(entry, stairs))
    ).toBeTrue();
    expect(
      stairsWalkedInto(
        stairs,
        1,
        [stairs, wall],
        entry,
        towards(entry, stairs)
      )
    ).toBeFalse();
  });

  it('ignores walking along the foot of the stairs, or away from them', () => {
    for (const rotation of ROTATIONS) {
      const stairs = stairsAt(rotation);
      const entry = stairsEntryPoint(stairs, 1);
      const climb = STAIRS_CLIMB[rotation];
      const sideways = { u: entry.u + climb.v * 0.4, v: entry.v + climb.u * 0.4 };
      const away = { u: entry.u - climb.u * 0.4, v: entry.v - climb.v * 0.4 };
      expect(stairsWalkedInto(stairs, 1, [stairs], entry, sideways))
        .withContext(`${rotation} sideways`)
        .toBeFalse();
      expect(stairsWalkedInto(stairs, 1, [stairs], entry, away))
        .withContext(`${rotation} away`)
        .toBeFalse();
    }
  });

  it('counts the arrival spot as still at the stairs, and a step further as clear of them', () => {
    for (const rotation of ROTATIONS) {
      const stairs = stairsAt(rotation);
      for (const floor of [1, 2] as const) {
        const arrival = stairsEntryPoint(stairs, floor);
        const sign = floor === 1 ? -1 : 1;
        const climb = STAIRS_CLIMB[rotation];
        const clear = {
          u: arrival.u + sign * climb.u * 1.5,
          v: arrival.v + sign * climb.v * 1.5
        };
        expect(isNearStairsEntry(stairs, floor, arrival, 0.42))
          .withContext(`${rotation} floor ${floor} arrival`)
          .toBeTrue();
        expect(isNearStairsEntry(stairs, floor, clear, 0.42))
          .withContext(`${rotation} floor ${floor} clear`)
          .toBeFalse();
      }
    }
  });
});
