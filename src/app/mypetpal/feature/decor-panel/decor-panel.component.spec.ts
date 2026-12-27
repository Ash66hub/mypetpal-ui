import { signal } from '@angular/core';
import { DecorPanelComponent } from './decor-panel.component';
import { DecorItem, DecorService, FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';
import { DebugService } from '../../../core/debug/debug.service';

describe('DecorPanelComponent floor restriction', () => {
  const stairs: DecorItem = {
    id: FLOOR2_STAIRS_ID,
    name: 'Floor 2',
    category: 'furniture',
    imagePath: 'assets/decor/furniture/stairs_SE.png',
    levelRequired: 15
  };
  const chair: DecorItem = {
    id: 'f11',
    name: 'Chair',
    category: 'furniture',
    imagePath: 'assets/decor/furniture/chair_SE.png',
    levelRequired: 1
  };

  let currentFloor: ReturnType<typeof signal<number>>;
  let component: DecorPanelComponent;

  beforeEach(() => {
    currentFloor = signal(1);
    component = new DecorPanelComponent({
      currentFloor,
      isItemLocked: () => false
    } as any);
  });

  it('allows dragging Floor 2 stairs on Floor 1', () => {
    expect(component.isFloorRestricted(stairs)).toBeFalse();
    expect(component.isBlocked(stairs)).toBeFalse();
  });

  it('blocks dragging Floor 2 stairs while on Floor 2', () => {
    currentFloor.set(2);
    expect(component.isFloorRestricted(stairs)).toBeTrue();
    expect(component.isBlocked(stairs)).toBeTrue();
    expect(component.isFloorRestricted(chair)).toBeFalse();

    const event = { preventDefault: jasmine.createSpy('preventDefault') } as any;
    component.onDragStart(event, stairs);
    expect(event.preventDefault).toHaveBeenCalled();
  });
});

describe('DecorPanelComponent touch hold and scroll', () => {
  const chair: DecorItem = {
    id: 'f11',
    name: 'Chair',
    category: 'furniture',
    imagePath: 'assets/decor/furniture/chair_SE.png',
    levelRequired: 1
  };

  let component: DecorPanelComponent;

  const touchEvent = (clientX: number, clientY: number, identifier = 1) => {
    const touch = { identifier, clientX, clientY };
    const list: any = {
      0: touch,
      length: 1,
      item: (i: number) => (i === 0 ? touch : null)
    };
    return {
      touches: list,
      changedTouches: list,
      preventDefault: jasmine.createSpy('preventDefault')
    } as any;
  };

  beforeEach(() => {
    jasmine.clock().install();
    component = new DecorPanelComponent({
      currentFloor: signal(1),
      isItemLocked: () => false
    } as any);
  });

  afterEach(() => {
    component.ngOnDestroy();
    jasmine.clock().uninstall();
  });

  it('requires a longer press-and-hold before starting touch drag', () => {
    component.onTouchDragStart(touchEvent(100, 200), chair);

    jasmine.clock().tick(300);
    expect(component.touchDraggingItemId).toBeNull();

    jasmine.clock().tick(150);
    expect(component.touchDraggingItemId).toBe(chair.id);
  });

  it('cancels the pending drag when the user swipes to scroll', () => {
    component.onTouchDragStart(touchEvent(100, 200), chair);
    component.onTouchDragMove(touchEvent(100, 175));

    jasmine.clock().tick(600);
    expect(component.touchDraggingItemId).toBeNull();
  });
});

describe('DecorService Floor 2 developer mode unlock', () => {
  const stairs: DecorItem = {
    id: FLOOR2_STAIRS_ID,
    name: 'Floor 2',
    category: 'furniture',
    imagePath: 'assets/decor/furniture/stairs_SE.png',
    levelRequired: 15
  };
  const sofa: DecorItem = {
    id: 'f19',
    name: 'Sofa',
    category: 'furniture',
    imagePath: 'assets/decor/furniture/sofa_SE.png',
    levelRequired: 15
  };

  it('unlocks only Floor 2 at any level when developer mode is enabled', () => {
    const debug = new DebugService();
    const service = new DecorService({} as any, debug);
    service.userLevel.set(1);

    expect(service.isItemLocked(stairs)).toBeTrue();
    expect(service.isItemLocked(sofa)).toBeTrue();

    debug.toggle();
    expect(service.isItemLocked(stairs)).toBeFalse();
    expect(service.isItemLocked(sofa)).toBeTrue();
  });
});
