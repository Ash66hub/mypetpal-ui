import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ITEMS, ITEM_IDS, ItemId } from '../../items/item-catalog';
import type { GameProgress } from '../../progress/game-progress';
import type { AvailableRecipe } from '../../story/story-engine';

/** Everything the pet is carrying, from any world, and what can be made with it. */
@Component({
  selector: 'app-bag-panel',
  standalone: true,
  templateUrl: './bag-panel.component.html',
  styleUrls: ['./bag-panel.component.scss']
})
export class BagPanelComponent {
  @Input() bag: GameProgress['bag'] = {};
  @Input() recipes: readonly AvailableRecipe[] = [];
  /** The key of the recipe being made. */
  @Input() making: string | null = null;
  @Output() make = new EventEmitter<AvailableRecipe>();

  public readonly items = ITEMS;

  get carried(): ItemId[] {
    return ITEM_IDS.filter(id => (this.bag[id] ?? 0) > 0);
  }

  public recipesFor(itemId: ItemId): AvailableRecipe[] {
    return this.recipes.filter(({ recipe }) => recipe.shownWith === itemId);
  }
}
