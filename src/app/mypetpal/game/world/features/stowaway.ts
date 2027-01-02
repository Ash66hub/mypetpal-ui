import * as Phaser from 'phaser';
import { WORLD_TILE_SIZE, WorldTile, tileCenter } from '../world-map';
import { WorldContext, WorldFeature, WorldNpcHandle } from '../world-feature';
import { findBoatRoute } from './boat-crossing';

const HOP_MS = 650;
/** How high the character jumps, at the top of the hop (px). */
const HOP_HEIGHT = 28;
/** The pause after landing before they start talking (ms). */
const TALK_DELAY_MS = 250;
/** Further from the boat than this, they're just there, without jumping out (tiles). */
const SURPRISE_RANGE = 6;

export interface StowawayOptions {
  npcId: string;
  /** They hide in the boat until the story gets here (talking to them reaches it). */
  hidesUntil: string;
}

/**
 * A character hiding in the boat at the dock. When the pet steps off the dock onto the shore, they
 * jump out behind it, land on their tile and start talking.
 */
export class Stowaway implements WorldFeature {
  private context!: WorldContext;
  private npc: WorldNpcHandle | null = null;
  private boat = { x: 0, y: 0 };
  private isHiding = false;
  private hasJumped = false;
  /** Whether the story's known yet; until then, they stay hidden but don't jump out. */
  private canJump = false;

  constructor(private readonly options: StowawayOptions) {}

  create(context: WorldContext): void {
    this.context = context;
    this.npc = context.npc(this.options.npcId);
    this.boat = tileCenter(findBoatRoute(context.layers).mooring);
  }

  storyChanged(): void {
    const { story } = this.context;
    this.canJump = story.isReady;
    const hides =
      !this.hasJumped &&
      (!story.isReady || !story.hasReached(this.options.hidesUntil));
    if (hides === this.isHiding) return;
    this.isHiding = hides;
    this.npc?.setHidden(hides);
  }

  update(): void {
    if (!this.isHiding || !this.canJump || !this.npc) return;
    const { col, row } = this.context.petTile();
    const ground = this.context.layers.ground[row]?.[col];
    if (ground === WorldTile.Dock) return;

    this.isHiding = false;
    this.hasJumped = true;
    const feet = this.context.petFeet();
    const distance = Math.hypot(feet.x - this.boat.x, feet.y - this.boat.y);
    const shouldJump = distance <= SURPRISE_RANGE * WORLD_TILE_SIZE;
    if (shouldJump) this.context.holdForEvent(true);
    this.npc.setHidden(false);
    if (shouldJump) this.jumpOut(this.npc);
  }

  /** From the boat, in an arc over the dock, down onto their tile. */
  private jumpOut(npc: WorldNpcHandle): void {
    const { scene } = this.context;
    const { sprite } = npc;
    // Shown, they're standing on their tile
    const to = { x: sprite.x, y: sprite.y };
    const from = { x: this.boat.x, y: this.boat.y - (npc.feet.y - to.y) };
    sprite.setPosition(from.x, from.y);
    scene.tweens.addCounter({
      from: 0,
      to: 1,
      duration: HOP_MS,
      onUpdate: tween => {
        const t = tween.getValue() ?? 0;
        sprite.setPosition(
          Phaser.Math.Linear(from.x, to.x, t),
          Phaser.Math.Linear(from.y, to.y, t) -
            Math.sin(t * Math.PI) * HOP_HEIGHT
        );
      },
      onComplete: () => {
        sprite.setPosition(to.x, to.y);
        scene.tweens.add({
          targets: sprite,
          scaleY: sprite.scaleY * 0.85,
          duration: 90,
          yoyo: true
        });
        scene.time.delayedCall(TALK_DELAY_MS, () => {
          this.context.holdForEvent(false);
          this.context.talkTo(this.options.npcId);
        });
      }
    });
  }
}
