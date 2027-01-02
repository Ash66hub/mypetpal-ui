import * as Phaser from 'phaser';
import {
  TilePoint,
  WATER_TILES,
  WorldLayers,
  WorldTile,
  tileCenter
} from '../world-map';
import { WorldContext, WorldFeature } from '../world-feature';
import { isAtBoat } from './boat-crossing';

const FERRY_KEY = 'world-ferry';
const FERRY_DEPTH = 2;
const ARRIVE_MS = 5000;
const HOP_MS = 420;
const SAIL_AWAY_MS = 4200;
/** How small and faint the ferry is, out by the island it sails from and to. */
const FAR_SCALE = 0.35;
const FAR_ALPHA = 0.2;

export interface Pier {
  /** The last plank, over the sea. */
  end: TilePoint;
  /** Just off the end of the pier, where the ferry ties up. */
  berth: TilePoint;
}

/**
 * The map's pier: a run of dock down into the sea, below the map's other dock (which is the one
 * the boat uses, at the top). Its end is its lowest plank.
 */
export function findPier({ ground, obstacles }: WorldLayers): Pier {
  let end: TilePoint | null = null;
  ground.forEach((tiles, row) =>
    tiles.forEach((tile, col) => {
      if (tile !== WorldTile.Dock) return;
      const below = obstacles[row + 1]?.[col];
      if (WATER_TILES.includes(below) && (!end || row > end.row))
        end = { col, row };
    })
  );
  const found = end as TilePoint | null;
  if (!found) throw new Error('A ferry needs a pier out into the sea');
  return { end: found, berth: { col: found.col, row: found.row + 1 } };
}

/** Whether a pet with its feet at `feet` is at the very end of the pier, up against the ferry. */
export function isAtBerth(
  { berth }: Pier,
  feet: { x: number; y: number }
): boolean {
  // The same as walking into a boat at the end of a dock that leads down the map
  return isAtBoat({ mooring: berth, heading: 1 }, feet);
}

export interface FerryOptions {
  /** The ferry comes once the story gets here. */
  comesAt: string;
  /** How long after that it sets off for the pier (ms), e.g. to wait for a cutscene to finish. */
  setsOffAfterMs?: number;
  /** Where it sails in from, and back to: an island out to sea. */
  home: TilePoint;
}

/**
 * A ferry from an island out to sea. Once the story reaches `comesAt`, it sails in from there to the
 * pier (or is already there, on coming back). Walking to the end of the pier takes the pet aboard,
 * and it sails back to its island: out of this world, through its exit.
 */
export class Ferry implements WorldFeature {
  private context!: WorldContext;
  private pier!: Pier;
  private ferry!: Phaser.GameObjects.Image;
  private isHere = false;
  private isArriving = false;
  private isArmed = false;
  private wasComing: boolean | null = null;
  /** It took the pet out through the world's exit, and brings it back from there. */
  private tookPetOut = false;
  /** The pet's size before it sailed away, which shrinks it into the distance. */
  private petScale = 1;

  constructor(private readonly options: FerryOptions) {}

  create(context: WorldContext): void {
    this.context = context;
    this.pier = findPier(context.layers);
    ensureFerryTexture(context.scene);
    const { x, y } = this.berthPosition();
    this.ferry = context.scene.add
      .image(x, y, FERRY_KEY)
      .setDepth(FERRY_DEPTH)
      .setVisible(false);
  }

  storyChanged(): void {
    const { story } = this.context;
    // Until the story's known, it's not known whether the ferry's already here
    if (!story.isReady) return;
    const isComing = story.hasReached(this.options.comesAt);
    // Already coming when the world was entered: it's just there
    if (this.wasComing === null) {
      this.wasComing = isComing;
      if (isComing) this.tieUp();
      return;
    }
    if (isComing && !this.wasComing) {
      this.isHere = true;
      this.isArriving = true;
      this.context.scene.time.delayedCall(
        this.options.setsOffAfterMs ?? 0,
        () => this.sailIn()
      );
    }
    this.wasComing = isComing;
  }

  update(): void {
    if (!isAtBerth(this.pier, this.context.petFeet())) {
      this.isArmed = true;
    } else if (this.isArmed && this.isHere && !this.isArriving) {
      this.isArmed = false;
      this.board();
    }
  }

  returnFromExit(): void {
    if (!this.tookPetOut) return;
    this.tookPetOut = false;
    this.tieUp();
    this.context.pet.setAlpha(1).setScale(this.petScale);
    this.context.endCutscene(this.pier.end);
  }

  /** Alongside the end of the pier, with the pier at its middle. */
  private berthPosition(): { x: number; y: number } {
    const { x, y } = tileCenter(this.pier.berth);
    return { x, y: y + 4 };
  }

  private tieUp(): void {
    const { x, y } = this.berthPosition();
    this.ferry
      .setPosition(x, y)
      .setVisible(true)
      .setScale(1)
      .setAlpha(1)
      .setFlipX(false);
    this.isHere = true;
  }

  /** In from its island, growing as it comes nearer, then a toast to say it's in. */
  private sailIn(): void {
    const { scene } = this.context;
    const { x, y } = this.berthPosition();
    const home = tileCenter(this.options.home);
    this.isArriving = true;
    this.isHere = true;
    this.ferry
      .setPosition(home.x, home.y)
      .setScale(FAR_SCALE)
      .setAlpha(FAR_ALPHA)
      .setFlipX(home.x > x)
      .setVisible(true);
    scene.tweens.add({
      targets: this.ferry,
      x,
      y,
      scale: 1,
      alpha: 1,
      duration: ARRIVE_MS,
      ease: 'Sine.easeOut',
      onComplete: () => {
        this.isArriving = false;
        this.ferry.setFlipX(false);
        this.context.toast('The ferry has come in at the pier!', '⛴️');
      }
    });
  }

  /** The pet hops aboard, and the ferry sails away, back to its island and into the mist. */
  private board(): void {
    const { context, ferry } = this;
    const { scene, pet } = context;
    const home = tileCenter(this.options.home);
    this.petScale = pet.scaleX;
    context.beginCutscene(20);
    context.playTransition();
    context.animatePet('walk_down');
    scene.tweens.chain({
      tweens: [
        {
          targets: pet,
          x: ferry.x,
          y: { value: ferry.y - 14, ease: 'Back.easeIn' },
          duration: HOP_MS
        },
        {
          targets: ferry,
          x: home.x,
          y: home.y,
          scale: FAR_SCALE,
          alpha: FAR_ALPHA,
          duration: SAIL_AWAY_MS,
          ease: 'Sine.easeIn',
          onStart: () => {
            context.animatePet('idle');
            ferry.setFlipX(home.x < ferry.x);
          },
          // The pet rides along on the deck
          onUpdate: () =>
            pet
              .setPosition(ferry.x, ferry.y - 14 * ferry.scale)
              .setScale(this.petScale * ferry.scale)
              .setAlpha(ferry.alpha)
        }
      ],
      onComplete: () => {
        this.tookPetOut = true;
        context.reachExit();
      }
    });
  }
}

/** Misty Isle's little ferry, seen from above: a white hull, a deck, a cabin and a funnel. */
function ensureFerryTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(FERRY_KEY)) return;
  const g = scene.make.graphics({}, false);
  const w = 104;
  const h = 44;
  // The hull, pointed at the bow (to the right)
  g.fillStyle(0x8e2a1f);
  g.fillPoints(
    [
      new Phaser.Geom.Point(2, 8),
      new Phaser.Geom.Point(w - 22, 6),
      new Phaser.Geom.Point(w - 2, h / 2),
      new Phaser.Geom.Point(w - 22, h - 6),
      new Phaser.Geom.Point(2, h - 8)
    ],
    true
  );
  g.fillStyle(0xfdfdfd);
  g.fillPoints(
    [
      new Phaser.Geom.Point(5, 10),
      new Phaser.Geom.Point(w - 23, 9),
      new Phaser.Geom.Point(w - 7, h / 2),
      new Phaser.Geom.Point(w - 23, h - 9),
      new Phaser.Geom.Point(5, h - 10)
    ],
    true
  );
  // The deck, the cabin with its windows, and the funnel
  g.fillStyle(0xc98b55);
  g.fillRect(8, 13, w - 34, h - 26);
  g.fillStyle(0xf3e3c3);
  g.fillRect(24, 12, 40, h - 24);
  g.fillStyle(0x7fc8f0);
  for (const x of [28, 38, 48]) g.fillRect(x, 15, 6, 4);
  g.fillStyle(0xc0392b);
  g.fillCircle(56, h / 2 + 2, 6);
  g.fillStyle(0xf1c40f);
  g.fillCircle(56, h / 2 + 2, 3);
  g.lineStyle(1, 0x5f646d);
  g.strokeRect(24, 12, 40, h - 24);
  g.generateTexture(FERRY_KEY, w, h);
  g.destroy();
}
