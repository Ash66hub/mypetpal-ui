import * as Phaser from 'phaser';
import {
  bedWalkedInto,
  findPillow,
  headSpot,
  nearestPillow,
  pillowSpots,
  wakeSpot
} from '../grid/bed';
import { depthOf } from '../grid/depth-sort';
import { GridPoint } from '../grid/grid-types';
import {
  GRID_COLS,
  GRID_ROWS,
  petAtFoot,
  petFoot
} from '../grid/room-projection';
import { DecorLayer, PlacedDecor } from './decor-layer';

const HOP_MS = 380;
const HOP_HEIGHT = 9;
const HEAD_RADIUS = 6.5;
/** How long a continuous push into a bed must hold before tucking in, filtering out diagonal key stagger (M2). */
const SUSTAINED_PUSH_MS = 135;
const DOUBLE_TAP_WINDOW_MS = 450;
/** The game's idle "Zzz" cloud, filled in. Its tail points down-left at the head. */
const ZZZ = {
  texture: 'sleep-cloud',
  scale: 0.104,
  x: 4,
  y: -4,
  bob: 1.2,
  periodMs: 420,
  depth: 26
};

export function createSleepCloud(
  scene: Phaser.Scene,
  x = 0,
  y = 0
): Phaser.GameObjects.Image {
  scene.textures
    ?.get?.(ZZZ.texture)
    ?.setFilter?.(Phaser.Textures.FilterMode.LINEAR);
  return scene.add
    .image(x, y, ZZZ.texture)
    .setOrigin(0.08, 0.87)
    .setScale(ZZZ.scale)
    .setDepth(ZZZ.depth);
}

export function sleepCloudBob(scene: Phaser.Scene): number {
  return Math.sin((scene.time?.now ?? 0) / ZZZ.periodMs) * ZZZ.bob;
}
const EMPTY = 'none';

/** Screen directions in grid space. */
const HEADINGS: Record<string, GridPoint> = {
  up: { u: -1, v: -1 },
  down: { u: 1, v: 1 },
  left: { u: -1, v: 1 },
  right: { u: 1, v: -1 },
  'up-left': { u: -1, v: 0 },
  'up-right': { u: 0, v: -1 },
  'down-left': { u: 0, v: 1 },
  'down-right': { u: 1, v: 0 }
};

export interface BedtimePet {
  id: string;
  sprite: Phaser.GameObjects.Sprite;
  local: boolean;
}

interface Sleeper {
  pet: BedtimePet;
  bed: PlacedDecor;
  pillow: number;
}

interface Hooks {
  /** Everyone who could be in a bed on this floor. */
  pets(): BedtimePet[];
  /** The local pet has landed somewhere new: persist and share it. */
  moved(): void;
  tuckedIn(): void;
  bedFull(): void;
  trapped?(): void;
}

function petKind(sprite: Phaser.GameObjects.Sprite): 'cat' | 'dog' {
  return sprite.texture.key.startsWith('Cat') ? 'cat' : 'dog';
}

/**
 * Getting the local pet in and out of bed, and drawing anyone (local or remote) who is in one.
 * Who is asleep is worked out from positions alone; see grid/bed.ts.
 */
export class Bedtime {
  /** The bed the local pet is in, so it can be carried along when that bed moves. */
  private mine: { bed: PlacedDecor; pillow: number } | null = null;
  private sleepers: Sleeper[] = [];
  private hop: Phaser.Tweens.Tween | null = null;
  /** After waking, a key that's still held mustn't walk straight back into bed. */
  private waitForRelease = false;
  /** Tracks continuous or repeated pushes into a bed so brushing past diagonally never tucks in. */
  private pendingPush: {
    bed: PlacedDecor;
    startedAt: number;
    taps: number;
    releasedBetween: boolean;
  } | null = null;
  private readonly hidden = new Set<Phaser.GameObjects.Sprite>();
  private readonly clouds = new Map<PlacedDecor, Phaser.GameObjects.Image>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: DecorLayer,
    private readonly pet: Phaser.GameObjects.Sprite,
    private readonly hooks: Hooks
  ) {}

  get isHopping(): boolean {
    return this.hop !== null;
  }

  get isAsleep(): boolean {
    return this.mine !== null && this.hop === null;
  }

  /** In bed, or on the way in or out. */
  get isBusy(): boolean {
    return this.mine !== null || this.hop !== null;
  }

  isInBed(pet: Phaser.GameObjects.Sprite): boolean {
    return findPillow(this.layer.all, petFoot(pet.x, pet.y)) !== null;
  }

  inputReleased(): void {
    this.waitForRelease = false;
    if (this.pendingPush) {
      if (Date.now() - this.pendingPush.startedAt > DOUBLE_TAP_WINDOW_MS) {
        this.pendingPush = null;
      } else {
        this.pendingPush.releasedBetween = true;
      }
    }
  }

  /**
   * Starts getting into bed if this step walks into one.
   * Returns `true` when the step was consumed (either holding against the bed or hopping into it)
   * so the pet doesn't slide sideways off narrow bed ends while confirming intent.
   */
  tryTuckIn(from: GridPoint, to: GridPoint, immediate = false): boolean {
    if (this.isBusy || this.waitForRelease) return false;
    const bed = bedWalkedInto(this.layer.all, from, to);
    if (!bed) {
      this.pendingPush = null;
      return false;
    }

    const now = Date.now();
    if (!immediate) {
      if (
        !this.pendingPush ||
        this.pendingPush.bed !== bed ||
        (this.pendingPush.releasedBetween &&
          now - this.pendingPush.startedAt > DOUBLE_TAP_WINDOW_MS)
      ) {
        this.pendingPush = {
          bed,
          startedAt: now,
          taps: 1,
          releasedBetween: false
        };
        return true;
      }

      if (this.pendingPush.releasedBetween) {
        this.pendingPush.taps += 1;
        this.pendingPush.releasedBetween = false;
      }

      const heldMs = now - this.pendingPush.startedAt;
      if (heldMs < SUSTAINED_PUSH_MS && this.pendingPush.taps < 2) {
        return true;
      }
    }
    this.pendingPush = null;

    const taken = new Set<number>();
    for (const { id, sprite, local } of this.hooks.pets()) {
      if (local || !id) continue;
      const spot = findPillow([bed], petFoot(sprite.x, sprite.y));
      if (spot) taken.add(spot.pillow);
    }
    const pillow = nearestPillow(bed.placement, from, taken);
    if (pillow === null) {
      this.waitForRelease = true;
      this.hooks.bedFull();
      return true;
    }

    const variant = pillowSpots(bed.placement).map((_, index) =>
      index === pillow ? petKind(this.pet) : EMPTY
    );
    void this.layer.loadTuckedIn(bed, variant.join('_')); // ready by the time it lands
    this.mine = { bed, pillow };
    this.hopTo(
      () => petAtFoot(pillowSpots(bed.placement)[pillow]),
      () => this.hooks.tuckedIn()
    );
    return true;
  }

  /** Gets up, on the side nearest `direction` that isn't blocked (never through walls). */
  wake(direction?: string): void {
    if (!this.mine || this.hop) return;
    const { bed, pillow } = this.mine;
    const lying = pillowSpots(bed.placement)[pillow];
    const out =
      wakeSpot(
        bed.placement,
        pillow,
        this.layer.all.map(entry => entry.placement),
        this.layer.solidBoxes,
        direction ? HEADINGS[direction] : undefined
      ) ?? this.layer.nearestReachableStandable(lying);

    if (!out) {
      this.waitForRelease = true;
      this.hooks.trapped?.();
      return;
    }

    this.mine = null;
    this.waitForRelease = true;
    this.show(this.pet);
    this.hopTo(() => petAtFoot(out));
  }

  /** True if (x, y) is directly on the local pet's visible sleeping head (and not covered or closer to a bedmate). */
  isOnOwnHead(x: number, y: number): boolean {
    if (!this.mine || this.hop) return false;
    const { bed, pillow } = this.mine;
    const ownHead = headSpot(bed.placement, pillow);
    const ownDist = Math.hypot(x - ownHead.x, y - ownHead.y);
    if (ownDist > HEAD_RADIUS) return false;

    // If a wall or tall item is drawn in front of the bed at (x, y), let the click hit that item instead.
    const picked = this.layer.pick(x, y);
    if (picked && picked !== bed) return false;

    // In a double bed, don't wake the local pet if the tap was closer to the other sleeper's head.
    for (const sleeper of this.sleepers) {
      if (sleeper.bed === bed && sleeper.pillow !== pillow) {
        const otherHead = headSpot(bed.placement, sleeper.pillow);
        if (Math.hypot(x - otherHead.x, y - otherHead.y) < ownDist) {
          return false;
        }
      }
    }
    return true;
  }

  /** Every frame, once the room's layout is in. */
  update(): void {
    if (!this.hop) this.followBed();

    const pets = this.hooks.pets();
    const asleep: Sleeper[] = [];
    for (const pet of [...pets].sort((a, b) => a.id.localeCompare(b.id))) {
      if (pet.local && this.hop) continue;
      if (!pet.sprite.active) continue;
      const spot = findPillow(
        this.layer.all,
        petFoot(pet.sprite.x, pet.sprite.y)
      );
      if (!spot) continue;
      if (
        asleep.some(
          other => other.bed === spot.bed && other.pillow === spot.pillow
        )
      ) {
        // Two pets took one pillow at the same moment: every client gives it to the same one.
        if (pet.local) this.wake();
        continue;
      }
      asleep.push({ pet, ...spot });
    }
    this.sleepers = asleep;
    this.draw();
  }

  /** Keeps the local pet on its pillow as the bed moves, turns or goes away. */
  private followBed(): void {
    const foot = petFoot(this.pet.x, this.pet.y);
    const local = this.hooks.pets().some(pet => pet.local);
    if (!local) return;

    if (!this.mine || !this.layer.all.includes(this.mine.bed)) {
      const spot = findPillow(this.layer.all, foot); // just loaded, or the layout was redrawn
      if (spot) {
        this.mine = spot;
        return;
      }
      if (!this.mine) return;
      this.mine = null; // the bed is gone
      this.show(this.pet);
      const free = petAtFoot(this.layer.rescueStandable(foot));
      this.pet.setPosition(free.x, free.y);
      this.hooks.moved();
      return;
    }

    const spot = pillowSpots(this.mine.bed.placement)[this.mine.pillow];
    if (Math.abs(spot.u - foot.u) + Math.abs(spot.v - foot.v) < 1e-3) return;
    const { x, y } = petAtFoot(spot);
    this.pet.setPosition(x, y);
    this.hooks.moved();
  }

  private hopTo(
    target: () => { x: number; y: number },
    landed?: () => void
  ): void {
    const { x, y } = this.pet;
    this.scene.tweens.killTweensOf(this.pet);
    this.pet.anims.stop();
    let completed = false;
    const hop = this.scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: HOP_MS,
      ease: 'Sine.easeInOut',
      onUpdate: tween => {
        const t = tween.getValue() ?? 0;
        const end = target();
        this.pet.setPosition(
          x + (end.x - x) * t,
          y + (end.y - y) * t - Math.sin(Math.PI * t) * HOP_HEIGHT
        );
      },
      onComplete: () => {
        completed = true;
        this.hop = null;
        const end = target();
        this.pet.setPosition(end.x, end.y);
        this.hooks.moved();
        landed?.();
      }
    });
    if (!completed) {
      this.hop = hop;
    }
  }

  /** While hopping, the pet is above all the furniture. */
  depthWhileHopping(): number {
    return depthOf(GRID_COLS + GRID_ROWS + 1);
  }

  private draw(): void {
    for (const bed of this.layer.all) {
      const inBed = this.sleepers.filter(sleeper => sleeper.bed === bed);
      if (!inBed.length) {
        this.layer.setTuckedIn(bed, null);
        continue;
      }
      const who = pillowSpots(bed.placement).map((_, pillow) => {
        const sleeper = inBed.find(other => other.pillow === pillow);
        return sleeper ? petKind(sleeper.pet.sprite) : EMPTY;
      });
      this.layer.setTuckedIn(bed, who.join('_'));
    }

    // The standing sprite stays until the tucked-in picture is actually on screen.
    const shown = this.sleepers.filter(sleeper =>
      this.layer.isTuckedInShown(sleeper.bed)
    );
    for (const sprite of this.hidden) {
      if (!shown.some(sleeper => sleeper.pet.sprite === sprite))
        this.show(sprite);
    }
    const heads = new Map<PlacedDecor, { x: number; y: number }>();
    for (const { pet, bed, pillow } of shown) {
      this.hidden.add(pet.sprite);
      pet.sprite.setVisible(false);
      (pet.sprite as any).shadow?.setVisible(false);
      if (this.layer.isLifted(bed)) continue;

      // One cloud per bed, from the higher head: two would sit on top of each other.
      const head = headSpot(bed.placement, pillow);
      const higher = heads.get(bed);
      if (!higher || head.y < higher.y) heads.set(bed, head);
    }
    this.drawClouds(heads);
  }

  private drawClouds(
    heads: ReadonlyMap<PlacedDecor, { x: number; y: number }>
  ): void {
    const bob = sleepCloudBob(this.scene);
    heads.forEach((head, bed) => {
      let cloud = this.clouds.get(bed);
      if (!cloud) {
        cloud = createSleepCloud(this.scene);
        this.clouds.set(bed, cloud);
      }
      cloud.setPosition(head.x + ZZZ.x, head.y + ZZZ.y + bob);
    });
    this.clouds.forEach((cloud, bed) => {
      if (heads.has(bed)) return;
      cloud.destroy();
      this.clouds.delete(bed);
    });
  }

  private show(sprite: Phaser.GameObjects.Sprite): void {
    if (!this.hidden.delete(sprite) || !sprite.active) return;
    sprite.setVisible(true);
    (sprite as any).shadow?.setVisible(true);
  }

  destroy(): void {
    this.hop?.remove();
    this.hop = null;
    this.mine = null;
    this.pendingPush = null;
    this.clouds.forEach(cloud => cloud.destroy());
    this.clouds.clear();
    [...this.hidden].forEach(sprite => this.show(sprite));
  }
}
