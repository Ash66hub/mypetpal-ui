import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GameProgress } from '../../progress/game-progress';
import { availableRecipes } from '../../story/story-engine';
import { TEST_STORY } from '../../story/story-test-data';
import { BagPanelComponent } from './bag-panel.component';

describe('BagPanelComponent', () => {
  let fixture: ComponentFixture<BagPanelComponent>;
  const element = (): HTMLElement => fixture.nativeElement;

  const show = (progress: GameProgress, level = 3) => {
    fixture.componentRef.setInput('bag', progress.bag);
    fixture.componentRef.setInput(
      'recipes',
      availableRecipes([TEST_STORY], progress, level)
    );
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(BagPanelComponent);
  });

  it('shows what is carried, with a count for things there can be many of', () => {
    show({ stories: {}, bag: { wood: 4, ring: 1, boat: 0 } });
    const shown = [...element().querySelectorAll('.item-name')].map(
      name => name.textContent
    );
    expect(shown).toEqual(['Ring', 'Wood']);
    expect(
      [...element().querySelectorAll('.item-count')].map(c => c.textContent)
    ).toEqual(['x4']);
  });

  it('says when it is empty', () => {
    show({ stories: {}, bag: {} });
    expect(element().querySelector('.empty')).not.toBeNull();
  });

  it('offers a recipe with its item, once it can be made', () => {
    const make = jasmine.createSpy('make');
    fixture.componentInstance.make.subscribe(make);
    const button = () =>
      element().querySelector<HTMLButtonElement>(
        '[data-item="ring"] .make-btn'
      )!;

    show({ stories: { test: 'Found' }, bag: { ring: 1, wood: 1 } });
    expect(button().disabled).toBeTrue();
    show({ stories: { test: 'Found' }, bag: { ring: 1, wood: 2 } });
    button().click();
    expect(make.calls.mostRecent().args[0].key).toBe('test/Built');
  });
});
