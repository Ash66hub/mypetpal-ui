import { ITEMS, ItemId } from '../items/item-catalog';
import {
  GameProgress,
  hasReached,
  quantityOf
} from '../progress/game-progress';
import { tideAt } from '../world/tide';
import type { TilePoint } from '../world/world-map';
import type { FindRule, StoryDefinition, TileArea } from './story-types';

/** Decides what the pet finds as it walks from one tile to the next, by a story's find rules. */
export class GroundSearch {
  /** How many tiles each rule has gone without a find. */
  private readonly misses = new Map<FindRule, number>();
  private readonly searchedAt = new Map<FindRule, Map<string, number>>();

  constructor(
    private readonly story: StoryDefinition,
    private readonly random: () => number = Math.random
  ) {}

  /** `ground` is the kind of tile it is, as a WorldTile; `using`, what the pet is holding. */
  search(
    tile: TilePoint,
    ground: number,
    progress: GameProgress,
    now: number,
    using: ItemId | null = null
  ): FindRule | null {
    return (
      this.story.finds?.find(
        rule =>
          rule.tile === ground &&
          (!rule.area || isInArea(tile, rule.area)) &&
          (!rule.tide || rule.tide === tideAt(now)) &&
          (!rule.using || rule.using === using) &&
          this.isActive(rule, progress) &&
          this.isRested(rule, tile, now) &&
          this.roll(rule)
      ) ?? null
    );
  }

  private isActive(rule: FindRule, progress: GameProgress): boolean {
    if (rule.from && !hasReached(progress, this.story, rule.from)) return false;
    if (rule.until && hasReached(progress, this.story, rule.until))
      return false;
    if (!('itemId' in rule)) return true;
    const room = ITEMS[rule.itemId].maxQuantity ?? 1;
    return (
      quantityOf(progress, rule.itemId) < Math.min(rule.enough ?? room, room)
    );
  }

  private isRested(
    rule: FindRule,
    { col, row }: TilePoint,
    now: number
  ): boolean {
    if (!rule.restMs) return true;
    const searched = this.searchedAt.get(rule) ?? new Map<string, number>();
    this.searchedAt.set(rule, searched);
    const key = `${col},${row}`;
    const last = searched.get(key);
    if (last !== undefined && now - last < rule.restMs) return false;
    searched.set(key, now);
    return true;
  }

  private roll(rule: FindRule): boolean {
    const tries = (this.misses.get(rule) ?? 0) + 1;
    const found = tries >= rule.guaranteedBy || this.random() < rule.chance;
    this.misses.set(rule, found ? 0 : tries);
    return found;
  }
}

function isInArea({ col, row }: TilePoint, { from, to }: TileArea): boolean {
  return col >= from.col && col <= to.col && row >= from.row && row <= to.row;
}
