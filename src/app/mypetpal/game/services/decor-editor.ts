import * as Phaser from 'phaser';
import { DecorItem } from '../../../core/decor/decor.service';
import { DECOR_SPECS } from '../grid/decor-manifest';
import { DEPTH } from '../grid/depth-sort';
import { GridBox, GridPoint, Placement, Rotation } from '../grid/grid-types';
import {
  Resolved,
  homeOf,
  nextRotation,
  offsetBox,
  resolvePlacement,
  rotatePlacement,
  viewOf
} from '../grid/placement';
import {
  GRID_COLS,
  GRID_ROWS,
  SPRITE_SCALE,
  toGrid,
  toWorld
} from '../grid/room-projection';
import { DecorLayer, PlacedDecor } from './decor-layer';

const COLOUR = {
  valid: 0x4ade80,
  invalid: 0xef4444,
  selected: 0xa78bfa,
  line: 0xffffff,
  shade: 0x1a1030
} as const;
const GRID_FADE_MS = 160;
const FLASH_MS = 380;
const GHOST_ALPHA = { valid: 0.82, invalid: 0.4 };
const MOVED_FROM_ALPHA = 0.22;
/**
 * Name this frame whenever a whole sprite is wanted. DecorLayer adds slices to the same
 * textures, and Phaser makes the first slice added a texture's default frame.
 */
const WHOLE_IMAGE = '__BASE';

interface Drag {
  item: DecorItem;
  /** Set when moving something that's already in the room. */
  entry?: PlacedDecor;
  rotation: Rotation;
  /** From the pointer to the footprint centre, so a grabbed item doesn't jump. */
  grab: GridPoint;
  pointer: { x: number; y: number } | null;
  resolved: Resolved | null;
  /** The item limit has been reached. */
  blocked: boolean;
}

/**
 * The editing visuals: grid, snapped ghost, footprint and selection.
 * Colour is drawn with Graphics because the CANVAS renderer ignores sprite tints.
 */
export class DecorEditor {
  private readonly grid: Phaser.GameObjects.Graphics;
  private readonly footprint: Phaser.GameObjects.Graphics;
  private readonly outline: Phaser.GameObjects.Graphics;
  private readonly ghost: Phaser.GameObjects.Image;
  /** The faded copy left where a moved item came from. */
  private readonly movedFrom: Phaser.GameObjects.Image;
  private drag: Drag | null = null;
  private selection: PlacedDecor | null = null;
  private flashTimer: Phaser.Time.TimerEvent | null = null;
  private gridShown = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: DecorLayer
  ) {
    this.grid = scene.add.graphics().setDepth(DEPTH.GRID).setAlpha(0);
    this.footprint = scene.add.graphics().setDepth(DEPTH.FOOTPRINT);
    this.outline = scene.add.graphics().setDepth(DEPTH.GHOST + 0.1);
    this.ghost = scene.add
      .image(0, 0, '__DEFAULT')
      .setOrigin(0)
      .setScale(SPRITE_SCALE)
      .setDepth(DEPTH.GHOST)
      .setVisible(false);
    this.movedFrom = scene.add
      .image(0, 0, '__DEFAULT')
      .setScale(SPRITE_SCALE)
      .setDepth(DEPTH.OBJECTS - 0.1)
      .setVisible(false);
    this.drawGrid();
  }

  get isDragging(): boolean {
    return this.drag !== null;
  }

  get isMoving(): boolean {
    return !!this.drag?.entry;
  }

  get selected(): PlacedDecor | null {
    return this.selection;
  }

  select(entry: PlacedDecor | null): void {
    this.selection = entry;
    this.render();
  }

  startNew(item: DecorItem, blocked: boolean): void {
    this.cancel();
    this.drag = {
      item,
      rotation: 'SE',
      grab: { u: 0, v: 0 },
      pointer: null,
      resolved: null,
      blocked
    };
    void this.layer.load(item).then(() => {
      if (this.drag?.item === item) this.render();
    });
  }

  startMove(entry: PlacedDecor, x: number, y: number): void {
    this.cancel();
    const from = toGrid(x, y);
    const { rotation, u, v } = entry.placement;
    this.drag = {
      item: entry.item,
      entry,
      rotation,
      grab: { u: u - from.u, v: v - from.v },
      pointer: null,
      resolved: null,
      blocked: false
    };
    // Fade one whole image: fading the slices would show where they overlap.
    this.layer.setLifted(entry, true);
    this.showWhole(this.movedFrom, entry.placement, MOVED_FROM_ALPHA, entry);
    this.moveTo({ x, y });
  }

  /** `null` means the pointer has left the game. Returns whether it could drop here. */
  moveTo(pointer: { x: number; y: number } | null): boolean {
    const drag = this.drag;
    if (!drag) return false;
    drag.pointer = pointer;
    drag.resolved = null;
    if (pointer) {
      const { u, v } = toGrid(pointer.x, pointer.y);
      const resolved = resolvePlacement(
        drag.item.id,
        drag.rotation,
        { u: u + drag.grab.u, v: v + drag.grab.v },
        this.layer.occupancy(drag.entry)
      );
      drag.resolved = { ...resolved, valid: resolved.valid && !drag.blocked };
    }
    this.showGrid(!!pointer);
    this.render();
    return !!drag.resolved?.valid;
  }

  rotateDrag(): boolean {
    const drag = this.drag;
    if (!drag) return false;
    drag.rotation = nextRotation(drag.item.id, drag.rotation);
    // Turn around the footprint's centre rather than the point that was grabbed.
    return this.moveTo(drag.pointer);
  }

  /** Ends the drag, returning where it landed. */
  drop(): {
    item: DecorItem;
    entry?: PlacedDecor;
    resolved: Resolved | null;
  } | null {
    const drag = this.drag;
    if (!drag) return null;
    this.cancel();
    const { item, entry, resolved } = drag;
    if (resolved && !resolved.valid) this.flash(resolved.placement);
    return { item, entry, resolved };
  }

  cancel(): void {
    const drag = this.drag;
    if (!drag) return;
    this.drag = null;
    if (drag.entry) this.layer.setLifted(drag.entry, false);
    this.movedFrom.setVisible(false);
    this.showGrid(false);
    this.render();
  }

  /** Turns an item in place; false (with a red flash) if there's no room. */
  rotate(entry: PlacedDecor): boolean {
    entry.home ??= homeOf(entry.placement);
    const turned = rotatePlacement(
      entry.placement,
      this.layer.occupancy(entry),
      entry.home
    );
    if (!turned) {
      this.flash(entry.placement);
      return false;
    }
    this.layer.update(entry, turned);
    this.render();
    return true;
  }

  flash(placement: Placement): void {
    this.flashTimer?.remove(false);
    this.footprint.clear();
    this.outline.clear();
    this.highlight(placement, COLOUR.invalid, 0.55);
    this.flashTimer = this.scene.time.delayedCall(FLASH_MS, () => {
      this.flashTimer = null;
      this.render();
    });
  }

  reset(): void {
    this.cancel();
    this.flashTimer?.remove(false);
    this.flashTimer = null;
    this.select(null);
  }

  private render(): void {
    if (this.flashTimer && !this.drag) return;
    this.footprint.clear();
    this.outline.clear();
    this.ghost.setVisible(false);

    const drag = this.drag;
    if (drag) {
      if (!drag.resolved) return;
      const { placement, valid } = drag.resolved;
      this.highlight(placement, valid ? COLOUR.valid : COLOUR.invalid, 0.42);
      const alpha = valid ? GHOST_ALPHA.valid : GHOST_ALPHA.invalid;
      this.showWhole(this.ghost, placement, alpha, drag.entry);
    } else if (this.selection) {
      this.highlight(this.selection.placement, COLOUR.selected, 0.3);
    }
  }

  private showWhole(
    image: Phaser.GameObjects.Image,
    placement: Placement,
    alpha: number,
    entry?: PlacedDecor
  ): void {
    const { decorId, rotation } = placement;
    const { key, origin } = this.layer.look(decorId, rotation, entry);
    if (!this.scene.textures.exists(key)) return;
    const at = toWorld(placement);
    const lift = this.layer.surfaceLiftFor(placement, entry);
    image
      .setTexture(key, WHOLE_IMAGE)
      .setOrigin(0)
      .setPosition(
        at.x - origin[0] * SPRITE_SCALE,
        at.y - origin[1] * SPRITE_SCALE - lift
      )
      .setAlpha(alpha)
      .setVisible(true);
  }

  private highlight(placement: Placement, colour: number, fill: number): void {
    const { cells } = viewOf(placement.decorId, placement.rotation);
    const boxes = cells.map(box => offsetBox(box, placement));

    if (DECOR_SPECS[placement.decorId].wall) {
      this.footprint.lineStyle(3, colour, fill + 0.3);
      this.outline.lineStyle(1, colour, 0.95);
      for (const [a, b, c, d] of boxes) {
        this.line(this.footprint, { u: a, v: b }, { u: c, v: d });
        this.line(this.outline, { u: a, v: b }, { u: c, v: d });
      }
      return;
    }

    this.footprint.fillStyle(colour, fill);
    for (const [a, b, c, d] of boxes) {
      this.footprint.fillPoints(
        [
          toWorld({ u: a, v: b }),
          toWorld({ u: c, v: b }),
          toWorld({ u: c, v: d }),
          toWorld({ u: a, v: d })
        ].map(p => new Phaser.Math.Vector2(p.x, p.y)),
        true
      );
    }

    // Just the outside edge of the footprint.
    this.outline.lineStyle(0.7, colour, 0.9);
    const has = (box: GridBox) =>
      boxes.some(other => other.every((value, i) => value === box[i]));
    for (const [a, b, c, d] of boxes) {
      if (!has([a - 1, b, c - 1, d]))
        this.line(this.outline, { u: a, v: b }, { u: a, v: d });
      if (!has([a + 1, b, c + 1, d]))
        this.line(this.outline, { u: c, v: b }, { u: c, v: d });
      if (!has([a, b - 1, c, d - 1]))
        this.line(this.outline, { u: a, v: b }, { u: c, v: b });
      if (!has([a, b + 1, c, d + 1]))
        this.line(this.outline, { u: a, v: d }, { u: c, v: d });
    }
  }

  private line(
    graphics: Phaser.GameObjects.Graphics,
    from: GridPoint,
    to: GridPoint
  ): void {
    const a = toWorld(from);
    const b = toWorld(to);
    graphics.lineBetween(a.x, a.y, b.x, b.y);
  }

  private drawGrid(): void {
    // A dark line under the light one reads on both the pale and the dark floors.
    for (const tile of [false, true]) {
      for (const [colour, width, alpha] of [
        [COLOUR.shade, tile ? 0.75 : 0.5, tile ? 0.16 : 0.07],
        [COLOUR.line, tile ? 0.4 : 0.3, tile ? 0.38 : 0.2]
      ]) {
        this.grid.lineStyle(width, colour, alpha);
        for (let u = 0; u <= GRID_COLS; u++) {
          if ((u % 2 === 0) === tile)
            this.line(this.grid, { u, v: 0 }, { u, v: GRID_ROWS });
        }
        for (let v = 0; v <= GRID_ROWS; v++) {
          if ((v % 2 === 0) === tile)
            this.line(this.grid, { u: 0, v }, { u: GRID_COLS, v });
        }
      }
    }
  }

  private showGrid(shown: boolean): void {
    if (shown === this.gridShown) return;
    this.gridShown = shown;
    this.scene.tweens.killTweensOf(this.grid);
    this.scene.tweens.add({
      targets: this.grid,
      alpha: shown ? 1 : 0,
      duration: GRID_FADE_MS
    });
  }
}
