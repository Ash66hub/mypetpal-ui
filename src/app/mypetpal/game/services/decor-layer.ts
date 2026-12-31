import * as Phaser from 'phaser';
import { DecorItem } from '../../../core/decor/decor.service';
import {
  isStepBlocked,
  nearestReachableStandable,
  nearestStandable,
  rescueStandable,
  solidBoxes
} from '../grid/collision';
import { BED_SPECS, DECOR_SPECS } from '../grid/decor-manifest';
import { DEPTH, boxKey, depthOf, standingKey } from '../grid/depth-sort';
import {
  DecorView,
  GridBox,
  GridPoint,
  Placement,
  Rotation,
  SpritePart
} from '../grid/grid-types';
import {
  Occupancy,
  OccupancyOptions,
  cellKeysOf,
  isSurfaceItem,
  isTabletopItem,
  offsetBox,
  surfaceLiftPx,
  viewOf
} from '../grid/placement';
import { SPRITE_SCALE, toWorld } from '../grid/room-projection';
import { STAIRWELL_VIEWS } from '../grid/stairwell-manifest';

/** One item in the room. Exists as soon as it's placed, even if its art is still loading. */
export interface PlacedDecor {
  readonly item: DecorItem;
  placement: Placement;
  /** True on Floor 2 for the ground-floor staircase, drawn as a stairwell opening. */
  stairwell?: boolean;
  /** Where it turns around; cleared when it's moved. */
  home?: GridPoint;
  /** Who is tucked in on each pillow, like "dog" or "none_cat" (beds only). */
  tuckedIn?: string;
  /** Being dragged: hidden while its preview follows the pointer. */
  lifted?: boolean;
}

/** The art an item is currently drawn with. */
export interface Look {
  /** The whole picture. */
  key: string;
  /** What the depth-sorted slices are cut from. */
  partsKey: string;
  size: [number, number];
  origin: [number, number];
  parts: SpritePart[];
}

interface DrawnPart {
  owner: PlacedDecor;
  image: Phaser.GameObjects.Image;
  box: GridBox;
  key: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface FallbackShape {
  owner: PlacedDecor;
  graphics: Phaser.GameObjects.Graphics;
  left: number;
  top: number;
  right: number;
  bottom: number;
  depth: number;
}

// A pet's sprite around its centre, in world px.
const PET_BOUNDS = { left: 8, right: 8, up: 14, down: 11 };
const HIT_ALPHA = 10;
/** Slack around thin things like lamps and stools, in world px. */
const HIT_SLACK = 1.5;
const MAX_LOAD_RETRIES = 2;
const RETRY_DELAY_MS = 1500;

export function decorImagePath(
  item: DecorItem,
  rotation: Rotation,
  suffix = '',
  stairwell = false
): string {
  const basePath = stairwell
    ? 'assets/decor/v2/furniture/stairsDown_SE.png'
    : item.imagePath;
  const path = basePath.replace('_SE.png', `_${rotation}${suffix}.png`);
  return path.startsWith('/') ? path : `/${path}`;
}

export function fullTextureKey(
  decorId: string,
  rotation: Rotation,
  stairwell = false
): string {
  return stairwell
    ? `decor:${decorId}:down:${rotation}`
    : `decor:${decorId}:${rotation}`;
}

function activeViewOf(
  decorId: string,
  rotation: Rotation,
  stairwell = false
): DecorView {
  return stairwell ? STAIRWELL_VIEWS[rotation] : viewOf(decorId, rotation);
}

function partsTextureKey(
  decorId: string,
  rotation: Rotation,
  stairwell = false
): string {
  const key = fullTextureKey(decorId, rotation, stairwell);
  return activeViewOf(decorId, rotation, stairwell).layered
    ? `${key}:layers`
    : key;
}

function tuckedTextureKey(
  decorId: string,
  rotation: Rotation,
  who: string
): string {
  return `${fullTextureKey(decorId, rotation)}:${who}`;
}

/** Draws the room's decor and answers questions about it (hits, depth, collisions). */
export class DecorLayer {
  private entries: PlacedDecor[] = [];
  private parts: DrawnPart[] = [];
  private fallbacks: FallbackShape[] = [];
  private solids: GridBox[] | null = null;
  private readonly loading = new Map<string, Promise<boolean>>();
  private readonly retryCounts = new Map<string, number>();
  private readonly retryTimers = new Set<ReturnType<typeof setTimeout>>();
  private occupancyContext?: (except?: PlacedDecor) => OccupancyOptions;
  private reportedLoadFailure = false;
  private destroyed = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onLoadFailure?: () => void
  ) {}

  setOccupancyContext(
    provider: (except?: PlacedDecor) => OccupancyOptions
  ): void {
    this.occupancyContext = provider;
  }

  get all(): readonly PlacedDecor[] {
    return this.entries;
  }

  private elevatedTabletopSet(): Set<Placement> {
    const set = new Set<Placement>();
    for (const entry of this.entries) {
      if (
        isTabletopItem(entry.placement.decorId) &&
        this.surfaceLiftFor(entry.placement, entry) > 0
      ) {
        set.add(entry.placement);
      }
    }
    return set;
  }

  get solidBoxes(): readonly GridBox[] {
    this.solids ??= solidBoxes(
      this.entries.map(entry => entry.placement),
      this.elevatedTabletopSet()
    );
    return this.solids;
  }

  /** World-px vertical lift when `placement` is a small tabletop item sitting on a surface. */
  surfaceLiftFor(placement: Placement, except?: PlacedDecor): number {
    if (!isTabletopItem(placement.decorId)) return 0;
    const [cellKey] = cellKeysOf(placement);
    if (!cellKey) return 0;
    for (const other of this.entries) {
      if (other === except || other.lifted) continue;
      if (!isSurfaceItem(other.placement.decorId)) continue;
      if (cellKeysOf(other.placement).includes(cellKey)) {
        return surfaceLiftPx(other.placement.decorId) * SPRITE_SCALE;
      }
    }
    return 0;
  }

  visualOriginHeight(entry: PlacedDecor): number {
    const { decorId, rotation } = entry.placement;
    const view = activeViewOf(decorId, rotation, !!entry.stairwell);
    return (
      view.origin[1] * SPRITE_SCALE +
      this.surfaceLiftFor(entry.placement, entry)
    );
  }

  occupancy(except?: PlacedDecor): Occupancy {
    return new Occupancy(
      this.entries
        .filter(entry => entry !== except)
        .map(entry => entry.placement),
      this.occupancyContext?.(except)
    );
  }

  add(
    item: DecorItem,
    placement: Placement,
    stairwell = false
  ): PlacedDecor {
    const entry: PlacedDecor = { item, placement, stairwell };
    this.entries.push(entry);
    this.solids = null;
    this.show(entry);
    if (isSurfaceItem(placement.decorId)) this.refreshTabletops();
    return entry;
  }

  update(entry: PlacedDecor, placement: Placement): void {
    const wasSurface = isSurfaceItem(entry.placement.decorId);
    entry.placement = placement;
    this.solids = null;
    this.show(entry);
    if (wasSurface || isSurfaceItem(placement.decorId)) {
      this.refreshTabletops();
    }
  }

  remove(entry: PlacedDecor): void {
    const wasSurface = isSurfaceItem(entry.placement.decorId);
    this.entries = this.entries.filter(other => other !== entry);
    this.solids = null;
    this.erase(entry);
    if (wasSurface) this.refreshTabletops();
  }

  clear(): void {
    this.parts.forEach(part => part.image.destroy());
    this.fallbacks.forEach(fb => fb.graphics.destroy());
    this.parts = [];
    this.fallbacks = [];
    this.entries = [];
    this.solids = null;
    this.retryTimers.forEach(timer => clearTimeout(timer));
    this.retryTimers.clear();
  }

  destroy(): void {
    this.destroyed = true;
    this.clear();
  }

  private refreshTabletops(): void {
    for (const entry of this.entries) {
      if (isTabletopItem(entry.placement.decorId)) {
        this.show(entry);
      }
    }
  }

  /** Hides an item while it's being dragged, even if it gets redrawn meanwhile. */
  setLifted(entry: PlacedDecor, lifted: boolean): void {
    entry.lifted = lifted;
    for (const part of this.parts) {
      if (part.owner === entry) part.image.setAlpha(lifted ? 0 : 1);
    }
    for (const fb of this.fallbacks) {
      if (fb.owner === entry) fb.graphics.setAlpha(lifted ? 0 : 1);
    }
    if (isSurfaceItem(entry.placement.decorId)) {
      this.refreshTabletops();
    }
  }

  isLifted(entry: PlacedDecor): boolean {
    return !!entry.lifted;
  }

  /** The art for an item at some rotation, with whoever is tucked into it. */
  look(decorId: string, rotation: Rotation, entry?: PlacedDecor): Look {
    const stairwell = !!entry?.stairwell;
    if (entry?.tuckedIn && !stairwell) {
      const key = tuckedTextureKey(decorId, rotation, entry.tuckedIn);
      if (this.scene.textures.exists(key)) {
        return { ...BED_SPECS[decorId].views[rotation], key, partsKey: key };
      }
    }
    const { size, origin, parts } = activeViewOf(decorId, rotation, stairwell);
    const key = fullTextureKey(decorId, rotation, stairwell);
    return {
      key,
      partsKey: partsTextureKey(decorId, rotation, stairwell),
      size,
      origin,
      parts
    };
  }

  setTuckedIn(entry: PlacedDecor, who: string | null): void {
    if ((entry.tuckedIn ?? null) === who) return;
    entry.tuckedIn = who ?? undefined;
    if (!who) {
      this.show(entry);
      return;
    }
    void this.loadTuckedIn(entry, who).then(() => {
      if (
        this.destroyed ||
        entry.tuckedIn !== who ||
        !this.entries.includes(entry)
      )
        return;
      this.show(entry);
    });
  }

  isTuckedInShown(entry: PlacedDecor): boolean {
    if (!entry.tuckedIn) return false;
    const { decorId, rotation } = entry.placement;
    const key = tuckedTextureKey(decorId, rotation, entry.tuckedIn);
    return this.parts.some(
      part => part.owner === entry && part.image.texture.key === key
    );
  }

  /** Loads a tucked-in picture in every facing, so the bed can still be turned. Never rejects. */
  loadTuckedIn(entry: PlacedDecor, who: string): Promise<void> {
    const { item } = entry;
    const { name } = BED_SPECS[item.id];
    const folder = item.imagePath.replace(/^\/?(.*\/v2)\/.*$/, '/$1/sleep');
    return this.loadFiles(
      `${item.id}:${who}`,
      DECOR_SPECS[item.id].rotations.map(rotation => ({
        key: tuckedTextureKey(item.id, rotation, who),
        path: `${folder}/${name}_${rotation}_${who}.png`
      }))
    ).then(() => {});
  }

  /** Loads every orientation, so turning an item never waits. Never rejects. */
  load(item: DecorItem, stairwell = false): Promise<void> {
    const loadId = stairwell ? `${item.id}:down` : item.id;
    const files = DECOR_SPECS[item.id].rotations.flatMap(rotation => {
      const key = fullTextureKey(item.id, rotation, stairwell);
      const list = [
        { key, path: decorImagePath(item, rotation, '', stairwell) }
      ];
      if (activeViewOf(item.id, rotation, stairwell).layered) {
        list.push({
          key: `${key}:layers`,
          path: decorImagePath(item, rotation, '.layers', stairwell)
        });
      }
      return list;
    });
    return this.loadFiles(loadId, files).then(() => {});
  }

  private loadFiles(
    id: string,
    files: Array<{ key: string; path: string }>
  ): Promise<boolean> {
    let pending = this.loading.get(id);
    if (pending) return pending;

    const missing = files.filter(file => !this.scene.textures.exists(file.key));
    if (missing.length === 0) return Promise.resolve(true);

    pending = Promise.all(
      missing.map(file => this.loadFile(file.key, file.path))
    ).then(results => {
      const ok = !results.includes(false);
      if (!ok) {
        // Let the next request retry rather than remembering a failed download.
        this.loading.delete(id);
      } else {
        this.retryCounts.delete(id);
      }
      return ok;
    });
    this.loading.set(id, pending);
    return pending;
  }

  private loadFile(key: string, path: string): Promise<boolean> {
    return new Promise(resolve => {
      const loader = this.scene.load;
      const done = `filecomplete-image-${key}`;
      const finish = (loaded: boolean) => {
        loader.off(done, onLoad);
        loader.off('loaderror', onError);
        resolve(loaded);
      };
      const onLoad = () => {
        // The room and pets are pixel art; the decor is smooth and drawn scaled down.
        this.scene.textures
          .get(key)
          .setFilter(Phaser.Textures.FilterMode.LINEAR);
        finish(true);
      };
      const onError = (file: { key: string }) => {
        if (file.key === key) finish(false);
      };
      loader.on(done, onLoad);
      loader.on('loaderror', onError);
      loader.image(key, path);
      if (!loader.isLoading()) loader.start();
    });
  }

  private show(entry: PlacedDecor): void {
    const { decorId, rotation } = entry.placement;
    const stairwell = !!entry.stairwell;
    if (
      this.scene.textures.exists(partsTextureKey(decorId, rotation, stairwell))
    ) {
      this.draw(entry);
      return;
    }
    const loadId = stairwell ? `${entry.item.id}:down` : entry.item.id;
    void this.load(entry.item, stairwell).then(() => {
      if (this.destroyed || !this.entries.includes(entry)) return;
      const { decorId: id, rotation: turned } = entry.placement;
      if (
        this.scene.textures.exists(
          partsTextureKey(id, turned, !!entry.stairwell)
        )
      ) {
        this.draw(entry);
        return;
      }

      // Draw a visible fallback marker so a failed download never leaves an invisible obstacle.
      this.drawFallback(entry);
      if (!this.reportedLoadFailure) {
        this.reportedLoadFailure = true;
        this.onLoadFailure?.();
      }
      const attempts = this.retryCounts.get(loadId) ?? 0;
      if (attempts < MAX_LOAD_RETRIES) {
        this.retryCounts.set(loadId, attempts + 1);
        const timer = setTimeout(
          () => {
            this.retryTimers.delete(timer);
            if (!this.destroyed && this.entries.includes(entry)) {
              this.show(entry);
            }
          },
          RETRY_DELAY_MS * (attempts + 1)
        );
        this.retryTimers.add(timer);
      }
    });
  }

  private erase(entry: PlacedDecor): void {
    this.parts = this.parts.filter(part => {
      if (part.owner !== entry) return true;
      part.image.destroy();
      return false;
    });
    this.fallbacks = this.fallbacks.filter(fb => {
      if (fb.owner !== entry) return true;
      fb.graphics.destroy();
      return false;
    });
  }

  private drawFallback(entry: PlacedDecor): void {
    this.erase(entry);
    const { placement } = entry;
    const spec = DECOR_SPECS[placement.decorId];
    const { cells } = activeViewOf(
      placement.decorId,
      placement.rotation,
      !!entry.stairwell
    );
    const boxes = cells.map(box => offsetBox(box, placement));
    const maxKey = Math.max(...boxes.map(boxKey));
    const depth = spec.flat ? DEPTH.RUG : depthOf(maxKey);
    const graphics = this.scene.add
      .graphics()
      .setDepth(depth)
      .setAlpha(entry.lifted ? 0 : 1);

    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (const [a, b, c, d] of boxes) {
      const pts = [
        toWorld({ u: a, v: b }),
        toWorld({ u: c, v: b }),
        toWorld({ u: c, v: d }),
        toWorld({ u: a, v: d })
      ];
      for (const p of pts) {
        left = Math.min(left, p.x - 2);
        right = Math.max(right, p.x + 2);
        top = Math.min(top, p.y - 6);
        bottom = Math.max(bottom, p.y + 2);
      }
      if (spec.wall) {
        graphics.lineStyle(2.5, 0xc4b5fd, 0.75);
        graphics.lineBetween(pts[0].x, pts[0].y, pts[2].x, pts[2].y);
      } else {
        graphics.fillStyle(0xc4b5fd, 0.35);
        graphics.lineStyle(1, 0xc4b5fd, 0.85);
        const vecs = pts.map(p => new Phaser.Math.Vector2(p.x, p.y));
        graphics.fillPoints(vecs, true);
        graphics.strokePoints(vecs, true);
      }
    }

    this.fallbacks.push({ owner: entry, graphics, left, top, right, bottom, depth });
  }

  private draw(entry: PlacedDecor): void {
    this.erase(entry);
    const { placement } = entry;
    const { decorId, rotation } = placement;
    const spec = DECOR_SPECS[decorId];
    const view = this.look(decorId, rotation, entry);
    const key = view.partsKey;
    const texture = this.scene.textures.get(key);
    const at = toWorld(placement);
    const height = view.size[1];
    const lift = this.surfaceLiftFor(placement, entry);
    const top = at.y - view.origin[1] * SPRITE_SCALE - lift;

    view.parts.forEach((part, index) => {
      const frame = `part${index}`;
      if (!texture.has(frame)) texture.add(frame, 0, part.x, 0, part.w, height);
      const left = at.x + (part.dx - view.origin[0]) * SPRITE_SCALE;
      const box = offsetBox(part.box, placement);
      const sortKey = boxKey(box);

      let depth = depthOf(sortKey) + (lift > 0 ? 1e-4 : 0);
      if (spec.flat) {
        depth = DEPTH.RUG + this.entries.indexOf(entry) * 1e-5; // later rugs on top
      }
      const image = this.scene.add
        .image(left, top, key, frame)
        .setOrigin(0)
        .setScale(SPRITE_SCALE)
        .setDepth(depth)
        .setAlpha(entry.lifted ? 0 : 1);

      this.parts.push({
        owner: entry,
        image,
        box,
        key: sortKey,
        left,
        top,
        right: left + part.w * SPRITE_SCALE,
        bottom: top + height * SPRITE_SCALE
      });
    });
  }

  /** The front-most item drawn at a point, going by its visible pixels (or fallback shape). */
  pick(x: number, y: number): PlacedDecor | null {
    const frontFirst = this.parts
      .slice()
      .sort((a, b) => b.image.depth - a.image.depth);
    const probes = [
      [0, 0],
      [-HIT_SLACK, 0],
      [HIT_SLACK, 0],
      [0, -HIT_SLACK],
      [0, HIT_SLACK]
    ];
    for (const [dx, dy] of probes) {
      const hit = frontFirst.find(part => this.isOpaque(part, x + dx, y + dy));
      if (hit) return hit.owner;
    }

    const fbHit = this.fallbacks
      .slice()
      .sort((a, b) => b.depth - a.depth)
      .find(
        fb =>
          !fb.owner.lifted &&
          x >= fb.left &&
          x <= fb.right &&
          y >= fb.top &&
          y <= fb.bottom
      );
    return fbHit?.owner ?? null;
  }

  private isOpaque(part: DrawnPart, x: number, y: number): boolean {
    if (part.owner.lifted) return false;
    if (x < part.left || x >= part.right || y < part.top || y >= part.bottom) {
      return false;
    }
    const { texture, frame } = part.image;
    const alpha = this.scene.textures.getPixelAlpha(
      Math.floor((x - part.left) / SPRITE_SCALE),
      Math.floor((y - part.top) / SPRITE_SCALE),
      texture.key,
      frame.name
    );
    return alpha !== null && alpha > HIT_ALPHA;
  }

  /** Draw order for a pet at (x, y) with its feet at `foot`. */
  depthForPet(x: number, y: number, foot: GridPoint): number {
    const nearby = this.parts.filter(
      part =>
        !DECOR_SPECS[part.owner.placement.decorId].flat &&
        part.left < x + PET_BOUNDS.right &&
        part.right > x - PET_BOUNDS.left &&
        part.top < y + PET_BOUNDS.down &&
        part.bottom > y - PET_BOUNDS.up
    );
    return depthOf(standingKey(foot, nearby));
  }

  isBlocked(from: GridPoint, to: GridPoint): boolean {
    return isStepBlocked(this.solidBoxes, from, to);
  }

  nearestStandable(at: GridPoint): GridPoint {
    return nearestStandable(this.solidBoxes, at);
  }

  nearestReachableStandable(at: GridPoint): GridPoint | null {
    return nearestReachableStandable(
      this.entries.map(entry => entry.placement),
      this.solidBoxes,
      at,
      true
    );
  }

  rescueStandable(at: GridPoint): GridPoint {
    return rescueStandable(
      this.entries.map(entry => entry.placement),
      this.solidBoxes,
      at
    );
  }
}
