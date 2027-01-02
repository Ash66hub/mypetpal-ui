import * as Phaser from 'phaser';
import { ITEMS, ItemId } from '../items/item-catalog';
import {
  OVERHEAD_TILES,
  SOLID_TILES,
  trunkCollider,
  FENCE_E,
  FENCE_N,
  FENCE_W,
  FENCE_WOOD_BOTTOM,
  fenceColliders,
  isFenceTile,
  WORLD_TILE_SIZE,
  WorldLayers,
  WorldTile,
  buildWorldLayers,
  TilePoint,
  tileAt,
  tileCenter
} from './world-map';
import {
  WORLD_BEAT_MARKER_KEY,
  WORLD_LEAF_KEY,
  WORLD_SHOVEL_KEY,
  WORLD_TILESET_KEY,
  applyHouseExterior,
  ensureBeatMarkerTexture,
  ensureShovelTexture,
  ensureGrassEffects,
  ensureWorldTileset,
  setTallGrassLean
} from './world-tiles';
import {
  Facing,
  NPC_REGREET_MS,
  WorldNpc,
  facingToward,
  noticesPet,
  npcFeet,
  npcToTalkTo
} from './npcs';
import {
  NPC_FACING_FRAMES,
  ensureNpcIdleAnim,
  ensureNpcTexture,
  npcTextureKey
} from './npc-sprites';
import { createSleepCloud, sleepCloudBob } from '../services/bedtime';
import type { StoryView, WorldContext, WorldFeature } from './world-feature';
import type { WorldDefinition } from '../worlds/world-definition';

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
  ZoomChanged: 'world-zoom-changed',
  /** The player wants to talk to a character close by; payload is { npcId }. */
  TalkRequested: 'world-talk-requested',
  /** The pet walked onto another tile; payload is a WorldTileEvent. */
  TileEntered: 'world-tile-entered',
  /** One of the world's features has taken the pet out of it. */
  ExitReached: 'world-exit-reached',
  /** One of the world's features is taking the pet to another world; payload is { worldId }. */
  TravelRequested: 'world-travel-requested',
  /** One of the world's features has something to tell the player; payload is { message, icon }. */
  ToastRequested: 'world-toast-requested',
  /** One of the world's features has moved the story on; payload is { stepId }. */
  StepReached: 'world-step-reached',
  /** A boat/ferry departure has started; time to play the transition jingle. */
  TransitionStarted: 'world-transition-started',
  /** The world has faded in, on arriving or coming back from the exit, and the player is in control. */
  Ready: 'world-ready'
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
  /** The "Zzz" over someone who naps, showing while they're asleep. */
  sleepCloud: Phaser.GameObjects.Image | null;
  shadow: Phaser.GameObjects.Ellipse | null;
  blocker: Phaser.GameObjects.Zone;
  /** Kept out of sight by a feature, e.g. until they jump out on the pet. */
  hidden: boolean;
}

export interface WorldMovedEvent {
  x: number;
  y: number;
  stopped: boolean;
}

export interface WorldTileEvent {
  tile: TilePoint;
  /** The kind of ground it is, as a WorldTile. */
  ground: number;
}

export interface WorldSceneData {
  world: WorldDefinition;
  /** Interior room key (`room1`, `room2`, `room3`) used to tint the house exterior to match. */
  houseRoomKey?: string;
  /** Texture key of the pet's sprite sheet (already loaded by the house scene). */
  petTextureKey: string;
  /** Where to put the pet (sprite position), or null for the world's way in. */
  spawn: { x: number; y: number } | null;
  zoom: number;
  minZoom?: number;
  maxZoom?: number;
  /** Whether the camera follows the pet (the HUD's lock button); unlocked lets you drag to pan. */
  cameraLocked?: boolean;
  fadeMs: number;
  /** Joystick state at the moment the pet walked out, so a held joystick keeps walking. */
  joystick?: { direction: string | null; intensity: number };
  /** Where the world's story is (see setStory). */
  story?: StoryView;
  /** How to draw speech bubbles (for the characters' greetings). */
  renderBubble?: RenderBubble;
}

/** Characters and the pet share this depth band, sorted by how far down their feet are. */
const CHARACTER_DEPTH = 3;
/** How long a character keeps looking at the pet after greeting it (ms). */
const NPC_LOOK_MS = 3500;
const NPC_SCALE = 0.9;
/** Where the tail of a sleeping character's cloud is, from the middle of them (as in the house). */
const SLEEP_CLOUD_X = 2.5;
const SLEEP_CLOUD_HEIGHT = 10;
/** A key press that ends a conversation mustn't start the next one (ms). */
const TALK_AGAIN_MS = 300;
/** In-world text is drawn this much bigger and scaled down, so it's sharp when zoomed in. */
const LABEL_TEXT_SCALE = 0.125;
const LABEL_DEPTH = 19;
const TALK_PROMPT_TEXT_SIZE = 34;
/** Touch screens, and any window narrow enough to show the joystick (see game-hud.component.scss). */
const TOUCH_CONTROLS_QUERY = '(pointer: coarse), (max-width: 1024px)';
const PICKUP_TEXT_SIZE = 72;
/** Where a "+1" starts, above the middle of the pet, and how far it floats up (px). */
const PICKUP_START_HEIGHT = 13;
const PICKUP_RISE = 11;
const PICKUP_MS = 1100;
const CAMERA_LERP = 0.08;
const NO_STORY: StoryView = {
  beatNpcId: null,
  isBeatMarked: false,
  hasReached: () => false,
  isReady: false
};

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

/** Where the pet's sprite stands when it arrives in a world. */
export function entryPosition({ entry }: Pick<WorldDefinition, 'entry'>): {
  x: number;
  y: number;
} {
  const { x, y } = tileCenter(entry);
  return { x, y: y - PET_FOOT_OFFSET };
}

/**
 * Whether a saved sprite position `(x, y)` is free for the pet's feet collision box to stand on
 * without overlapping map borders, solid tiles, fence wood colliders, or characters.
 */
export function canSpawnAt(
  layers: WorldLayers,
  npcs: readonly WorldNpc[],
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
      const trunk = trunkCollider(obstacle);
      if (trunk) {
        const tileX = col * WORLD_TILE_SIZE;
        const tileY = row * WORLD_TILE_SIZE;
        if (
          rectsOverlap(
            left,
            top,
            right,
            bottom,
            tileX + trunk.x,
            tileY + trunk.y,
            tileX + trunk.x + trunk.width,
            tileY + trunk.y + trunk.height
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

  for (const npc of npcs) {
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
 * The top-down overworld outside the pet's house, showing whichever world it's started with. Free
 * 8-way movement with arcade physics; fences, trees and buildings block the pet, and walking up into
 * a front door goes back inside. Anything particular to one world belongs in its definition or in a
 * WorldFeature, not here.
 */
export class WorldScene extends Phaser.Scene {
  private options!: WorldSceneData;
  private layers!: WorldLayers;
  private pet: Phaser.Physics.Arcade.Sprite | null = null;
  private shadow: Phaser.GameObjects.Ellipse | null = null;
  /** What the pet is holding, like the shovel, drawn in its paws. */
  private held: Phaser.GameObjects.Image | null = null;
  /** The ground it digs, if it's something that digs. */
  private heldDigs: number | null = null;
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
  /** The same for characters standing in tall grass, who don't move. */
  private npcGrassMasks: Phaser.GameObjects.Graphics[] = [];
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
  /** What the pet bumps into, which features can change (see WorldContext.setObstacle). */
  private collisionLayer: Phaser.Tilemaps.TilemapLayer | null = null;
  private story: StoryView = NO_STORY;
  private features: WorldFeature[] = [];
  private lastTile: TilePoint | null = null;
  private beatMarker: Phaser.GameObjects.Image | null = null;
  private talkPrompt: Phaser.GameObjects.Container | null = null;
  private talkPromptLabel: Phaser.GameObjects.Text | null = null;
  private talkPromptBox: Phaser.GameObjects.Rectangle | null = null;
  private talkTarget: PlacedNpc | null = null;
  private isTalking = false;
  private isHoldingForEvent = false;
  private canTalkAt = 0;
  /** One of the world's features has taken over from the player. */
  private inCutscene = false;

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
    this.npcGrassMasks = [];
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
    this.collisionLayer = null;
    this.held = null;
    this.story = data.story ?? NO_STORY;
    this.features = [];
    this.lastTile = null;
    this.beatMarker = null;
    this.talkPrompt = null;
    this.talkPromptLabel = null;
    this.talkPromptBox = null;
    this.talkTarget = null;
    this.isTalking = false;
    this.isHoldingForEvent = false;
    this.canTalkAt = 0;
    this.inCutscene = false;
  }

  preload(): void {
    const { id: worldId, npcs } = this.options.world;
    // Load pre-baked per-NPC spritesheets for this stage, and source sheets for recoloured NPCs.
    const sheets = new Set<string>();
    for (const npc of npcs) {
      if (npc.spritePath) {
        const key = npcTextureKey(worldId, npc.id);
        if (!this.textures.exists(key)) {
          this.load.spritesheet(key, npc.spritePath, {
            frameWidth: 32,
            frameHeight: 32
          });
        }
      } else {
        sheets.add(npc.look.sheet);
      }
    }
    for (const sheet of sheets) {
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
    applyHouseExterior(this, this.options.houseRoomKey);
    ensureGrassEffects(this);
    ensureBeatMarkerTexture(this);
    this.layers = buildWorldLayers(this.options.world.rows);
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
        row.map(index =>
          trunkCollider(index) || OVERHEAD_TILES.includes(index) ? -1 : index
        )
      )
    ).setDepth(1);
    // Trees and palms are separate images sorted by their base against the pet, so the pet can walk
    // right up to them from the sides and slip behind the canopy from above.
    this.createTrees();
    this.createOverheadTiles();
    const obstacles = this.createCollisionLayer(this.layers.obstacles);
    obstacles.setCollision([...SOLID_TILES]);
    this.collisionLayer = obstacles;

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
    this.input.keyboard?.on('keydown-SPACE', () => this.requestTalk());
    this.createStoryMarkers();
    this.features = this.options.world.createFeatures?.() ?? [];
    const context = this.createContext(pet);
    for (const feature of this.features) feature.create(context);
    this.setStory(this.story);

    const camera = this.cameras.main;
    camera.setBackgroundColor(this.options.world.backgroundColor);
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
    this.fadeIn(this.options.fadeMs);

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
    // Whatever the pet holds stays in its paws, even while something else moves it (like the tide)
    if (pet) this.updateHeld(pet);
    for (const npc of this.npcs)
      this.updateChatBubbles(npc.sprite, npc.bubbles);
    this.updateSleepClouds();
    if (
      !pet ||
      this.isLeaving ||
      this.isTalking ||
      this.isHoldingForEvent ||
      this.inCutscene
    )
      return;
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
    this.updateTalkTarget();
    this.updateTile();
    for (const feature of this.features) feature.update?.();
  }

  // ----- The story -----

  /** Something like a boat trip is on, which nothing should interrupt. */
  get isInCutscene(): boolean {
    return this.inCutscene;
  }

  /** Shows where the story is: a "!" over who to talk to next, and whatever the features show. */
  setStory(story: StoryView): void {
    this.story = story;
    this.updateBeatMarker();
    for (const feature of this.features) feature.storyChanged?.();
  }

  private updateBeatMarker(): void {
    const npc = this.visibleNpcs().find(
      ({ def }) => def.id === this.story.beatNpcId
    );
    this.beatMarker?.setVisible(
      !!npc &&
        this.story.isBeatMarked &&
        !this.isTalking &&
        !this.isHoldingForEvent
    );
    if (npc) this.beatMarker?.setPosition(npc.sprite.x, npc.sprite.y - 19);
  }

  /** Holds the pet still, facing whoever it's talking to, until the conversation is over. */
  setTalking(talking: boolean): void {
    if (this.isTalking === talking) return;
    this.isTalking = talking;
    this.updateBeatMarker();
    if (!talking) {
      this.canTalkAt = this.time.now + TALK_AGAIN_MS;
      const npc = this.talkTarget;
      if (npc) {
        npc.turnBack?.remove();
        npc.turnBack = this.time.delayedCall(NPC_LOOK_MS, () => {
          npc.turnBack = null;
          this.faceNpc(npc, npc.def.facing);
        });
      }
      return;
    }
    this.stopPet();
    this.talkPrompt?.setVisible(false);
    const npc = this.talkTarget;
    const pet = this.pet;
    if (!npc || !pet) return;
    npc.sleepCloud?.setVisible(false);
    const petFeet = { x: pet.x, y: pet.y + PET_FOOT_OFFSET };
    npc.turnBack?.remove();
    npc.turnBack = null;
    this.faceNpc(npc, facingToward(petFeet.x - npc.feet.x, petFeet.y - npc.feet.y));
    this.facePet(facingToward(npc.feet.x - petFeet.x, npc.feet.y - petFeet.y));
    for (const bubble of npc.bubbles) bubble.setVisible(false);
  }

  /** Faces the player's pet a given direction while stopped in conversation. */
  private facePet(facing: Facing): void {
    const pet = this.pet;
    if (!pet) return;
    if (facing === 'down') {
      this.playAnimation('idle');
    } else {
      pet.anims.stop();
      pet.setFrame(NPC_FACING_FRAMES[facing]);
    }
  }

  /** Brings the pet back from the exit to wherever it left from. */
  returnFromExit(fadeMs: number): void {
    if (!this.inCutscene) return;
    this.fadeOutThen(fadeMs, () => {
      for (const feature of this.features) feature.returnFromExit?.();
      this.fadeIn(fadeMs);
    });
  }

  /** Floats a "+" and what the pet just picked up off the top of its head. */
  showPickup(icon: string): void {
    const pet = this.pet;
    if (!pet) return;
    const label = this.createLabel(`+${icon}`, PICKUP_TEXT_SIZE, '#ffffff')
      .setStroke('#3a2410', 12)
      .setPadding(12)
      .setPosition(pet.x, pet.y - PICKUP_START_HEIGHT)
      .setDepth(LABEL_DEPTH);
    this.tweens.add({
      targets: label,
      y: label.y - PICKUP_RISE,
      alpha: { value: 0, ease: 'Cubic.easeIn' },
      duration: PICKUP_MS,
      ease: 'Cubic.easeOut',
      onComplete: () => label.destroy()
    });
  }

  /** What this world's features get to work with. */
  private createContext(pet: Phaser.Physics.Arcade.Sprite): WorldContext {
    const currentStory = () => this.story;
    return {
      scene: this,
      layers: this.layers,
      pet,
      get story() {
        return currentStory();
      },
      petFeet: () => ({ x: pet.x, y: pet.y + PET_FOOT_OFFSET }),
      petTile: () => tileAt(pet.x, pet.y + PET_FOOT_OFFSET),
      animatePet: animation => this.playAnimation(animation),
      beginCutscene: (lookAheadY = 0) => this.beginCutscene(pet, lookAheadY),
      endCutscene: petTile => this.endCutscene(pet, petTile),
      reachExit: () => this.events.emit(WORLD_EVENTS.ExitReached),
      travelTo: worldId =>
        this.events.emit(WORLD_EVENTS.TravelRequested, { worldId }),
      npc: id => {
        const npc = this.npcs.find(({ def }) => def.id === id);
        if (!npc) return null;
        return {
          sprite: npc.sprite,
          feet: npc.feet,
          setHidden: hidden => this.setNpcHidden(npc, hidden)
        };
      },
      toast: (message, icon) =>
        this.events.emit(WORLD_EVENTS.ToastRequested, { message, icon }),
      advance: stepId => this.events.emit(WORLD_EVENTS.StepReached, { stepId }),
      setObstacle: (tile, obstacle) => this.setObstacle(tile, obstacle),
      playTransition: () => this.events.emit(WORLD_EVENTS.TransitionStarted),
      isInCutscene: () => this.inCutscene,
      holdForEvent: holding => {
        this.isHoldingForEvent = holding;
        this.updateBeatMarker();
        if (holding) {
          this.stopPet();
          this.talkPrompt?.setVisible(false);
        }
      },
      talkTo: npcId => {
        const npc = this.npcs.find(({ def }) => def.id === npcId);
        if (!npc || npc.hidden) return;
        this.talkTarget = npc;
        this.requestTalk();
      }
    };
  }

  private setObstacle({ col, row }: TilePoint, obstacle: number): void {
    if (this.layers.obstacles[row]?.[col] === undefined) return;
    this.layers.obstacles[row][col] = obstacle;
    const layer = this.collisionLayer;
    if (!layer) return;
    // Put tiles pick up the layer's collision from its index
    if (obstacle < 0) layer.removeTileAt(col, row);
    else layer.putTileAt(obstacle, col, row);
  }

  private beginCutscene(
    pet: Phaser.Physics.Arcade.Sprite,
    lookAheadY: number
  ): void {
    // Saved as being where it was, so a reload part-way leaves the pet somewhere it can stand.
    this.stopPet();
    this.inCutscene = true;
    this.talkPrompt?.setVisible(false);
    this.shadow?.setVisible(false);
    (pet.body as Phaser.Physics.Arcade.Body).enable = false;
    this.cameras.main.startFollow(
      pet,
      false,
      CAMERA_LERP,
      CAMERA_LERP,
      0,
      -lookAheadY
    );
  }

  private endCutscene(
    pet: Phaser.Physics.Arcade.Sprite,
    petTile: TilePoint
  ): void {
    const feet = tileCenter(petTile);
    (pet.body as Phaser.Physics.Arcade.Body).enable = true;
    pet.setPosition(feet.x, feet.y - PET_FOOT_OFFSET);
    pet.setDepth(characterDepth(feet.y));
    this.shadow?.setVisible(true).setPosition(feet.x, feet.y);
    this.inCutscene = false;
    this.cameras.main.setFollowOffset(0, 0);
    this.setCameraLocked(this.cameraLocked);
    this.cameras.main.centerOn(pet.x, pet.y);
    this.reportMove(true);
  }

  private createStoryMarkers(): void {
    this.beatMarker = this.add
      .image(0, 0, WORLD_BEAT_MARKER_KEY)
      .setScale(0.6)
      .setDepth(LABEL_DEPTH)
      .setVisible(false);
    this.tweens.add({
      targets: this.beatMarker,
      scale: 0.72,
      duration: 480,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });

    const label = this.createLabel('', TALK_PROMPT_TEXT_SIZE, '#f8f3dc')
      .setFontFamily("'Nunito', 'Trebuchet MS', sans-serif")
      .setFontStyle('700');
    const box = this.add
      .rectangle(0, 0, 1, 1, 0x161b3d, 0.65)
      .setStrokeStyle(0.4, 0xffe9b4, 0.25)
      .setInteractive({ useHandCursor: true });
    box.on('pointerdown', () => this.requestTalk());
    this.talkPromptLabel = label;
    this.talkPromptBox = box;
    this.talkPrompt = this.add
      .container(0, 0, [box, label])
      .setDepth(LABEL_DEPTH)
      .setVisible(false);

    for (const npc of this.npcs) {
      npc.sprite.setInteractive({ useHandCursor: true });
      npc.sprite.on('pointerdown', () => {
        if (npc === this.talkTarget) this.requestTalk();
      });
    }
  }

  private createLabel(
    text: string,
    size: number,
    color: string
  ): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, text, {
        fontFamily: "'Press Start 2P', monospace",
        fontSize: `${size}px`,
        color
      })
      .setOrigin(0.5)
      .setScale(LABEL_TEXT_SCALE);
  }

  /** Says how to talk on this device. Checked each time, as a window can change size. */
  private updateTalkPromptText(): void {
    const label = this.talkPromptLabel;
    const box = this.talkPromptBox;
    if (!label || !box) return;
    label.setText(
      window.matchMedia(TOUCH_CONTROLS_QUERY).matches
        ? 'Tap to speak'
        : 'Space: Talk'
    );
    box.setSize(label.displayWidth + 5, label.displayHeight + 2);
    box.setOrigin(0.5);
    // The area that can be tapped doesn't follow the box's size by itself.
    (box.input?.hitArea as Phaser.Geom.Rectangle | undefined)?.setSize(
      box.width,
      box.height
    );
  }

  private updateTalkTarget(): void {
    const pet = this.pet;
    if (!pet) return;
    const target = npcToTalkTo(this.visibleNpcs(), {
      x: pet.x,
      y: pet.y + PET_FOOT_OFFSET
    });
    if (target && target !== this.talkTarget) this.updateTalkPromptText();
    this.talkTarget = target;
    this.talkPrompt?.setVisible(!!target);
    if (target) {
      this.talkPrompt?.setPosition(target.feet.x, target.feet.y + 9);
    }
  }

  private requestTalk(): void {
    if (
      !this.talkTarget ||
      this.isTalking ||
      this.isLeaving ||
      this.inCutscene ||
      this.time.now < this.canTalkAt
    ) {
      return;
    }
    this.events.emit(WORLD_EVENTS.TalkRequested, {
      npcId: this.talkTarget.def.id
    });
  }

  /** Lets the story know about each new tile the pet walks onto, as there may be something there. */
  private updateTile(): void {
    const pet = this.pet;
    if (!pet) return;
    const tile = tileAt(pet.x, pet.y + PET_FOOT_OFFSET);
    const last = this.lastTile;
    this.lastTile = tile;
    if (!last || (last.col === tile.col && last.row === tile.row)) return;
    const event: WorldTileEvent = {
      tile,
      ground: this.layers.ground[tile.row]?.[tile.col] ?? -1
    };
    // Only where it can dig; walking off that ground puts it away, and that's no dig
    if (this.held && event.ground === this.heldDigs) {
      this.digAt(pet.x, pet.y + PET_FOOT_OFFSET);
    }
    this.events.emit(WORLD_EVENTS.TileEntered, event);
  }

  private updateHeld(pet: Phaser.Physics.Arcade.Sprite): void {
    this.held
      ?.setPosition(pet.x + 8, pet.y + 3)
      .setDepth(pet.depth + 0.00001);
  }

  /** Shows the pet holding something, like the shovel, or nothing. */
  setHeldItem(itemId: ItemId | null): void {
    this.held?.destroy();
    this.held = null;
    this.heldDigs = null;
    const pet = this.pet;
    if (itemId !== 'shovel' || !pet) return;
    this.heldDigs = ITEMS[itemId].use?.ground ?? null;
    ensureShovelTexture(this);
    this.held = this.add
      .image(pet.x + 8, pet.y + 3, WORLD_SHOVEL_KEY)
      .setScale(0.75)
      .setAngle(20);
    this.tweens.add({
      targets: this.held,
      angle: 35,
      duration: 220,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  /** The kind of ground the pet's feet are on, as a WorldTile. */
  getPetGround(): number | null {
    const pet = this.pet;
    if (!pet) return null;
    const { col, row } = tileAt(pet.x, pet.y + PET_FOOT_OFFSET);
    return this.layers.ground[row]?.[col] ?? null;
  }

  /** A little spray of wet sand where the pet digs. */
  private digAt(x: number, y: number): void {
    for (let i = 0; i < 6; i++) {
      const clod = this.add
        .rectangle(x, y, 2, 2, i % 2 ? 0xb8965a : 0xcfae6c)
        .setDepth(characterDepth(y) + 0.00002);
      this.tweens.add({
        targets: clod,
        x: x + Phaser.Math.Between(-10, 10),
        y: y - Phaser.Math.Between(4, 12),
        alpha: 0,
        duration: 420,
        ease: 'Quad.easeOut',
        onComplete: () => clod.destroy()
      });
    }
  }

  private stopPet(): void {
    (this.pet?.body as Phaser.Physics.Arcade.Body | undefined)?.setVelocity(
      0,
      0
    );
    this.playAnimation('idle');
    this.wasMoving = false;
    this.reportMove(true);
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
    // Cutscenes have the camera to themselves; the lock applies again afterwards.
    if (!camera || !this.pet || this.inCutscene) return;
    if (locked) {
      camera.startFollow(this.pet, false, CAMERA_LERP, CAMERA_LERP);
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

  private fadeIn(durationMs: number): void {
    const camera = this.cameras.main;
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () =>
      this.events.emit(WORLD_EVENTS.Ready)
    );
    camera.fadeIn(durationMs);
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
    const { id: worldId, npcs } = this.options.world;
    for (const def of npcs) {
      const key = npcTextureKey(worldId, def.id);
      if (def.spritePath) {
        if (this.textures.exists(key)) ensureNpcIdleAnim(this, key);
      } else {
        ensureNpcTexture(this, key, def.look);
      }
      if (!this.textures.exists(key)) continue;
      const feet = npcFeet(def);
      const sprite = this.add
        .sprite(feet.x, feet.y - PET_FOOT_OFFSET, key)
        .setScale(NPC_SCALE)
        .setDepth(characterDepth(feet.y));
      let shadow: Phaser.GameObjects.Ellipse | null = null;
      if (this.layers.ground[def.tile.row][def.tile.col] === WorldTile.TallGrass) {
        this.coverWithGrass(feet);
      } else {
        shadow = this.add
          .ellipse(feet.x, feet.y, 14, 5, 0x000000, 0.18)
          .setDepth(2);
      }
      const blocker = this.add.zone(
        feet.x,
        feet.y + NPC_BLOCKER_OFFSET_Y,
        NPC_BLOCKER_WIDTH,
        NPC_BLOCKER_HEIGHT
      );
      this.physics.add.existing(blocker, true);
      blockers.push(blocker);
      const npc: PlacedNpc = {
        def,
        sprite,
        feet,
        bubbles: [],
        noticing: false,
        lastGreetAt: -Infinity,
        greetingCount: 0,
        turnBack: null,
        sleepCloud: def.naps ? createSleepCloud(this) : null,
        shadow,
        blocker,
        hidden: false
      };
      this.faceNpc(npc, def.facing);
      this.npcs.push(npc);
    }
    return blockers;
  }

  private visibleNpcs(): PlacedNpc[] {
    return this.npcs.filter(npc => !npc.hidden);
  }

  /** Hides a character, or puts them back on their tile. */
  private setNpcHidden(npc: PlacedNpc, hidden: boolean): void {
    npc.hidden = hidden;
    npc.sprite
      .setPosition(npc.feet.x, npc.feet.y - PET_FOOT_OFFSET)
      .setVisible(!hidden);
    npc.shadow?.setVisible(!hidden);
    npc.sleepCloud?.setVisible(!hidden && !!npc.def.naps);
    (npc.blocker.body as Phaser.Physics.Arcade.StaticBody).enable = !hidden;
    for (const bubble of npc.bubbles) bubble.setVisible(false);
    if (hidden && this.talkTarget === npc) this.talkTarget = null;
    this.updateBeatMarker();
  }

  /** Hides the legs of a character standing in tall grass, the same way as the pet's. */
  private coverWithGrass(feet: { x: number; y: number }): void {
    const mask = this.make.graphics({}, false);
    this.drawGrassCover(mask, feet.x, feet.y);
    this.npcGrassMasks.push(mask);
    // Just in front of the character, but still behind a pet that's further forward.
    this.add
      .image(0, 0, LAYER_KEYS.grassFront)
      .setOrigin(0)
      .setDepth(characterDepth(feet.y + 0.5))
      .setMask(mask.createGeometryMask());
  }

  private updateSleepClouds(): void {
    const bob = sleepCloudBob(this);
    for (const { sprite, sleepCloud } of this.npcs) {
      sleepCloud?.setPosition(
        sprite.x + SLEEP_CLOUD_X,
        sprite.y - SLEEP_CLOUD_HEIGHT + bob
      );
    }
  }

  /** Characters say hi when the pet comes close or walks into their line of sight. */
  private updateNpcs(time: number): void {
    const pet = this.pet;
    if (!pet) return;
    const petFeet = { x: pet.x, y: pet.y + PET_FOOT_OFFSET };
    for (const npc of this.visibleNpcs()) {
      const noticed = noticesPet(npc.feet, npc.def.facing, petFeet);
      if (!noticed) npc.sleepCloud?.setVisible(true);
      // Someone with something to tell the pet doesn't do small talk.
      if (
        noticed &&
        !npc.sleepCloud?.visible &&
        !npc.noticing &&
        npc.def.id !== this.story.beatNpcId &&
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

    this.turnNpcTo(npc, petFeet);
    this.options.renderBubble?.(this, text, npc.sprite, npc.bubbles);
    this.events.emit(WORLD_EVENTS.NpcGreeted, { npcId: npc.def.id, text });
  }

  /** A character turns to look at the pet, then after a while back the way they were facing. */
  private turnNpcTo(npc: PlacedNpc, petFeet: { x: number; y: number }): void {
    this.faceNpc(
      npc,
      facingToward(petFeet.x - npc.feet.x, petFeet.y - npc.feet.y)
    );
    npc.turnBack?.remove();
    npc.turnBack = this.time.delayedCall(NPC_LOOK_MS, () => {
      npc.turnBack = null;
      this.faceNpc(npc, npc.def.facing);
    });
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
        const trunk = trunkCollider(index);
        if (!trunk) return;
        const baseY = rowIndex * WORLD_TILE_SIZE + trunk.y + trunk.height;
        this.add
          .image(
            col * WORLD_TILE_SIZE,
            rowIndex * WORLD_TILE_SIZE,
            WORLD_TILESET_KEY,
            index
          )
          .setOrigin(0)
          .setDepth(characterDepth(baseY));
      })
    );
  }

  /**
   * The tops of tall things (see OVERHEAD_TILES), each sorted against the pet by the bottom of the
   * tile they stand on: drawn over the pet when it's behind, and under it when it's in front.
   */
  private createOverheadTiles(): void {
    const { obstacles } = this.layers;
    obstacles.forEach((row, rowIndex) =>
      row.forEach((index, col) => {
        if (!OVERHEAD_TILES.includes(index)) return;
        let base = rowIndex;
        while (OVERHEAD_TILES.includes(obstacles[base + 1]?.[col])) base++;
        const baseY = (base + 2) * WORLD_TILE_SIZE;
        this.add
          .image(
            col * WORLD_TILE_SIZE,
            rowIndex * WORLD_TILE_SIZE,
            WORLD_TILESET_KEY,
            index
          )
          .setOrigin(0)
          .setDepth(characterDepth(baseY));
      })
    );
  }

  /** Invisible static boxes at each tree's and palm's trunk (see trunkCollider). */
  private createTreeColliders(): Phaser.GameObjects.Zone[] {
    const zones: Phaser.GameObjects.Zone[] = [];
    this.layers.obstacles.forEach((row, rowIndex) =>
      row.forEach((index, col) => {
        const trunk = trunkCollider(index);
        if (!trunk) return;
        const zone = this.add.zone(
          col * WORLD_TILE_SIZE + trunk.x + trunk.width / 2,
          rowIndex * WORLD_TILE_SIZE + trunk.y + trunk.height / 2,
          trunk.width,
          trunk.height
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
    const texture = this.layerTexture(key, widthPx, heightPx);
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

  /** Reuses the canvas from last time, unless that was for a world of another size. */
  private layerTexture(
    key: string,
    width: number,
    height: number
  ): Phaser.Textures.CanvasTexture | null {
    if (this.textures.exists(key)) {
      const texture = this.textures.get(key) as Phaser.Textures.CanvasTexture;
      if (texture.width === width && texture.height === height) return texture;
      this.textures.remove(key);
    }
    return this.textures.createCanvas(key, width, height);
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

  /** A saved position if the pet can stand there, otherwise the world's way in. */
  private resolveSpawn(saved: { x: number; y: number } | null): {
    x: number;
    y: number;
  } {
    const { world } = this.options;
    if (saved && canSpawnAt(this.layers, world.npcs, saved)) {
      return saved;
    }
    return entryPosition(world);
  }

  private destroyDetachedMasks(): void {
    this.grassFront?.clearMask(true);
    this.fenceFront?.clearMask(true);
    this.grassFrontMask?.destroy();
    this.fenceFrontMask?.destroy();
    for (const mask of this.npcGrassMasks) mask.destroy();
    this.npcGrassMasks = [];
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
      if (this.cameraLocked || this.inCutscene || !pointer.isDown) return;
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
