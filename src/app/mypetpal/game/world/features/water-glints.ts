import * as Phaser from 'phaser';
import { TilePoint, WATER_TILES, tileCenter } from '../world-map';
import { WorldContext, WorldFeature } from '../world-feature';

const GLINT_COLOR = 0xd8f1fb;
const GLINT_DEPTH = 1.5;
/** How far from the middle of a water tile a glint can be (px). */
const GLINT_SPREAD = 12;

/** Light moving on a world's water. */
export class WaterGlints implements WorldFeature {
  constructor(private readonly count = 85) {}

  create({ scene, layers }: WorldContext): void {
    const water: TilePoint[] = layers.obstacles.flatMap((tiles, row) =>
      tiles.flatMap((tile, col) =>
        WATER_TILES.includes(tile) ? [{ col, row }] : []
      )
    );
    if (water.length === 0) return;

    for (let i = 0; i < this.count; i++) {
      const glint = scene.add
        .rectangle(0, 0, Phaser.Math.Between(4, 8), 1.5, GLINT_COLOR)
        .setDepth(GLINT_DEPTH)
        .setAlpha(0);
      const place = () => {
        const { x, y } = tileCenter(Phaser.Utils.Array.GetRandom(water));
        glint.setPosition(
          x + Phaser.Math.Between(-GLINT_SPREAD, GLINT_SPREAD),
          y + Phaser.Math.Between(-GLINT_SPREAD, GLINT_SPREAD)
        );
      };
      place();
      scene.tweens.add({
        targets: glint,
        alpha: 0.9,
        duration: 900,
        delay: Phaser.Math.Between(0, 3000),
        yoyo: true,
        repeat: -1,
        repeatDelay: Phaser.Math.Between(250, 1400),
        onRepeat: place
      });
    }
  }
}
