import {
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  inject
} from '@angular/core';
import {
  BagTab,
  ITEMS,
  ITEM_IDS,
  ItemId,
  bagTabOf
} from '../../items/item-catalog';
import type { GameProgress } from '../../progress/game-progress';
import type { AvailableRecipe } from '../../story/story-engine';

/** Everything the pet is carrying, from any world, and what can be made with it. */
@Component({
  selector: 'app-bag-panel',
  standalone: true,
  templateUrl: './bag-panel.component.html',
  styleUrls: ['./bag-panel.component.scss']
})
export class BagPanelComponent implements OnInit, OnDestroy {
  @Input() bag: GameProgress['bag'] = {};
  @Input() recipes: readonly AvailableRecipe[] = [];
  /** The key of the recipe being made. */
  @Input() making: string | null = null;
  @Output() make = new EventEmitter<AvailableRecipe>();
  /** What the pet is holding, like the shovel. */
  @Input() held: ItemId | null = null;
  @Output() use = new EventEmitter<ItemId>();
  @Output() putAway = new EventEmitter<void>();

  public readonly items = ITEMS;
  /** For anything that says something that changes, like the Tide Chart. */
  public now = Date.now();
  private clock: ReturnType<typeof setInterval> | null = null;

  private readonly zone = inject(NgZone);
  private readonly changes = inject(ChangeDetectorRef);

  ngOnInit(): void {
    // Outside Angular, so the rest of the game isn't checked every second; only this panel is, and
    // only while something in it says something that changes
    this.zone.runOutsideAngular(() => {
      this.clock = setInterval(() => {
        const isLive = ITEM_IDS.some(
          id => (this.bag[id] ?? 0) > 0 && ITEMS[id].liveText
        );
        if (!isLive) return;
        this.now = Date.now();
        this.changes.detectChanges();
      }, 1000);
    });
  }

  ngOnDestroy(): void {
    if (this.clock) clearInterval(this.clock);
  }

  /** Which tab is showing: items, or tools. */
  public tab: BagTab = 'items';

  /** What's in the bag, in the tab that's showing. */
  get carried(): ItemId[] {
    return this.carriedIn(this.tab);
  }

  public carriedIn(tab: BagTab): ItemId[] {
    return ITEM_IDS.filter(
      id => (this.bag[id] ?? 0) > 0 && bagTabOf(ITEMS[id]) === tab
    );
  }

  public recipesFor(itemId: ItemId): AvailableRecipe[] {
    return this.recipes.filter(({ recipe }) => recipe.shownWith === itemId);
  }
}
