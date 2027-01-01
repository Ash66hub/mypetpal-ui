import * as Phaser from 'phaser';
import {
  SOLID_TILES,
  TREE_COLLIDER,
  FENCE_E,
  FENCE_N,
  FENCE_W,
  FENCE_WOOD_BOTTOM,
  fenceColliders,
  isFenceTile,
  WORLD_SPAWN_FROM_HOUSE,
  WORLD_TILE_SIZE,
  WorldLayers,
  WorldTile,
  buildWorldLayers,
  TilePoint,
  tileAt,
  tileCenter
} from './world-map';
import {
  WORLD_LEAF_KEY,
  WORLD_TILESET_KEY,
  ensureGrassEffects,
  ensureWorldTileset,
  setTallGrassLean
} from './world-tiles';
import {
  Facing,
  NPC_REGREET_MS,
  WORLD_NPCS,
  WorldNpc,
  facingToward,
  noticesPet,
  npcFeet
} from './npcs';
import {
  NPC_FACING_FRAMES,
  ensureNpcTexture,
  npcTextureKey
} from './npc-sprites';

export const WORLD_SCENE_KEY = 'WorldScene';

/** Events WorldScene emits on its `events` emitter for the game component to handle. */
export const WORLD_EVENTS = {
  /** The pet walked up into the house's front door. */
  EnterHouse: 'world-enter-house',
  /** The pet moved (throttled while walking) or stopped; payload is a WorldMovedEvent. */
  Moved: 'world-moved',
  /** A character greeted the pet; payload is { npcId, text }. */
  NpcGreeted: 'world-npc-greeted',
  /** Pinch-to-zoom changed the camera zoom; payload is the new zoom number. */
  ZoomChanged: 'world-zoom-changed'
} as const;

/** Draws a speech bubble above `anchor` (the game passes ChatService.renderChatBubble). */
export type RenderBubble = (
  scene: Phaser.Scene,
  text: string,
  anchor: Phaser.GameObjects.Sprite,
  bubbles: Phaser.GameObjects.Container[]
) => void;

interface PlacedNpc {
  def: WorldNpc;
  sprite: Phaser.GameObjects.Sprite;
  feet: { x: number; y: number };
  bubbles: Phaser.GameObjects.Container[];
  /** Whether the pet was noticed last frame (greetings happen when it's first noticed). */
  noticing: boolean;
  lastGreetAt: number;
  greetingCount: number;
  turnBack: Phaser.Time.TimerEvent | null;
}

export interface WorldMovedEvent {
  x: number;
  y: number;
  stopped: boolean;
}

export interface WorldSceneData {
  /** Texture key of the pet's sprite sheet (already loaded by the house scene). */
  petTextureKey: string;
  /** Where to put the pet (sprite position), or null to come out of the house's front door. */
  spawn: { x: number; y: number } | null;
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  /** Whether the camera follows the pet (the HUD's lock button); unlocked lets you drag to pan. */
  cameraLocked?: boolean;
  fadeMs: number;
  /** Joystick state at the moment the pet walked out, so a held joystick keeps walking. */
  joystick?: { direction: string | null; intensity: number };
  /** How to draw speech bubbles (for the characters' greetings). */
  renderBubble?: RenderBubble;
}

/** Characters and the pet share this depth band, sorted by how far down their feet are. */
const CHARACTER_DEPTH = 3;
/** How long a character keeps looking at the pet after greeting it (ms). */
const NPC_LOOK_MS = 3500;
const NPC_SCALE = 0.9;

/** Pet walking speed outside, in world px per second (matched to the in-house step pace). */
const WALK_SPEED = 34;
const PET_SCALE = 0.9;
const PET_FRAME_SIZE = 32;
const PET_BODY_WIDTH = 14;
const PET_BODY_HEIGHT = 8;
const PET_BODY_OFFSET_X = 9;
const PET_BODY_OFFSET_Y = 22;
const NPC_BLOCKER_WIDTH = 16;
const NPC_BLOCKER_HEIGHT = 10;
const NPC_BLOCKER_OFFSET_Y = -1;
const DEFAULT_MIN_ZOOM = 5;
const DEFAULT_MAX_ZOOM = 8;
/** The pet's feet are this far below the sprite's centre (frame row 26 of 32, scaled). */
const PET_FOOT_OFFSET = 9;
const MOVE_REPORT_MS = 2000;
/** How much of the pet, up from its feet, sinks into tall grass (world px; about its legs). */
const GRASS_COVER_HEIGHT = 3;
/** Half the width of the covered area around the pet's centre (world px). */
const GRASS_COVER_HALF_WIDTH = 10;
/** The cover's top edge is cut into blade tips this wide and tall (world px), fixed in the world. */
const GRASS_TIP_WIDTH = 2;
const GRASS_TIP_HEIGHT = 2;
/**
 * The breeze: one loop in which all the tall grass stands still, leans right, stands still, then
 * leans left. Each entry is [lean, how long it lasts in ms].
 */
const BREEZE_CYCLE: ReadonlyArray<readonly [number, number]> = [
  [0, 1700],
  [1, 600],
  [0, 1450],
  [-1, 600]
];
const BREEZE_CYCLE_MS = BREEZE_CYCLE.reduce((sum, [, ms]) => sum + ms, 0);
const LEAF_INTERVAL_MS = 380;
const LAYER_KEYS = {
  ground: 'world-layer-ground',
  obstacles: 'world-layer-obstacles',
  grassFront: 'world-layer-grass-front',
  fenceFront: 'world-layer-fence-front'
} as const;

const DIRECTION_VECTORS: Readonly<Record<string, [number, number]>> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
  'up-left': [-1, -1],
  'up-right': [1, -1],
  'down-left': [-1, 1],
  'down-right': [1, 1]
};

const OCTANTS = [
  'left',
  'up-left',
  'up',
  'up-right',
  'right',
  'down-right',
  'down',
  'down-left',
  'left'
];

/** Where the pet's sprite stands when it comes out of the house's front door. */
export function doorSpawnPosition(): { x: number; y: number } {
  const { x, y } = tileCenter(WORLD_SPAWN_FROM_HOUSE);
  return { x, y: y - PET_FOOT_OFFSET };
}

/**
 * Whether a saved sprite position `(x, y)` is free for the pet's feet collision box to stand on
 * without overlapping map borders, solid tiles, fence wood colliders, or characters.
 */
export function canSpawnAt(
  layers: WorldLayers,
  pos: { x: number; y: number }
): boolean {
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y)) return false;

  const eps = 0.05;
  const frameLeft = pos.x - (PET_FRAME_SIZE / 2) * PET_SCALE;
  const frameTop = pos.y - (PET_FRAME_SIZE / 2) * PET_SCALE;
  const left = frameLeft + PET_BODY_OFFSET_X * PET_SCALE + eps;
  const top = frameTop + PET_BODY_OFFSET_Y * PET_SCALE + eps;
  const right = left + PET_BODY_WIDTH * PET_SCALE - 2 * eps;
  const bottom = top + PET_BODY_HEIGHT * PET_SCALE - 2 * eps;

  const first = tileAt(left, top);
  const last = tileAt(right, bottom);
  if (
    first.col < 0 ||
    first.row < 0 ||
    last.col >= layers.width ||
    last.row >= layers.height
  ) {
    return false;
  }

  for (let row = first.row; row <= last.row; row++) {
    for (let col = first.col; col <= last.col; col++) {
      const obstacle = layers.obstacles[row][col];
      if (SOLID_TILES.includes(obstacle)) return false;
      if (obstacle === WorldTile.Tree) {
        const tileX = col * WORLD_TILE_SIZE;
        const tileY = row * WORLD_TILE_SIZE;
        if (
          rectsOverlap(
            left,
            top,
            right,
            bottom,
            tileX + TREE_COLLIDER.x,
            tileY + TREE_COLLIDER.y,
            tileX + TREE_COLLIDER.x + TREE_COLLIDER.width,
            tileY + TREE_COLLIDER.y + TREE_COLLIDER.height
          )
        ) {
          return false;
        }
      }
      if (isFenceTile(obstacle)) {
        const tileX = col * WORLD_TILE_SIZE;
        const tileY = row * WORLD_TILE_SIZE;
        for (const rect of fenceColliders(obstacle - WorldTile.Fence)) {
          if (
            rectsOverlap(
              left,
              top,
              right,
              bottom,
              tileX + rect.x,
              tileY + rect.y,
              tileX + rect.x + rect.width,
              tileY + rect.y + rect.height
            )
          ) {
            return false;
          }
        }
      }
    }
  }

  for (const npc of WORLD_NPCS) {
    const feet = npcFeet(npc);
    const cx = feet.x;
    const cy = feet.y + NPC_BLOCKER_OFFSET_Y;
    if (
      rectsOverlap(
        left,
        top,
        right,
        bottom,
        cx - NPC_BLOCKER_WIDTH / 2,
        cy - NPC_BLOCKER_HEIGHT / 2,
        cx + NPC_BLOCKER_WIDTH / 2,
        cy + NPC_BLOCKER_HEIGHT / 2
      )
    ) {
      return false;
    }
  }

  return true;
}

function rectsOverlap(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number
): boolean {
  return ax0 < bx1 && ax1 > bx0 && ay0 < by1 && ay1 > by0;
}

/** The 8-way direction name (as used by the pet's walk animations) closest to a movement vector. */
export function directionOf(dx: number, dy: number): string | null {
  if (dx === 0 && dy === 0) return null;
  const octant = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
  return OCTANTS[octant + 4];
}

/**
 * The top-down overworld outside the pet's house. Free 8-way movement with arcade physics;
 * fences, trees and the house block the pet, and walking up into the front door goes back inside.
 */
export class WorldScene extends Phaser.Scene {
  private options!: WorldSceneData;
  private layers!: WorldLayers;
  private pet: Phaser.Physics.Arcade.Sprite | null = null;
  private shadow: Phaser.GameObjects.Ellipse | null = null;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private joystick: { direction: string | null; intensity: number } = {
    direction: null,
    intensity: 0
  };
  private intentY = 0;
  private wasMoving = false;
  private lastMoveReportAt = 0;
  private isLeaving = false;
  private cameraLocked = true;
  /** A copy of just the tall-grass tiles drawn over the pet, shown only where its legs are. */
  private grassFront: Phaser.GameObjects.Image | null = null;
  private grassFrontMask: Phaser.GameObjects.Graphics | null = null;
  /** A copy of the fences drawn over the pet, shown around it only while it's behind a fence. */
  private fenceFront: Phaser.GameObjects.Image | null = null;
  private fenceFrontMask: Phaser.GameObjects.Graphics | null = null;
  private tallGrassTiles: TilePoint[] = [];
  private isInGrass = false;
  private lastGrassTile: string | null = null;
  private lastLeafAt = 0;
  private breezeLean = 0;
  private isPinchZooming = false;
  private pinchStartDistance = 0;
  private pinchStartZoom = DEFAULT_MIN_ZOOM;
  /** Chat bubbles above the pet (drawn by ChatService.renderChatBubble). */
  readonly chatBubbles: Phaser.GameObjects.Container[] = [];
  private npcs: PlacedNpc[] = [];

  constructor() {
    super({ key: WORLD_SCENE_KEY });
  }

  init(data: WorldSceneData): void {
    this.options = data;
    this.pet = null;
    this.shadow = null;
    this.joystick = data.joystick ?? { direction: null, intensity: 0 };
    this.intentY = 0;
    this.wasMoving = false;
    this.lastMoveReportAt = 0;
    this.isLeaving = false;
    this.cameraLocked = data.cameraLocked ?? true;
    this.grassFront = null;
    this.grassFrontMask = null;
    this.fenceFront = null;
    this.fenceFrontMask = null;
    this.tallGrassTiles = [];
    this.isInGrass = false;
    this.lastGrassTile = null;
    this.lastLeafAt = 0;
    this.breezeLean = 0;
    this.isPinchZooming = false;
    this.pinchStartDistance = 0;
    this.pinchStartZoom = data.zoom;
    this.chatBubbles.length = 0;
    this.npcs = [];
  }

  preload(): void {
    // The characters are recoloured pets, so both pet sprite sheets are needed.
    for (const sheet of new Set(WORLD_NPCS.map(npc => npc.look.sheet))) {
      if (!this.textures.exists(sheet)) {
        this.load.spritesheet(sheet, `/assets/${sheet}.png`, {
          frameWidth: 32,
          frameHeight: 32
        });
      }
    }
  }

  create(): void {
    ensureWorldTileset(this);
    ensureGrassEffects(this);
    this.layers = buildWorldLayers();
    this.tallGrassTiles = [];
    this.layers.ground.forEach((row, r) =>
      row.forEach((index, c) => {
        if (index === WorldTile.TallGrass) {
          this.tallGrassTiles.push({ col: c, row: r });
        }
      })
    );

    setTallGrassLean(this, 0);
    // Baking the tile grids onto single canvas textures prevents 1px subpixel tile-seam hairlines
    // while the camera scrolls smoothly across fractional world coordinates.
    this.createBakedLayer(LAYER_KEYS.ground, this.layers.ground).setDepth(0);
    this.createBakedLayer(
      LAYER_KEYS.obstacles,
      this.layers.obstacles.map(row =>
        row.map(index => (index === WorldTile.Tree ? -1 : index))
      )
    ).setDepth(1);
    // Trees are separate images sorted by their base against the pet, so the pet can walk right up
    // to them from the sides and slip behind the canopy from above.
    this.createTrees();
    const obstacles = this.createCollisionLayer(this.layers.obstacles);
    obstacles.setCollision([...SOLID_TILES]);

    const spawn = this.resolveSpawn(this.options.spawn);
    const pet = this.physics.add
      .sprite(spawn.x, spawn.y, this.options.petTextureKey)
      .setScale(PET_SCALE)
      .setDepth(3);
    // A small body at the pet's feet, so its head can overlap things above it (top-down look).
    (pet.body as Phaser.Physics.Arcade.Body)
      .setSize(PET_BODY_WIDTH, PET_BODY_HEIGHT)
      .setOffset(PET_BODY_OFFSET_X, PET_BODY_OFFSET_Y);
    this.pet = pet;
    this.shadow = this.add
      .ellipse(pet.x, pet.y + PET_FOOT_OFFSET, 14, 5, 0x000000, 0.18)
      .setDepth(2);
    this.playAnimation('idle');

    // Tall grass in front of the pet: the same tiles as the ground, drawn above the pet but
    // masked to the area around its legs, so the legs look like they're in the grass.
    const grassFront = this.createBakedLayer(
      LAYER_KEYS.grassFront,
      this.layers.ground.map(row =>
        row.map(index => (index === WorldTile.TallGrass ? index : -1))
      )
    ).setDepth(4);
    this.grassFrontMask = this.make.graphics({}, false);
    grassFront.setMask(this.grassFrontMask.createGeometryMask());
    grassFront.setVisible(false);
    this.grassFront = grassFront;

    this.physics.add.collider(pet, this.createFenceColliders());
    this.physics.add.collider(pet, this.createTreeColliders());
    this.physics.add.collider(pet, this.createNpcs());
    const fenceFront = this.createBakedLayer(
      LAYER_KEYS.fenceFront,
      this.layers.obstacles.map(row =>
        row.map(index => (isFenceTile(index) ? index : -1))
      )
    ).setDepth(4);
    this.fenceFrontMask = this.make.graphics({}, false);
    fenceFront.setMask(this.fenceFrontMask.createGeometryMask());
    fenceFront.setVisible(false);
    this.fenceFront = fenceFront;
    this.physics.add.collider(pet, obstacles, (_pet, tile) =>
      this.onBump(tile as Phaser.Tilemaps.Tile)
    );

    this.cursors = this.input.keyboard?.createCursorKeys() ?? null;

    const camera = this.cameras.main;
    camera.setBackgroundColor('#1b5e20');
    camera.setBounds(
      0,
      0,
      this.layers.width * WORLD_TILE_SIZE,
      this.layers.height * WORLD_TILE_SIZE
    );
    camera.setZoom(this.options.zoom);
    camera.setRoundPixels(false);
    camera.centerOn(pet.x, pet.y);
    this.setCameraLocked(this.cameraLocked);
    camera.fadeIn(this.options.fadeMs);

    this.setupTouchAndPanControls(camera);

    // Detached Graphics objects created via make.graphics({}, false) aren't on the display list,
    // so destroy them and their geometry masks explicitly when the scene stops.
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () =>
      this.destroyDetachedMasks()
    );
  }

  override update(time: number): void {
    const pet = this.pet;
    this.updateBreeze(time);
    if (pet) this.updateChatBubbles(pet, this.chatBubbles);
    for (const npc of this.npcs)
      this.updateChatBubbles(npc.sprite, npc.bubbles);
    if (!pet || this.isLeaving) return;
    const body = pet.body as Phaser.Physics.Arcade.Body;

    let dx = 0;
    let dy = 0;
    let speed = WALK_SPEED;
    if (this.joystick.direction && DIRECTION_VECTORS[this.joystick.direction]) {
      [dx, dy] = DIRECTION_VECTORS[this.joystick.direction];
      speed *= Phaser.Math.Clamp(this.joystick.intensity, 0.3, 1);
    } else if (this.cursors) {
      dx =
        (this.cursors.right.isDown ? 1 : 0) -
        (this.cursors.left.isDown ? 1 : 0);
      dy =
        (this.cursors.down.isDown ? 1 : 0) - (this.cursors.up.isDown ? 1 : 0);
    }
    this.intentY = dy;

    const direction = directionOf(dx, dy);
    if (direction) {
      const length = Math.hypot(dx, dy);
      body.setVelocity((dx / length) * speed, (dy / length) * speed);
      this.playAnimation(`walk_${direction.replace('-', '_')}`);
      this.wasMoving = true;
      if (time - this.lastMoveReportAt >= MOVE_REPORT_MS) {
        this.lastMoveReportAt = time;
        this.reportMove(false);
      }
    } else {
      body.setVelocity(0, 0);
      if (this.wasMoving) {
        this.wasMoving = false;
        this.playAnimation('idle');
        this.reportMove(true);
      }
    }

    this.shadow?.setPosition(pet.x, pet.y + PET_FOOT_OFFSET);
    this.updateTallGrass(time, !!direction);
    this.updateFenceOcclusion();
    this.updateNpcs(time);
    pet.setDepth(characterDepth(pet.y + PET_FOOT_OFFSET));
  }

  /** Mobile joystick input, forwarded by the game component. */
  setJoystick(direction: string | null, intensity: number): void {
    this.joystick = { direction, intensity };
  }

  setCameraZoom(zoom: number): void {
    this.cameras.main?.zoomTo(zoom, 200);
  }

  setCameraLocked(locked: boolean): void {
    this.cameraLocked = locked;
    const camera = this.cameras.main;
    if (!camera || !this.pet) return;
    if (locked) {
      camera.startFollow(this.pet, false, 0.08, 0.08);
    } else {
      camera.stopFollow();
    }
  }

  /** The pet sprite, e.g. to anchor chat bubbles to. */
  getPet(): Phaser.GameObjects.Sprite | null {
    return this.pet;
  }

  /** Keeps chat bubbles stacked above whoever said them (same as in the house). */
  private updateChatBubbles(
    anchor: Phaser.GameObjects.Sprite,
    bubbles: Phaser.GameObjects.Container[]
  ): void {
    let stackY = -28;
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const bubble = bubbles[i] as Phaser.GameObjects.Container & {
        originalHeight: number;
      };
      bubble.x = anchor.x;
      const targetY = anchor.y + stackY - bubble.originalHeight / 2;
      bubble.y += (targetY - bubble.y) * 0.25;
      stackY -= bubble.originalHeight + 6;
    }
  }

  /** The pet's sprite position, for saving where it is. */
  getPetPosition(): { x: number; y: number } | null {
    return this.pet ? { x: this.pet.x, y: this.pet.y } : null;
  }

  /** Stops the pet and ignores input until the scene is restarted. */
  freeze(): void {
    this.isLeaving = true;
    (this.pet?.body as Phaser.Physics.Arcade.Body | undefined)?.setVelocity(
      0,
      0
    );
    this.playAnimation('idle');
  }

  fadeOutThen(durationMs: number, done: () => void): void {
    const camera = this.cameras.main;
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, done);
    camera.fadeOut(durationMs);
  }

  /**
   * A pet standing behind a fence (its feet above the fence's rails) should be hidden by the
   * fence where they overlap, so the fence copy above the pet is shown around it then.
   */
  private updateFenceOcclusion(): void {
    const pet = this.pet;
    const fenceFront = this.fenceFront;
    const mask = this.fenceFrontMask;
    if (!pet || !fenceFront || !mask) return;

    const feetY = pet.y + PET_FOOT_OFFSET;
    const bounds = {
      left: pet.x - 12,
      right: pet.x + 12,
      top: pet.y - 14,
      bottom: feetY + 2
    };
    const first = tileAt(bounds.left, bounds.top);
    const last = tileAt(bounds.right, bounds.bottom);
    let behindFence = false;
    for (let row = first.row; row <= last.row && !behindFence; row++) {
      for (let col = first.col; col <= last.col; col++) {
        const index = this.layers.obstacles[row]?.[col] ?? -1;
        // Only horizontal runs and post tops have a "behind"; beside a vertical rail is neither.
        const neighbours = isFenceTile(index) ? index - WorldTile.Fence : -1;
        const hasBehind =
          neighbours >= 0 &&
          ((neighbours & (FENCE_E | FENCE_W)) !== 0 ||
            (neighbours & FENCE_N) === 0);
        if (hasBehind && feetY < row * WORLD_TILE_SIZE + FENCE_WOOD_BOTTOM) {
          behindFence = true;
          break;
        }
      }
    }

    fenceFront.setVisible(behindFence);
    if (behindFence) {
      mask.clear();
      mask.fillStyle(0xffffff);
      mask.fillRect(
        bounds.left,
        bounds.top,
        bounds.right - bounds.left,
        bounds.bottom - bounds.top
      );
    }
  }

  /** Puts the characters on the map; returns their blocking boxes. */
  private createNpcs(): Phaser.GameObjects.Zone[] {
    const blockers: Phaser.GameObjects.Zone[] = [];
    for (const def of WORLD_NPCS) {
      const key = npcTextureKey(def.id);
      ensureNpcTexture(this, key, def.look);
      if (!this.textures.exists(key)) continue;
      const feet = npcFeet(def);
      const sprite = this.add
        .sprite(feet.x, feet.y - PET_FOOT_OFFSET, key)
        .setScale(NPC_SCALE)
        .setDepth(characterDepth(feet.y));
      this.add.ellipse(feet.x, feet.y, 14, 5, 0x000000, 0.18).setDepth(2);
      const npc: PlacedNpc = {
        def,
        sprite,
        feet,
        bubbles: [],
        noticing: false,
        lastGreetAt: -Infinity,
        greetingCount: 0,
        turnBack: null
      };
      this.faceNpc(npc, def.facing);
      this.npcs.push(npc);

      const blocker = this.add.zone(
        feet.x,
        feet.y + NPC_BLOCKER_OFFSET_Y,
        NPC_BLOCKER_WIDTH,
        NPC_BLOCKER_HEIGHT
      );
      this.physics.add.existing(blocker, true);
      blockers.push(blocker);
    }
    return blockers;
  }

  /** Characters say hi when the pet comes close or walks into their line of sight. */
  private updateNpcs(time: number): void {
    const pet = this.pet;
    if (!pet) return;
    const petFeet = { x: pet.x, y: pet.y + PET_FOOT_OFFSET };
    for (const npc of this.npcs) {
      const noticed = noticesPet(npc.feet, npc.def.facing, petFeet);
      if (
        noticed &&
        !npc.noticing &&
        time - npc.lastGreetAt >= NPC_REGREET_MS
      ) {
        this.greet(npc, petFeet, time);
      }
      npc.noticing = noticed;
    }
  }

  private greet(
    npc: PlacedNpc,
    petFeet: { x: number; y: number },
    time: number
  ): void {
    npc.lastGreetAt = time;
    const { greetings } = npc.def;
    const text = `${npc.def.name}: ${greetings[npc.greetingCount % greetings.length]}`;
    npc.greetingCount++;

    // Turn to look at the pet while saying hi, then look back the way they were facing.
    this.faceNpc(
      npc,
      facingToward(petFeet.x - npc.feet.x, petFeet.y - npc.feet.y)
    );
    npc.turnBack?.remove();
    npc.turnBack = this.time.delayedCall(NPC_LOOK_MS, () => {
      npc.turnBack = null;
      this.faceNpc(npc, npc.def.facing);
    });

    this.options.renderBubble?.(this, text, npc.sprite, npc.bubbles);
    this.events.emit(WORLD_EVENTS.NpcGreeted, { npcId: npc.def.id, text });
  }

  /** Facing down, characters breathe (the idle animation); other ways they stand still. */
  private faceNpc(npc: PlacedNpc, facing: Facing): void {
    const idle = `${npc.sprite.texture.key}_idle`;
    if (facing === 'down' && this.anims.exists(idle)) {
      npc.sprite.anims.play(idle, true);
    } else {
      npc.sprite.anims.stop();
      npc.sprite.setFrame(NPC_FACING_FRAMES[facing]);
    }
  }

  /** Each tree is its own image, depth-sorted by where its trunk meets the ground. */
  private createTrees(): void {
    this.layers.obstacles.forEach((row, rowIndex) =>
      row.forEach((index, col) => {
        if (index !== WorldTile.Tree) return;
        const baseY = rowIndex * WORLD_TILE_SIZE + TREE_COLLIDER.y + TREE_COLLIDER.height;
        this.add
          .image(
            col * WORLD_TILE_SIZE,
            rowIndex * WORLD_TILE_SIZE,
            WORLD_TILESET_KEY,
            WorldTile.Tree
          )
          .setOrigin(0)
          .setDepth(characterDepth(baseY));
      })
    );
  }

  /** Invisible static boxes at each tree's trunk (see TREE_COLLIDER). */
  private createTreeColliders(): Phaser.GameObjects.Zone[] {
    const zones: Phaser.GameObjects.Zone[] = [];
    this.layers.obstacles.forEach((row, rowIndex) =>
      row.forEach((index, col) => {
        if (index !== WorldTile.Tree) return;
        const zone = this.add.zone(
          col * WORLD_TILE_SIZE + TREE_COLLIDER.x + TREE_COLLIDER.width / 2,
          rowIndex * WORLD_TILE_SIZE + TREE_COLLIDER.y + TREE_COLLIDER.height / 2,
          TREE_COLLIDER.width,
          TREE_COLLIDER.height
        );
        this.physics.add.existing(zone, true);
        zones.push(zone);
      })
    );
    return zones;
  }

  /** Invisible static boxes where the fences' wood is (see fenceColliders). */
  private createFenceColliders(): Phaser.GameObjects.Zone[] {
    const zones: Phaser.GameObjects.Zone[] = [];
    this.layers.obstacles.forEach((row, rowIndex) =>
      row.forEach((index, col) => {
        if (!isFenceTile(index)) return;
        for (const rect of fenceColliders(index - WorldTile.Fence)) {
          const zone = this.add.zone(
            col * WORLD_TILE_SIZE + rect.x + rect.width / 2,
            rowIndex * WORLD_TILE_SIZE + rect.y + rect.height / 2,
            rect.width,
            rect.height
          );
          this.physics.add.existing(zone, true);
          zones.push(zone);
        }
      })
    );
    return zones;
  }

  private createCollisionLayer(data: number[][]): Phaser.Tilemaps.TilemapLayer {
    const map = this.make.tilemap({
      data,
      tileWidth: WORLD_TILE_SIZE,
      tileHeight: WORLD_TILE_SIZE
    });
    const tileset = map.addTilesetImage(WORLD_TILESET_KEY, WORLD_TILESET_KEY);
    const layer = tileset && map.createLayer(0, tileset, 0, 0);
    if (!layer) throw new Error('Could not build the world tile layer');
    layer.setVisible(false);
    return layer;
  }

  private createBakedLayer(
    key: string,
    data: number[][]
  ): Phaser.GameObjects.Image {
    const widthPx = this.layers.width * WORLD_TILE_SIZE;
    const heightPx = this.layers.height * WORLD_TILE_SIZE;
    const texture = this.textures.exists(key)
      ? (this.textures.get(key) as Phaser.Textures.CanvasTexture)
      : this.textures.createCanvas(key, widthPx, heightPx);
    if (!texture) throw new Error(`Could not create world canvas ${key}`);

    const tileset = this.textures
      .get(WORLD_TILESET_KEY)
      .getSourceImage() as HTMLCanvasElement;
    const ctx = texture.getContext();
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, widthPx, heightPx);

    data.forEach((row, r) =>
      row.forEach((index, c) => {
        if (index < 0) return;
        ctx.drawImage(
          tileset,
          index * WORLD_TILE_SIZE,
          0,
          WORLD_TILE_SIZE,
          WORLD_TILE_SIZE,
          c * WORLD_TILE_SIZE,
          r * WORLD_TILE_SIZE,
          WORLD_TILE_SIZE,
          WORLD_TILE_SIZE
        );
      })
    );
    texture.refresh();
    return this.add.image(0, 0, key).setOrigin(0);
  }

  private refreshTallGrassOnBakedLayers(): void {
    if (this.tallGrassTiles.length === 0) return;
    const tileset = this.textures
      .get(WORLD_TILESET_KEY)
      .getSourceImage() as HTMLCanvasElement;
    const sx = WorldTile.TallGrass * WORLD_TILE_SIZE;

    for (const key of [LAYER_KEYS.ground, LAYER_KEYS.grassFront]) {
      if (!this.textures.exists(key)) continue;
      const texture = this.textures.get(key) as Phaser.Textures.CanvasTexture;
      const ctx = texture.getContext();
      ctx.imageSmoothingEnabled = false;
      for (const { col, row } of this.tallGrassTiles) {
        const dx = col * WORLD_TILE_SIZE;
        const dy = row * WORLD_TILE_SIZE;
        ctx.clearRect(dx, dy, WORLD_TILE_SIZE, WORLD_TILE_SIZE);
        ctx.drawImage(
          tileset,
          sx,
          0,
          WORLD_TILE_SIZE,
          WORLD_TILE_SIZE,
          dx,
          dy,
          WORLD_TILE_SIZE,
          WORLD_TILE_SIZE
        );
      }
      texture.refresh();
    }
  }

  /** A saved position if the pet can stand there, otherwise just outside the front door. */
  private resolveSpawn(saved: { x: number; y: number } | null): {
    x: number;
    y: number;
  } {
    if (saved && canSpawnAt(this.layers, saved)) {
      return saved;
    }
    return doorSpawnPosition();
  }

  private destroyDetachedMasks(): void {
    this.grassFront?.clearMask(true);
    this.fenceFront?.clearMask(true);
    this.grassFrontMask?.destroy();
    this.fenceFrontMask?.destroy();
    this.grassFrontMask = null;
    this.fenceFrontMask = null;
  }

  private setupTouchAndPanControls(camera: Phaser.Cameras.Scene2D.Camera): void {
    this.input.addPointer(2);
    const minZoom = this.options.minZoom ?? DEFAULT_MIN_ZOOM;
    const maxZoom = this.options.maxZoom ?? DEFAULT_MAX_ZOOM;
    const getTouchPointers = () =>
      this.input.manager.pointers.filter(
        p => p.isDown && ((p as any).pointerType === 'touch' || !!(p as any).wasTouch)
      );
    const beginPinch = (pointers: Phaser.Input.Pointer[]) => {
      this.isPinchZooming = true;
      this.pinchStartZoom = camera.zoom;
      this.pinchStartDistance = Phaser.Math.Distance.Between(
        pointers[0].x,
        pointers[0].y,
        pointers[1].x,
        pointers[1].y
      );
    };
    const endPinch = () => {
      if (!this.isPinchZooming) return;
      this.isPinchZooming = false;
      this.pinchStartDistance = 0;
      this.events.emit(WORLD_EVENTS.ZoomChanged, camera.zoom);
    };

    this.input.on('pointerdown', () => {
      const touches = getTouchPointers();
      if (touches.length >= 2) beginPinch(touches);
    });

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const touches = getTouchPointers();
      if (touches.length >= 2) {
        if (!this.isPinchZooming) {
          beginPinch(touches);
          return;
        }
        if (this.pinchStartDistance <= 0) return;
        const dist = Phaser.Math.Distance.Between(
          touches[0].x,
          touches[0].y,
          touches[1].x,
          touches[1].y
        );
        const nextZoom = Phaser.Math.Clamp(
          this.pinchStartZoom * (dist / this.pinchStartDistance),
          minZoom,
          maxZoom
        );
        if (Math.abs(nextZoom - camera.zoom) >= 0.01) {
          camera.setZoom(nextZoom);
          this.events.emit(WORLD_EVENTS.ZoomChanged, nextZoom);
        }
        return;
      }

      if (this.isPinchZooming) {
        endPinch();
        return;
      }

      // With the camera unlocked, dragging pans around the world.
      if (this.cameraLocked || !pointer.isDown) return;
      camera.scrollX -= (pointer.x - pointer.prevPosition.x) / camera.zoom;
      camera.scrollY -= (pointer.y - pointer.prevPosition.y) / camera.zoom;
    });

    const onRelease = () => {
      if (getTouchPointers().length < 2) endPinch();
    };
    this.input.on('pointerup', onRelease);
    this.input.on('pointerupoutside', onRelease);
  }

  private onBump(tile: Phaser.Tilemaps.Tile): void {
    if (this.isLeaving || tile.index !== WorldTile.Door || this.intentY >= 0) {
      return;
    }
    this.freeze();
    this.reportMove(true);
    this.events.emit(WORLD_EVENTS.EnterHouse);
  }

  /**
   * In tall grass the pet's legs sink out of sight behind the grass around them; each new grass
   * tile it steps into shakes, and blades flick up as it goes.
   */
  private updateTallGrass(time: number, moving: boolean): void {
    const pet = this.pet;
    const grassFront = this.grassFront;
    const mask = this.grassFrontMask;
    if (!pet || !grassFront || !mask) return;

    const feetY = pet.y + PET_FOOT_OFFSET;
    const tile = tileAt(pet.x, feetY);
    const inGrass =
      this.layers.ground[tile.row]?.[tile.col] === WorldTile.TallGrass;

    if (inGrass !== this.isInGrass) {
      this.isInGrass = inGrass;
      grassFront.setVisible(inGrass);
      this.shadow?.setVisible(!inGrass);
    }
    if (!inGrass) {
      this.lastGrassTile = null;
      return;
    }

    this.drawGrassCover(mask, pet.x, feetY);

    const tileKey = `${tile.col},${tile.row}`;
    if (moving && tileKey !== this.lastGrassTile) {
      this.shakeGrassTile(tile);
      for (let i = 0; i < 3; i++) this.flickLeaf(pet.x, feetY);
      this.lastLeafAt = time;
    } else if (moving && time - this.lastLeafAt >= LEAF_INTERVAL_MS) {
      this.flickLeaf(pet.x, feetY);
      this.lastLeafAt = time;
    }
    this.lastGrassTile = tileKey;
  }

  /**
   * The area of the front grass that shows: from just below the feet up to the pet's hips, with a
   * jagged top edge of blade tips. The tips sit on a fixed world grid, so they stay put while the
   * pet walks through them rather than sliding along with it.
   */
  private drawGrassCover(
    mask: Phaser.GameObjects.Graphics,
    x: number,
    feetY: number
  ): void {
    const left =
      Math.floor((x - GRASS_COVER_HALF_WIDTH) / GRASS_TIP_WIDTH) *
      GRASS_TIP_WIDTH;
    const right =
      Math.ceil((x + GRASS_COVER_HALF_WIDTH) / GRASS_TIP_WIDTH) *
      GRASS_TIP_WIDTH;
    const top = Math.round(feetY - GRASS_COVER_HEIGHT);
    const bottom = Math.round(feetY + 3);

    const points: Phaser.Types.Math.Vector2Like[] = [{ x: left, y: bottom }];
    for (let tipX = left; tipX <= right; tipX += GRASS_TIP_WIDTH) {
      const up = (tipX / GRASS_TIP_WIDTH) % 2 === 0;
      points.push({ x: tipX, y: up ? top - GRASS_TIP_HEIGHT : top });
    }
    points.push({ x: right, y: bottom });

    mask.clear();
    mask.fillStyle(0xffffff);
    mask.fillPoints(points, true);
  }

  /** A gentle breeze: all the tall grass sways together (see BREEZE_CYCLE). */
  private updateBreeze(time: number): void {
    let at = time % BREEZE_CYCLE_MS;
    let lean = 0;
    for (const [step, ms] of BREEZE_CYCLE) {
      if (at < ms) {
        lean = step;
        break;
      }
      at -= ms;
    }
    if (lean !== this.breezeLean) {
      this.breezeLean = lean;
      setTallGrassLean(this, lean);
      this.refreshTallGrassOnBakedLayers();
    }
  }

  private shakeGrassTile(tile: TilePoint): void {
    const { x, y } = tileCenter(tile);
    const shaking = this.add
      .image(x, y, WORLD_TILESET_KEY, WorldTile.TallGrass)
      .setDepth(0.5);
    this.tweens.add({
      targets: shaking,
      x: x + 1.5,
      duration: 45,
      yoyo: true,
      repeat: 2,
      onComplete: () => shaking.destroy()
    });
  }

  private flickLeaf(x: number, y: number): void {
    const leaf = this.add
      .image(x + Phaser.Math.Between(-7, 7), y - 4, WORLD_LEAF_KEY)
      .setDepth(5)
      .setAngle(Phaser.Math.Between(0, 180));
    this.tweens.add({
      targets: leaf,
      x: leaf.x + Phaser.Math.Between(-9, 9),
      y: leaf.y - Phaser.Math.Between(7, 13),
      angle: leaf.angle + Phaser.Math.Between(-120, 120),
      alpha: 0,
      duration: 480,
      ease: 'Quad.easeOut',
      onComplete: () => leaf.destroy()
    });
  }

  private reportMove(stopped: boolean): void {
    if (!this.pet) return;
    const event: WorldMovedEvent = { x: this.pet.x, y: this.pet.y, stopped };
    this.events.emit(WORLD_EVENTS.Moved, event);
  }

  private playAnimation(suffix: string): void {
    const pet = this.pet;
    if (!pet) return;
    const specific = `${pet.texture.key}_${suffix}`;
    const key = this.anims.exists(specific) ? specific : suffix;
    if (this.anims.exists(key)) {
      pet.anims.play(key, true);
    }
  }
}

/** Depth for a character whose feet are at `feetY`: further down the screen draws in front. */
function characterDepth(feetY: number): number {
  return CHARACTER_DEPTH + feetY / 100000;
}
