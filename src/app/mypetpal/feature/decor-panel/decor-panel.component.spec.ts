import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DecorPanelComponent } from './decor-panel.component';
import {
  DecorItem,
  DecorService,
  FLOOR2_STAIRS_ID
} from '../../../core/decor/decor.service';
import { DebugService } from '../../../core/debug/debug.service';

const mouseEvent = (clientX = 0, clientY = 0) =>
  ({
    preventDefault: jasmine.createSpy('preventDefault'),
    button: 0,
    buttons: 1,
    clientX,
    clientY
  }) as any;

describe('DecorPanelComponent dragging and floor restriction', () => {
  let decorService: DecorService;
  let panel: DecorPanelComponent;

  const bed = () => decorService.items().find(item => item.id === 'f5')!;
  const stairs = () =>
    decorService.items().find(item => item.id === FLOOR2_STAIRS_ID)!;
  const chair = () => decorService.items().find(item => item.id === 'f11')!;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    decorService = TestBed.inject(DecorService);
    decorService.userLevel.set(20);
    panel = new DecorPanelComponent(decorService);
  });

  it('starts a mouse drag once the pointer moves, and cancels on request', () => {
    panel.onMouseDown(mouseEvent(), bed());
    expect(panel.touchGhostItem).toBeNull();
    panel.onMouseMove(mouseEvent(50));
    expect(panel.touchGhostItem).toBe(bed());

    panel.cancelDrag();
    expect(panel.touchGhostItem).toBeNull();
  });

  it('ignores a drag of a locked item', () => {
    decorService.userLevel.set(1);
    const locked = decorService.items().find(item => item.levelRequired > 1)!;
    const event = mouseEvent();

    panel.onMouseDown(event, locked);
    panel.onMouseMove(mouseEvent(50));

    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(panel.touchGhostItem).toBeNull();
  });

  it('allows dragging Floor 2 stairs on Floor 1, and blocks them on Floor 2', () => {
    expect(panel.isFloorRestricted(stairs())).toBeFalse();
    expect(panel.isBlocked(stairs())).toBeFalse();

    decorService.currentFloor.set(2);
    expect(panel.isFloorRestricted(stairs())).toBeTrue();
    expect(panel.isBlocked(stairs())).toBeTrue();
    expect(panel.isFloorRestricted(chair())).toBeFalse();

    const event = mouseEvent();
    panel.onMouseDown(event, stairs());
    panel.onMouseMove(mouseEvent(50));
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(panel.touchGhostItem).toBeNull();
  });
});

describe('DecorPanelComponent touch hold and scroll', () => {
  const chair: DecorItem = {
    id: 'f11',
    name: 'Chair',
    category: 'furniture',
    imagePath: 'assets/decor/v2/furniture/chair_SE.png',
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
    imagePath: 'assets/decor/v2/furniture/stairs_SE.png',
    levelRequired: 15
  };
  const sofa: DecorItem = {
    id: 'f19',
    name: 'Sofa',
    category: 'furniture',
    imagePath: 'assets/decor/v2/furniture/loungeSofaCorner_SE.png',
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
