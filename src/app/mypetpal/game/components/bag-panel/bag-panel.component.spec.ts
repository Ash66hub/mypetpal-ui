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

  describe('tabs', () => {
    const names = () =>
      [...element().querySelectorAll('.item-name')].map(
        name => name.textContent
      );
    const tabs = () => [
      ...element().querySelectorAll<HTMLButtonElement>('.bag-tabs button')
    ];

    it('keeps tools apart from items, with how many are in each', () => {
      show({ stories: {}, bag: { wood: 4, shovel: 1, 'tide-chart': 1 } });
      expect(names()).toEqual(['Wood']);
      expect(tabs().map(tab => tab.textContent?.trim())).toEqual([
        jasmine.stringContaining('Items (1)'),
        jasmine.stringContaining('Tools (2)')
      ]);
      tabs()[1].click();
      fixture.detectChanges();
      expect(names()).toEqual(['Shovel', 'Tide Chart']);
    });

    it('offers to use the shovel, or put it away while it is out', () => {
      const used: string[] = [];
      fixture.componentInstance.use.subscribe(id => used.push(id));
      fixture.componentInstance.putAway.subscribe(() => used.push('away'));
      show({ stories: {}, bag: { shovel: 1 } });
      tabs()[1].click();
      fixture.detectChanges();
      const button = () =>
        element().querySelector<HTMLButtonElement>('.make-btn')!;
      expect(button().textContent?.trim()).toBe('Use Shovel');
      button().click();
      fixture.componentRef.setInput('held', 'shovel');
      fixture.detectChanges();
      expect(button().textContent?.trim()).toBe('Put Away');
      button().click();
      expect(used).toEqual(['shovel', 'away']);
    });

    it('says when a tab is empty', () => {
      show({ stories: {}, bag: { wood: 1 } });
      tabs()[1].click();
      fixture.detectChanges();
      expect(element().querySelector('.empty')?.textContent).toContain(
        'No tools yet'
      );
    });
  });
});
