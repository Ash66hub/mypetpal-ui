import { signal } from '@angular/core';
import { DecorManagerService } from './decor-manager.service';
import {
  DecorItem,
  DecorService,
  FLOOR2_STAIRS_ID,
  isRugItem,
  isWalkableItem
} from '../../../core/decor/decor.service';

function fakeSprite(data: Record<string, unknown>, bounds = { x: 0, y: 0 }) {
  const values = new Map(Object.entries(data));
  const body = {
    enable: true,
    x: bounds.x,
    y: bounds.y,
    right: bounds.x + 10,
    bottom: bounds.y + 10,
    updateFromGameObject: () => {}
  };
  return {
    body,
    depth: 10,
    visible: true,
    getData: (key: string) => values.get(key),
    setVisible(value: boolean) {
      this.visible = value;
    }
  } as any;
}

function fakeGroup(children: any[]) {
  return { getChildren: () => children } as any;
}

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
    expect(idsWhere(isWalkableItem)).toEqual(['f77', 'f79', 'f81', 'f83', 'w11']);
  });
});

describe('DecorManagerService stairs lookup', () => {
  const stairsSprite = () =>
    ({
      active: true,
      getData: (key: string) => (key === 'decorId' ? FLOOR2_STAIRS_ID : undefined),
      destroy() {}
    }) as any;
  const chairSprite = () =>
    ({ active: true, getData: () => 'f11', destroy() {} }) as any;

  const realGroup = () => {
    const children: any[] = [];
    return {
      getChildren: jasmine.createSpy('getChildren').and.returnValue(children),
      add: (child: any) => children.push(child),
      remove: (child: any) => children.splice(children.indexOf(child), 1),
      clear: () => children.splice(0)
    } as any;
  };

  let service: DecorManagerService;

  beforeEach(() => {
    service = new DecorManagerService(
      { activeCounts: signal({}) } as any,
      {} as any
    );
  });

  it('finds added stairs without scanning the group', () => {
    const group = realGroup();
    const stairs = stairsSprite();
    service.addDecorToGroup(chairSprite(), group);
    service.addDecorToGroup(stairs, group);
    group.getChildren.calls.reset();

    expect(service.findStairs(group)).toBe(stairs);
    expect(group.getChildren).not.toHaveBeenCalled();
  });

  it('forgets the stairs when deleted or cleared', () => {
    const group = realGroup();
    const stairs = stairsSprite();
    service.addDecorToGroup(stairs, group);
    service.deleteDecor(stairs, group);
    expect(service.findStairs(group)).toBeNull();

    service.addDecorToGroup(stairs, group);
    service.clearAllDecor(group);
    expect(service.findStairs(group)).toBeNull();
  });
});

describe('DecorManagerService floors', () => {
  const chair: DecorItem = {
    id: 'f11',
    name: 'Chair',
    category: 'furniture',
    imagePath: 'chair_SE.png',
    levelRequired: 1
  };
  const chairOn = (floor: number, bounds?: { x: number; y: number }) =>
    fakeSprite({ decorId: 'f11', item: chair, floor }, bounds);
  const stairs = (bounds?: { x: number; y: number }) =>
    fakeSprite({ decorId: FLOOR2_STAIRS_ID, floor: 1 }, bounds);

  let decorService: any;
  let service: DecorManagerService;

  beforeEach(() => {
    decorService = {
      currentFloor: signal(1),
      activeCounts: signal<Record<string, number>>({}),
      getLimitForItem: () => 2
    };
    service = new DecorManagerService(decorService, {} as any);
  });

  it('applies limits to each floor separately', () => {
    const group = fakeGroup([chairOn(1), chairOn(1)]);
    expect(service.canAddMoreDecor(chair, group)).toBeFalse();
    decorService.currentFloor.set(2);
    expect(service.canAddMoreDecor(chair, group)).toBeTrue();
  });

  it('ignores items on the other floor when checking overlap', () => {
    const moving = chairOn(1);
    expect(service.checkDecorOverlap(moving, fakeGroup([moving, chairOn(2)]))).toBeFalse();
    expect(service.checkDecorOverlap(moving, fakeGroup([moving, chairOn(1)]))).toBeTrue();
  });

  it('checks the stairs against both floors', () => {
    const moving = stairs();
    expect(service.checkDecorOverlap(moving, fakeGroup([moving, chairOn(2)]))).toBeTrue();
  });

  it('hides and disables sprites on the other floor, but not the stairs', () => {
    const groundChair = chairOn(1);
    const steps = stairs();
    decorService.currentFloor.set(2);

    service.applyFloorVisibility(groundChair);
    service.applyFloorVisibility(steps);

    expect(groundChair.visible).toBeFalse();
    expect(groundChair.body.enable).toBeFalse();
    expect(steps.visible).toBeTrue();
    expect(steps.body.enable).toBeTrue();
  });

  it('finds decor above the ground floor, ignoring the stairs', () => {
    expect(service.hasDecorAboveGroundFloor(fakeGroup([chairOn(1), stairs()]))).toBeFalse();
    expect(service.hasDecorAboveGroundFloor(fakeGroup([chairOn(2), stairs()]))).toBeTrue();
  });

  it('ignores wall decor when checking if stairs are blocked', () => {
    const wallPoster = fakeSprite(
      {
        decorId: 'w5',
        decorCategory: 'wall',
        item: {
          id: 'w5',
          name: 'Poster',
          category: 'wall',
          imagePath: 'poster_SE.png',
          levelRequired: 1
        },
        floor: 1
      },
      { x: 0, y: 0 }
    );
    const placedStairs = {
      ...stairs({ x: 0, y: 0 }),
      x: 0,
      y: 0,
      displayWidth: 50,
      displayHeight: 50,
      originX: 0.5,
      originY: 0.5
    };
    spyOn<any>(service, 'isInStairsKeepClearArea').and.returnValue(true);

    expect(
      service.isBlockingStairs(placedStairs as any, fakeGroup([placedStairs, wallPoster]))
    ).toBeFalse();
  });

  it('only tests actual collision body bounds instead of doubling them for stairs', () => {
    const nearbyChair = chairOn(1, { x: 20, y: 0 });
    const placedStairs = {
      ...stairs({ x: 0, y: 0 }),
      x: 0,
      y: 0,
      displayWidth: 50,
      displayHeight: 50,
      originX: 0.5,
      originY: 0.5
    };
    // Only mark x <= 18 as inside keep-clear area. Doubling the body [20..30]
    // would sample down to x=15 and falsely block; actual body stays at [20..30].
    spyOn<any>(service, 'isInStairsKeepClearArea').and.callFake(
      (_stairs: any, x: number) => x <= 18
    );

    expect(
      service.isBlockingStairs(placedStairs as any, fakeGroup([placedStairs, nearbyChair]))
    ).toBeFalse();
  });

  it('allows outer edge overlap for stairs placement while still blocking center overlap', () => {
    const edgeChair = chairOn(1, { x: 8, y: 0 });
    const centerChair = chairOn(1, { x: 2, y: 0 });
    const placedStairs = {
      ...stairs({ x: 0, y: 0 }),
      x: 0,
      y: 0,
      displayWidth: 50,
      displayHeight: 50,
      originX: 0.5,
      originY: 0.5
    };
    spyOn(service, 'isBlockingStairs').and.returnValue(false);

    // Stairs body is [0..10], scaled to 0.35 -> [3.25..6.75].
    // Edge chair [8..18] overlaps [0..10] but clears [3.25..6.75].
    expect(
      service.checkDecorOverlap(placedStairs as any, fakeGroup([placedStairs, edgeChair]))
    ).toBeFalse();
    // Center chair [2..12] still overlaps [3.25..6.75].
    expect(
      service.checkDecorOverlap(placedStairs as any, fakeGroup([placedStairs, centerChair]))
    ).toBeTrue();
  });
});
