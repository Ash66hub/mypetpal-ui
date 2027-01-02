import * as Phaser from 'phaser';
import {
  TilePoint,
  WORLD_TILE_SIZE,
  WorldLayers,
  WorldTile,
  tileCenter
} from '../world-map';
import { WorldContext, WorldFeature } from '../world-feature';

/** The pet is walking into the door when its feet are this close below it (px). */
const DOOR_DISTANCE = 8;
const ENTER_MS = 450;
const PAN_MS = 900;
/** How long the light shines before the camera comes back down (ms). */
const SHINE_MS = 2600;
/** From the lamp coming on to the pet being back at the door (ms). */
export const LIGHTING_MS = SHINE_MS + PAN_MS;
/** Over the pet and the tower, like the labels. */
const LIGHT_DEPTH = 4.5;
const BEAM_LENGTH = 9 * WORLD_TILE_SIZE;
const BEAM_SPREAD = 0.22;
const BEAM_TURN_MS = 6000;

export interface LighthouseSpot {
  door: TilePoint;
  lantern: TilePoint;
  /** Where the pet stands to go in. */
  front: TilePoint;
}

/** Where the map's lighthouse is: its door at the bottom, and its lantern at the top. */
export function findLighthouse({ obstacles }: WorldLayers): LighthouseSpot {
  for (let row = 0; row < obstacles.length; row++) {
    const col = obstacles[row].indexOf(WorldTile.LighthouseDoor);
    if (col < 0) continue;
    let top = row;
    while (obstacles[top - 1]?.[col] === WorldTile.LighthouseTower) top--;
    const lantern =
      obstacles[top - 1]?.[col] === WorldTile.LighthouseLantern ? top - 1 : top;
    return {
      door: { col, row },
      lantern: { col, row: lantern },
      front: { col, row: row + 1 }
    };
  }
  throw new Error('A lighthouse needs a door on the map');
}

/** Whether a pet with its feet at `feet` is right up against the door, from below. */
export function isAtDoor(
  { door }: LighthouseSpot,
  feet: { x: number; y: number }
): boolean {
  const doorBottom = (door.row + 1) * WORLD_TILE_SIZE;
  return (
    Math.floor(feet.x / WORLD_TILE_SIZE) === door.col &&
    feet.y >= doorBottom &&
    feet.y <= doorBottom + DOOR_DISTANCE
  );
}

export interface LighthouseOptions {
  /** Its door opens from this step on; before that, it's locked. */
  opensAt: string;
  /** The step that lighting it reaches. */
  reaches: string;
}

/**
 * The lighthouse on the point. Its door is locked until it's been repaired; then going in through
 * it climbs the tower and lights the lamp, which sweeps its beam over the sea from then on.
 */
export class Lighthouse implements WorldFeature {
  private context!: WorldContext;
  private spot!: LighthouseSpot;
  private glow: Phaser.GameObjects.Arc | null = null;
  private beam: Phaser.GameObjects.Graphics | null = null;
  /** The pet has to walk up to the door. Being put there doesn't count. */
  private isArmed = false;
  private isLighting = false;

  constructor(private readonly options: LighthouseOptions) {}

  create(context: WorldContext): void {
    this.context = context;
    this.spot = findLighthouse(context.layers);
  }

  storyChanged(): void {
    if (this.context.story.hasReached(this.options.reaches)) this.lightUp();
  }

  update(): void {
    const { context, options } = this;
    if (!isAtDoor(this.spot, context.petFeet())) {
      this.isArmed = true;
      return;
    }
    if (!this.isArmed || this.isLighting) return;
    this.isArmed = false;
    if (context.story.hasReached(options.reaches)) {
      context.toast('The light is shining. Time to catch that ferry!', '✨');
    } else if (!context.story.hasReached(options.opensAt)) {
      context.toast(
        'The lighthouse door is locked tight. The stairs inside need mending first.',
        '🔒'
      );
    } else {
      this.climbAndLight();
    }
  }

  /** The pet goes in, the camera goes up the tower, and the lamp comes on. */
  private climbAndLight(): void {
    const { context, spot } = this;
    const { scene, pet } = context;
    const camera = scene.cameras.main;
    const lantern = tileCenter(spot.lantern);
    const door = tileCenter(spot.door);
    this.isLighting = true;
    context.beginCutscene();
    context.animatePet('walk_up');
    scene.tweens.add({
      targets: pet,
      y: pet.y - 10,
      alpha: 0,
      duration: ENTER_MS,
      onComplete: () => {
        camera.stopFollow();
        camera.pan(
          lantern.x,
          lantern.y,
          PAN_MS,
          'Sine.easeInOut',
          false,
          (_c, progress) => {
            if (progress < 1) return;
            camera.flash(500, 255, 240, 190);
            this.lightUp();
            context.toast('The Lighthouse is shining again!', '✨');
            context.advance(this.options.reaches);
            scene.time.delayedCall(SHINE_MS, () => this.comeBackDown(door));
          }
        );
      }
    });
  }

  private comeBackDown(door: { x: number; y: number }): void {
    const { context, spot } = this;
    const { scene, pet } = context;
    scene.cameras.main.pan(
      door.x,
      door.y,
      PAN_MS,
      'Sine.easeInOut',
      false,
      (_c, progress) => {
        if (progress < 1) return;
        pet.setAlpha(1);
        context.animatePet('idle');
        context.endCutscene(spot.front);
        this.isLighting = false;
        context.toast('A ferry horn sounds from Misty Isle!', '📯');
      }
    );
  }

  /** A warm glow in the lantern, and a beam sweeping round. */
  private lightUp(): void {
    if (this.glow) return;
    const { scene } = this.context;
    const { x, y } = tileCenter(this.spot.lantern);
    const lampY = y - 6;
    this.glow = scene.add
      .circle(x, lampY, 10, 0xfff1a8, 0.9)
      .setDepth(LIGHT_DEPTH)
      .setBlendMode(Phaser.BlendModes.ADD);
    scene.tweens.add({
      targets: this.glow,
      scale: 1.5,
      alpha: 0.6,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
    const beam = scene.add
      .graphics()
      .setDepth(LIGHT_DEPTH)
      .setPosition(x, lampY);
    beam.setBlendMode(Phaser.BlendModes.ADD);
    for (const side of [0, Math.PI]) {
      beam.fillStyle(0xfff1a8, 0.22);
      beam.fillTriangle(
        0,
        0,
        Math.cos(side - BEAM_SPREAD) * BEAM_LENGTH,
        Math.sin(side - BEAM_SPREAD) * BEAM_LENGTH,
        Math.cos(side + BEAM_SPREAD) * BEAM_LENGTH,
        Math.sin(side + BEAM_SPREAD) * BEAM_LENGTH
      );
    }
    this.beam = beam;
    scene.tweens.addCounter({
      from: 0,
      to: Math.PI * 2,
      duration: BEAM_TURN_MS,
      repeat: -1,
      onUpdate: tween => beam.setRotation(tween.getValue() ?? 0)
    });
  }
}
