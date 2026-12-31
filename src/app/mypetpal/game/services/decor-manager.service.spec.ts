import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  DecorItem,
  DecorService,
  FLOOR2_STAIRS_ID,
  isRugItem,
  isWalkableItem
} from '../../../core/decor/decor.service';
import { Placement, Rotation } from '../grid/grid-types';
import { snap } from '../grid/placement';
import { toWorld } from '../grid/room-projection';
import { PlacedDecor } from './decor-layer';
import { DecorManagerService } from './decor-manager.service';

describe('decor item helpers', () => {
  const catalogue = new DecorService({} as any).items();
  const idsWhere = (test: (item: DecorItem) => boolean) =>
    catalogue
      .filter(test)
      .map(item => item.id)
      .sort();

  it('treats exactly the four rugs as rugs', () => {
    expect(idsWhere(isRugItem)).toEqual(['f77', 'f79', 'f81', 'f83']);
  });

  it('treats the rugs and the open doorway as walkable', () => {
    expect(idsWhere(isWalkableItem)).toEqual([
      'f77',
      'f79',
      'f81',
      'f83',
      'w11'
    ]);
  });
});

describe('DecorManagerService', () => {
  let service: DecorManagerService;
  let decorService: DecorService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(DecorManagerService);
    decorService = TestBed.inject(DecorService);
  });

  const place = (decorId: string, rotation: Rotation = 'SE'): Placement => ({
    decorId,
    rotation,
    ...snap(decorId, rotation, { u: 10, v: 10 })
  });
  const entry = (
    decorId: string,
    rotation: Rotation = 'SE',
    stairwell = false
  ): PlacedDecor => ({
    item: service.findItem(decorId)!,
    placement: place(decorId, rotation),
    stairwell
  });

  it('saves placements in the grid format with floor tags and excludes Floor 2 stairwell mirrors', () => {
    const plant = entry('p1', 'NW');
    const stairwell = entry(FLOOR2_STAIRS_ID, 'SE', true);
    expect(service.getDecorInstances([plant, stairwell], 9, [], 2)).toEqual([
      {
        userId: 9,
        decorId: 'p1',
        ...toWorld(plant.placement),
        rotation: 'v2:NW',
        floor: 2
      }
    ]);
  });

  it('serializes multi-floor layouts together without duplicating stairs on Floor 2', () => {
    const stairs = place(FLOOR2_STAIRS_ID, 'SW');
    const chair1 = place('f11', 'SE');
    const bed2 = place('f5', 'NE');
    const rows = service.serializeMultiFloorLayout(
      {
        1: { placements: [stairs, chair1], unknown: [] },
        2: { placements: [bed2], unknown: [] }
      },
      7
    );
    expect(rows.map(r => [r.decorId, r.floor, r.rotation])).toEqual([
      [FLOOR2_STAIRS_ID, 1, 'v2:SW'],
      ['f11', 1, 'v2:SE'],
      ['f5', 2, 'v2:NE']
    ]);
  });

  it('counts what is placed', () => {
    service.refreshDecorCounts([entry('p1'), entry('p1'), entry('f5')]);
    expect(decorService.activeCounts()).toEqual({ p1: 2, f5: 1 });
  });

  it('stops at the limit of each item (1 for stairs, 10 for furniture)', () => {
    const bed = service.findItem('f5')!;
    const beds = Array.from({ length: 10 }, () => entry('f5'));
    expect(service.canAddMoreDecor(bed, beds.slice(1))).toBeTrue();
    expect(service.canAddMoreDecor(bed, beds)).toBeFalse();

    const stairs = service.findItem(FLOOR2_STAIRS_ID)!;
    expect(service.canAddMoreDecor(stairs, [])).toBeTrue();
    expect(
      service.canAddMoreDecor(stairs, [entry(FLOOR2_STAIRS_ID)])
    ).toBeFalse();
  });

  it('saves rows it does not understand untouched', () => {
    const unknown = {
      id: 7,
      userId: 9,
      decorId: 'zz',
      x: 1,
      y: 2,
      rotation: 'Q'
    };
    expect(service.getDecorInstances([], 9, [unknown], 1)).toEqual([
      { userId: 9, decorId: 'zz', x: 1, y: 2, rotation: 'Q', floor: 1 }
    ]);
  });
});
