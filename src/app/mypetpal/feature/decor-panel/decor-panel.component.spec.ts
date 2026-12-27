import { signal } from '@angular/core';
import { DecorPanelComponent } from './decor-panel.component';
import { DecorItem, FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';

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
