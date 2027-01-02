import * as Phaser from 'phaser';
import { TilePoint, tileCenter } from '../world-map';
import { WorldContext, WorldFeature } from '../world-feature';

/** Over the sea and its glints, but under the characters. */
const ISLAND_DEPTH = 1.6;
/** Faded, as it's far away. */
const ISLAND_ALPHA = 0.6;

/**
 * An island far out to sea, just visible through the mist: somewhere the pet can't walk to, but
 * might sail to one day (Misty Isle, off the beach).
 */
export class DistantIsland implements WorldFeature {
  constructor(private readonly options: { at: TilePoint }) {}

  create({ scene }: WorldContext): void {
    const { x, y } = tileCenter(this.options.at);
    const island = scene.add.graphics();
    // The shore, then a hill, with a couple of palms
    island.fillStyle(0xf0d898);
    island.fillEllipse(0, 14, 170, 34);
    island.fillStyle(0x4e8a3a);
    island.fillEllipse(-14, 2, 120, 40);
    island.fillStyle(0x3b6f2c);
    island.fillEllipse(-30, -6, 60, 30);
    for (const [px, height] of [
      [44, 26],
      [60, 20]
    ]) {
      island.fillStyle(0x6d4526);
      island.fillRect(px, 10 - height, 3, height);
      island.fillStyle(0x2e7d32);
      island.fillEllipse(px + 1, 8 - height, 22, 8);
    }
    island.setPosition(x, y).setAlpha(ISLAND_ALPHA).setDepth(ISLAND_DEPTH);

    // Mist drifting across it
    for (const [dx, dy, width] of [
      [-40, -4, 150],
      [30, 12, 130],
      [-10, 22, 190]
    ]) {
      const mist = scene.add
        .ellipse(x + dx, y + dy, width, 14, 0xffffff, 0.35)
        .setDepth(ISLAND_DEPTH + 0.01);
      scene.tweens.add({
        targets: mist,
        x: mist.x + Phaser.Math.Between(24, 40),
        alpha: 0.15,
        duration: Phaser.Math.Between(4000, 6500),
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }
  }
}
