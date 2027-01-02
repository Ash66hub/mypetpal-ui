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
/** How far the boat sails out before the trip to another world fades out (tiles). */
const SAIL_AWAY_TILES = 3;

export interface BoatRoute {
  /** On land, at the shore end of the dock. */
  shore: TilePoint;
  /** Where the boat is tied up: just off the end of the dock. */
  mooring: TilePoint;
  /** The last of the water before the far bank, or before the edge of the map. */
  landing: TilePoint;
  /** Which way the dock leads out over the water: 1 is down the map, -1 is up it. */
  heading: 1 | -1;
}

/**
 * The way across from a map's dock, which has to lead from the shore into open water. It can lead
 * down the map (the meadow's, across the river) or up it (the beach's, back across).
 */
export function findBoatRoute({ ground, obstacles }: WorldLayers): BoatRoute {
  const top = ground.findIndex(row => row.includes(WorldTile.Dock));
  if (top < 1) throw new Error('A boat crossing needs a dock on the map');
  const col = ground[top].indexOf(WorldTile.Dock);
  const isWater = (row: number) => WATER_TILES.includes(obstacles[row]?.[col]);
  const isDock = (row: number) => ground[row]?.[col] === WorldTile.Dock;

  let bottom = top;
  while (isDock(bottom + 1)) bottom++;
  const heading = isWater(top - 1) ? -1 : 1;
  const shoreEnd = heading === 1 ? top : bottom;
  const waterEnd = heading === 1 ? bottom : top;

  const mooring = waterEnd + heading;
  if (!isWater(mooring)) throw new Error('The dock has to end in water');
  let landing = mooring;
  while (isWater(landing + heading)) landing += heading;
  return {
    shore: { col, row: shoreEnd - heading },
    mooring: { col, row: mooring },
    landing: { col, row: landing },
    heading
  };
}

/** Whether a pet with its feet at `feet` is at the very end of the dock, up against the boat. */
export function isAtBoat(
  { mooring, heading }: Pick<BoatRoute, 'mooring' | 'heading'>,
  feet: { x: number; y: number }
): boolean {
  if (Math.floor(feet.x / WORLD_TILE_SIZE) !== mooring.col) return false;
  // The edge of the mooring tile that the dock meets
  const dockEnd =
    (heading === 1 ? mooring.row : mooring.row + 1) * WORLD_TILE_SIZE;
  const intoBoat = (feet.y - dockEnd) * heading;
  return intoBoat >= -BOARDING_DISTANCE && intoBoat <= 0;
}

export interface BoatCrossingOptions {
  /** The boat is only there from this story step on; always, if left out. */
  availableFrom?: string;
  /**
   * Sails off to this world, without the world's exit (no story step, no card). Otherwise it's the
   * world's exit: across to the far bank, then whatever `exit` says.
   */
  sailsTo?: string;
}

/**
 * A boat at the end of the map's dock. Walking into it sails the pet out of this world: across to
 * the far bank and the world's exit, or off to the world in `sailsTo`.
 */
export class BoatCrossing implements WorldFeature {
  private context!: WorldContext;
  private route!: BoatRoute;
  private boat!: Phaser.GameObjects.Image;
  /** The pet has to walk up to the boat to set sail. Being put there doesn't count. */
  private isArmed = false;
  /** It took the pet out through the world's exit, and brings it back from there. */
  private tookPetOut = false;

  constructor(private readonly options: BoatCrossingOptions = {}) {}

  create(context: WorldContext): void {
    this.context = context;
    this.route = findBoatRoute(context.layers);
    ensureBoatTexture(context.scene);
    const { x, y } = tileCenter(this.route.mooring);
    this.boat = context.scene.add
      .image(x, y, WORLD_BOAT_KEY)
      .setDepth(BOAT_DEPTH)
      // Its bow out over the water
      .setFlipY(this.route.heading === -1);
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
    if (!this.tookPetOut) return;
    this.tookPetOut = false;
    const { x, y } = tileCenter(this.route.mooring);
    this.boat.setPosition(x, y);
    this.context.endCutscene(this.route.shore);
  }

  private isAvailable(): boolean {
    const { availableFrom } = this.options;
    return !availableFrom || this.context.story.hasReached(availableFrom);
  }

  /** The pet hops into the boat and sails off. */
  private setSail(): void {
    const { context, boat, options } = this;
    const { scene, pet } = context;
    const { heading } = this.route;
    const toY = options.sailsTo
      ? boat.y + heading * SAIL_AWAY_TILES * WORLD_TILE_SIZE
      : tileCenter(this.route.landing).y;
    const sailSeconds = Math.abs(toY - boat.y) / SAIL_SPEED;
    context.beginCutscene(heading * LOOK_AHEAD);
    context.playTransition();
    context.animatePet(heading === 1 ? 'walk_down' : 'walk_up');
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
          y: toY,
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
      onComplete: () => {
        if (options.sailsTo) {
          context.travelTo(options.sailsTo);
        } else {
          this.tookPetOut = true;
          context.reachExit();
        }
      }
    });
  }
}
