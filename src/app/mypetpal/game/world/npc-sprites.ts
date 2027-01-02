import * as Phaser from 'phaser';
import { NpcAccessory, NpcLook } from './npcs';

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
    if (look.accessories?.length) {
      drawAccessories(ctx, canvas.width, look.accessories);
    }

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

/** Paints themed pixel-art outfits/accessories onto the 4 standing facing frames. */
function drawAccessories(
  ctx: CanvasRenderingContext2D,
  sheetWidth: number,
  accessories: readonly NpcAccessory[]
): void {
  const columns = Math.floor(sheetWidth / FRAME_SIZE);
  const frameOrigin = (frame: number) => ({
    x: (frame % columns) * FRAME_SIZE,
    y: Math.floor(frame / columns) * FRAME_SIZE
  });

  const px = (
    ox: number,
    oy: number,
    x: number,
    y: number,
    color: string,
    w = 1,
    h = 1
  ) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox + x, oy + y, w, h);
  };

  for (const accessory of accessories) {
    for (const [facing, frame] of Object.entries(NPC_FACING_FRAMES) as [
      keyof typeof NPC_FACING_FRAMES,
      number
    ][]) {
      const { x: ox, y: oy } = frameOrigin(frame);
      if (accessory === 'sunglasses') {
        if (facing === 'down') {
          // Dark frames & bridge across both eyes (y=12..13)
          px(ox, oy, 12, 12, '#141a2e', 3, 2);
          px(ox, oy, 15, 12, '#141a2e', 2, 1);
          px(ox, oy, 17, 12, '#141a2e', 3, 2);
          // Lens glints
          px(ox, oy, 13, 12, '#58e1d0', 1, 1);
          px(ox, oy, 18, 12, '#58e1d0', 1, 1);
        } else if (facing === 'right') {
          px(ox, oy, 16, 12, '#141a2e', 4, 2);
          px(ox, oy, 13, 12, '#141a2e', 3, 1);
          px(ox, oy, 18, 12, '#58e1d0', 1, 1);
        } else if (facing === 'left') {
          px(ox, oy, 12, 12, '#141a2e', 4, 2);
          px(ox, oy, 16, 12, '#141a2e', 3, 1);
          px(ox, oy, 13, 12, '#58e1d0', 1, 1);
        }
      } else if (accessory === 'trunks') {
        if (facing === 'down' || facing === 'up') {
          // Ocean-teal swim trunks with crisp white stripe
          px(ox, oy, 13, 20, '#0f9b9b', 6, 3);
          px(ox, oy, 13, 20, '#f4f1ea', 6, 1);
          px(ox, oy, 13, 21, '#12c2b6', 2, 2);
          px(ox, oy, 17, 21, '#0b7278', 2, 2);
        } else {
          px(ox, oy, 14, 20, '#0f9b9b', 4, 3);
          px(ox, oy, 14, 20, '#f4f1ea', 4, 1);
        }
      } else if (accessory === 'lifeguard') {
        // Red sun visor on forehead + red lifeguard swimsuit with white stripe
        if (facing === 'down') {
          px(ox, oy, 12, 9, '#d63031', 8, 2);
          px(ox, oy, 12, 10, '#f4f1ea', 8, 1);
          px(ox, oy, 13, 18, '#d63031', 6, 4);
          px(ox, oy, 13, 20, '#f4f1ea', 6, 1);
          px(ox, oy, 14, 18, '#ff7675', 1, 2);
        } else if (facing === 'up') {
          px(ox, oy, 12, 9, '#b22222', 8, 2);
          px(ox, oy, 13, 18, '#d63031', 6, 4);
          px(ox, oy, 13, 20, '#f4f1ea', 6, 1);
        } else if (facing === 'right') {
          px(ox, oy, 14, 9, '#d63031', 5, 2);
          px(ox, oy, 18, 10, '#f4f1ea', 3, 1);
          px(ox, oy, 14, 18, '#d63031', 4, 4);
          px(ox, oy, 14, 20, '#f4f1ea', 4, 1);
        } else {
          px(ox, oy, 13, 9, '#d63031', 5, 2);
          px(ox, oy, 11, 10, '#f4f1ea', 3, 1);
          px(ox, oy, 14, 18, '#d63031', 4, 4);
          px(ox, oy, 14, 20, '#f4f1ea', 4, 1);
        }
      } else if (accessory === 'captain-hat') {
        if (facing === 'down' || facing === 'up') {
          // Crisp white captain's crown, navy band & visor, tiny gold badge
          px(ox, oy, 12, 5, '#1b2a4a', 8, 1);
          px(ox, oy, 11, 6, '#f4f1ea', 10, 2);
          px(ox, oy, 12, 8, '#1b2a4a', 8, 1);
          if (facing === 'down') {
            px(ox, oy, 11, 9, '#0f172a', 10, 1);
            px(ox, oy, 15, 6, '#f4c150', 2, 1);
          }
        } else if (facing === 'right') {
          px(ox, oy, 13, 5, '#1b2a4a', 6, 1);
          px(ox, oy, 12, 6, '#f4f1ea', 8, 2);
          px(ox, oy, 13, 8, '#1b2a4a', 7, 1);
          px(ox, oy, 16, 9, '#0f172a', 5, 1);
          px(ox, oy, 17, 6, '#f4c150', 1, 1);
        } else {
          px(ox, oy, 13, 5, '#1b2a4a', 6, 1);
          px(ox, oy, 12, 6, '#f4f1ea', 8, 2);
          px(ox, oy, 12, 8, '#1b2a4a', 7, 1);
          px(ox, oy, 11, 9, '#0f172a', 5, 1);
          px(ox, oy, 14, 6, '#f4c150', 1, 1);
        }
      }
    }
  }
}
