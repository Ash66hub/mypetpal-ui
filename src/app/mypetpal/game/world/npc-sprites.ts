import * as Phaser from 'phaser';
import { NpcLook } from './npcs';

const FRAME_SIZE = 32;

/** Frame numbers in the pet sprite sheets for standing still facing each way. */
export const NPC_FACING_FRAMES = {
  down: 32,
  right: 40,
  up: 48,
  left: 56
} as const;

export function npcTextureKey(worldId: string, npcId: string): string {
  return `world-npc-${worldId}-${npcId}`;
}

/** Ensures the idle breathing animation (frames 0..3) exists for an NPC texture. */
export function ensureNpcIdleAnim(scene: Phaser.Scene, key: string): void {
  const idleKey = `${key}_idle`;
  if (!scene.anims.exists(idleKey)) {
    scene.anims.create({
      key: idleKey,
      frames: scene.anims.generateFrameNumbers(key, { start: 0, end: 3 }),
      frameRate: 6,
      repeat: -1
    });
  }
}

/**
 * Makes a recoloured copy of a pet sprite sheet (same frames and numbering) as the texture
 * `key`, plus an idle animation for it. Dark outlines and near-white highlights are kept as they
 * are. The source sheet must already be loaded.
 */
export function ensureNpcTexture(
  scene: Phaser.Scene,
  key: string,
  look: NpcLook
): void {
  if (!scene.textures.exists(key)) {
    const source = scene.textures
      .get(look.sheet)
      .getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    recolour(image.data, look);
    ctx.putImageData(image, 0, 0);

    const texture = scene.textures.addCanvas(key, canvas);
    if (!texture) return;
    const columns = Math.floor(canvas.width / FRAME_SIZE);
    const rows = Math.floor(canvas.height / FRAME_SIZE);
    for (let i = 0; i < columns * rows; i++) {
      texture.add(
        i,
        0,
        (i % columns) * FRAME_SIZE,
        Math.floor(i / columns) * FRAME_SIZE,
        FRAME_SIZE,
        FRAME_SIZE
      );
    }
  }

  ensureNpcIdleAnim(scene, key);
}

function recolour(pixels: Uint8ClampedArray, look: NpcLook): void {
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    // Keep outlines and eye highlights.
    if (l < 0.16 || (l > 0.9 && s < 0.15)) continue;
    const [r, g, b] = hslToRgb(
      (((h + look.hue / 360) % 1) + 1) % 1,
      Math.min(1, s * look.saturation),
      Math.min(0.95, l * look.lightness)
    );
    pixels[i] = r;
    pixels[i + 1] = g;
    pixels[i + 2] = b;
  }
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [
    Math.round(channel(h + 1 / 3) * 255),
    Math.round(channel(h) * 255),
    Math.round(channel(h - 1 / 3) * 255)
  ];
}
