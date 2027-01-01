import * as Phaser from 'phaser';
import {
  TilePoint,
  WATER_TILES,
  WORLD_TILE_SIZE,
  WorldLayers,
  WorldTile,
  tileCenter
} from '../world-map';
import { WORLD_BOAT_KEY, ensureBoatTexture } from '../world-tiles';
import { WorldContext, WorldFeature } from '../world-feature';

/** How far a pet's sprite sits above the middle of the boat it's in. */
const PET_IN_BOAT_OFFSET = 7;
const BOAT_DEPTH = 2;
const HOP_MS = 420;
/** Sailing speed, in world px per second, so a wider river takes longer to cross. */
const SAIL_SPEED = 23;
const SWAYS_PER_SECOND = 1;
/** The pet is walking into the boat when its feet are this close to the end of the dock (px). */
const BOARDING_DISTANCE = 6;
/** How far ahead of the boat the camera looks, to bring the far bank into view (px). */
const LOOK_AHEAD = 26;

export interface BoatRoute {
  /** On land, at the top of the dock. */
  shore: TilePoint;
  /** Where the boat is tied up: just off the end of the dock. */
  mooring: TilePoint;
  /** The last of the water before the far bank. */
  landing: TilePoint;
}

/** The way across from a map's dock, which has to lead down from the shore into open water. */
export function findBoatRoute({ ground, obstacles }: WorldLayers): BoatRoute {
  const top = ground.findIndex(row => row.includes(WorldTile.Dock));
  if (top < 1) throw new Error('A boat crossing needs a dock on the map');
  const col = ground[top].indexOf(WorldTile.Dock);
  const isWater = (row: number) => WATER_TILES.includes(obstacles[row]?.[col]);

  let mooring = top;
  while (ground[mooring]?.[col] === WorldTile.Dock) mooring++;
  if (!isWater(mooring)) throw new Error('The dock has to end in water');
  let landing = mooring;
  while (isWater(landing + 1)) landing++;
  return {
    shore: { col, row: top - 1 },
    mooring: { col, row: mooring },
    landing: { col, row: landing }
  };
}

/** Whether a pet with its feet at `feet` is at the very end of the dock, up against the boat. */
export function isAtBoat(
  { mooring }: BoatRoute,
  feet: { x: number; y: number }
): boolean {
  const dockEnd = mooring.row * WORLD_TILE_SIZE;
  return (
    Math.floor(feet.x / WORLD_TILE_SIZE) === mooring.col &&
    feet.y >= dockEnd - BOARDING_DISTANCE &&
    feet.y <= dockEnd
  );
}

/**
 * A boat at the end of the map's dock. Once the story gets to `availableFrom`, walking into the boat
 * sails the pet across to the far bank, and out of this world.
 */
export class BoatCrossing implements WorldFeature {
  private context!: WorldContext;
  private route!: BoatRoute;
  private boat!: Phaser.GameObjects.Image;
  /** The pet has to walk up to the boat to set sail. Being put there doesn't count. */
  private isArmed = false;

  constructor(private readonly options: { availableFrom: string }) {}

  create(context: WorldContext): void {
    this.context = context;
    this.route = findBoatRoute(context.layers);
    ensureBoatTexture(context.scene);
    const { x, y } = tileCenter(this.route.mooring);
    this.boat = context.scene.add
      .image(x, y, WORLD_BOAT_KEY)
      .setDepth(BOAT_DEPTH);
  }

  storyChanged(): void {
    this.boat.setVisible(this.isAvailable());
  }

  update(): void {
    if (!isAtBoat(this.route, this.context.petFeet())) {
      this.isArmed = true;
    } else if (this.isArmed && this.isAvailable()) {
      this.isArmed = false;
      this.setSail();
    }
  }

  returnFromExit(): void {
    const { x, y } = tileCenter(this.route.mooring);
    this.boat.setPosition(x, y);
    this.context.endCutscene(this.route.shore);
  }

  private isAvailable(): boolean {
    return this.context.story.hasReached(this.options.availableFrom);
  }

  /** The pet hops into the boat and sails to the far bank. */
  private setSail(): void {
    const { context, boat } = this;
    const { scene, pet } = context;
    const landingY = tileCenter(this.route.landing).y;
    const sailSeconds = (landingY - boat.y) / SAIL_SPEED;
    context.beginCutscene(LOOK_AHEAD);
    context.animatePet('walk_down');
    scene.tweens.chain({
      tweens: [
        {
          targets: pet,
          x: boat.x,
          y: { value: boat.y - PET_IN_BOAT_OFFSET, ease: 'Back.easeIn' },
          duration: HOP_MS
        },
        {
          targets: boat,
          y: boat.y + 2,
          duration: 160,
          yoyo: true,
          onStart: () => context.animatePet('idle'),
          onUpdate: () => pet.setY(boat.y - PET_IN_BOAT_OFFSET)
        },
        {
          targets: boat,
          y: landingY,
          duration: sailSeconds * 1000,
          ease: 'Sine.easeInOut',
          onUpdate: (tween: Phaser.Tweens.Tween) => {
            const seconds = tween.progress * sailSeconds;
            const sway =
              Math.sin(seconds * SWAYS_PER_SECOND * Math.PI * 2) * 1.2;
            pet.setPosition(boat.x, boat.y - PET_IN_BOAT_OFFSET + sway * 0.4);
            boat.setAngle(sway);
          },
          onComplete: () => boat.setAngle(0)
        }
      ],
      onComplete: () => context.reachExit()
    });
  }
}
