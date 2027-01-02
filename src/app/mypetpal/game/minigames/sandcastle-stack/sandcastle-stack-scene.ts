import Phaser from 'phaser';

/** Points for a layer of sand that lands, and for one that lands just right. */
export const BLOCK_POINTS = 10;
export const PERFECT_POINTS = 25;
/** A pour this close to the layer below (px) counts as perfect, and keeps the layer whole. */
export const PERFECT_PX = 5;
/** Every this many layers, a wave rolls in and nudges the top of the castle. */
const WAVE_EVERY = 6;
const WAVE_NUDGE_PX = 8;
const LAYER_HEIGHT = 26;
const START_WIDTH = 200;
/** How fast the bucket swings (px/s), at first, more with each layer, and at most. */
const START_SWING = 170;
const SWING_PER_LAYER = 9;
const TOP_SWING = 480;
/** How high above the castle the bucket swings, in layers. */
const BUCKET_HEIGHT_LAYERS = 3.4;
const TIP_MS = 140;
/** From tipping the bucket to the sand having landed (ms). */
const POUR_MS = 420;
const GRAINS = 34;

/** What a round is worth; the API gives the same (MiniGameScoresController.Games). */
export function sandcastleExp(score: number): number {
  return Math.min(200, Math.floor(score / 10) * 2);
}

export interface Landing {
  /** Where the part that stays is, and how wide. */
  left: number;
  width: number;
  isPerfect: boolean;
}

/**
 * Where a layer poured at `left` lands on the layer below: the part over it stays, and the rest
 * crumbles off. Null if it misses altogether. A near miss counts as perfect, and lines up.
 */
export function land(
  left: number,
  width: number,
  below: { left: number; width: number }
): Landing | null {
  if (Math.abs(left - below.left) <= PERFECT_PX) {
    return {
      left: below.left,
      width: Math.min(width, below.width),
      isPerfect: true
    };
  }
  const from = Math.max(left, below.left);
  const to = Math.min(left + width, below.left + below.width);
  if (to - from <= 0) return null;
  return { left: from, width: to - from, isPerfect: false };
}

/** A layer of the castle: where it is, and its picture. */
interface Layer {
  left: number;
  width: number;
  /** The top of the layer, in the world container. */
  y: number;
  art: Phaser.GameObjects.Graphics;
}

const FONT = '"Press Start 2P"';
const COLORS = {
  sky: 0x8fd3f0,
  skyHigh: 0x5fb8e6,
  sun: 0xfff1a8,
  cloud: 0xffffff,
  sea: 0x2a9db5,
  seaDark: 0x1f84a0,
  foam: 0xd8f1fb,
  beach: 0xf0d898,
  wetSand: 0xcfae6c,
  sand: 0xe8c77e,
  sandLight: 0xf6dca0,
  sandDark: 0xc9a55c,
  sandShade: 0xa9823f,
  window: 0x5a3d1c,
  bucket: 0xe74c3c,
  bucketDark: 0xa93226,
  bucketBand: 0xf9d71c,
  handle: 0x7f8c8d,
  flag: 0xe74c3c
};

/**
 * Sandcastle Stack, Marina's challenge. A bucket of sand swings back and forth over the castle:
 * tip it to pour the next layer onto the one below. What hangs over the edge crumbles away, so the
 * layers get narrower as the castle grows, unless they land just right. It's over when one misses.
 */
export class SandcastleStackScene extends Phaser.Scene {
  private width = 0;
  private height = 0;
  /** Everything that moves down the screen as the castle grows, so its top stays in view. */
  private world!: Phaser.GameObjects.Container;
  private tower: Layer[] = [];
  private battlements!: Phaser.GameObjects.Graphics;
  private bucket!: Phaser.GameObjects.Image;
  /** The layer the bucket will pour: where it'll land, and a faint outline of it under the bucket. */
  private pour = { left: 0, width: START_WIDTH };
  private guide!: Phaser.GameObjects.Graphics;
  private direction = 1;
  private isPouring = false;
  private isOver = false;
  private score = 0;
  private scoreText!: Phaser.GameObjects.Text;
  private groundY = 0;

  private targetScore: number | null = null;
  private musicVolume = 0.5;
  private startMuted = false;

  constructor() {
    super({ key: 'SandcastleStackScene' });
  }

  init(data: {
    musicVolume?: number;
    isMuted?: boolean;
    targetScore?: number | null;
  }): void {
    this.targetScore = data.targetScore ?? null;
    if (data.musicVolume !== undefined) this.musicVolume = data.musicVolume;
    if (data.isMuted !== undefined) this.startMuted = data.isMuted;
    this.tower = [];
    this.direction = 1;
    this.isPouring = false;
    this.isOver = false;
    this.score = 0;
  }

  preload(): void {
    this.load.audio(
      'bg_music',
      'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/mini-game-music-1.ogg'
    );
  }

  create(): void {
    this.width = this.cameras.main.width;
    this.height = this.cameras.main.height;
    this.makeBucketTexture();
    this.drawSky();

    this.world = this.add.container(0, 0);
    this.groundY = this.height - 80;
    this.drawBeach();

    // The gatehouse at the bottom, which the first layer goes on
    const baseWidth = START_WIDTH + 40;
    const base = this.addLayer(
      (this.width - baseWidth) / 2,
      baseWidth,
      this.groundY - LAYER_HEIGHT * 2,
      true
    );
    base.y = this.groundY - LAYER_HEIGHT * 2;
    this.battlements = this.add.graphics();
    this.world.add(this.battlements);
    this.drawBattlements();

    this.guide = this.add.graphics();
    this.world.add(this.guide);
    this.bucket = this.add.image(0, 0, 'sand-bucket').setOrigin(0.5, 1);
    this.world.add(this.bucket);

    this.scoreText = this.add
      .text(16, 14, this.scoreLabel(), {
        fontSize: '16px',
        color: '#ffffff',
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 4
      })
      .setDepth(100);

    this.input.keyboard?.on('keydown-SPACE', () => this.tip());
    this.input.keyboard?.on('keydown-ENTER', () => this.tip());
    this.input.on('pointerdown', () => this.tip());

    const hint = this.add
      .text(this.width / 2, 60, 'TAP OR PRESS SPACE TO POUR', {
        fontSize: '10px',
        color: '#1f4e5f',
        fontFamily: FONT
      })
      .setOrigin(0.5)
      .setDepth(100);
    this.time.delayedCall(4000, () =>
      this.tweens.add({ targets: hint, alpha: 0, duration: 1000 })
    );

    this.nextPour(START_WIDTH);
    this.setupMusic();
  }

  override update(_time: number, delta: number): void {
    if (this.isPouring || this.isOver) return;
    const speed = Math.min(
      TOP_SWING,
      START_SWING + SWING_PER_LAYER * this.tower.length
    );
    const { pour } = this;
    pour.left += this.direction * speed * (delta / 1000);
    const max = this.width - pour.width - 10;
    if (pour.left <= 10 || pour.left >= max) {
      pour.left = Phaser.Math.Clamp(pour.left, 10, max);
      this.direction *= -1;
    }
    this.placeBucket();
  }

  private get top(): Layer {
    return this.tower[this.tower.length - 1];
  }

  /** How high the bucket swings, in the world container. */
  private get bucketY(): number {
    return this.top.y - LAYER_HEIGHT * BUCKET_HEIGHT_LAYERS;
  }

  // ----- Drawing -----

  private drawSky(): void {
    const sky = this.add.graphics();
    sky.fillGradientStyle(
      COLORS.skyHigh,
      COLORS.skyHigh,
      COLORS.sky,
      COLORS.sky,
      1
    );
    sky.fillRect(0, 0, this.width, this.height);
    this.add.circle(this.width - 90, 110, 34, COLORS.sun);
    this.add.circle(this.width - 90, 110, 44, COLORS.sun, 0.25);
    for (const [x, y, scale] of [
      [0.18, 150, 1],
      [0.55, 90, 0.8],
      [0.8, 230, 0.9]
    ]) {
      const cloud = this.add.container(this.width * x, y, [
        this.add.ellipse(0, 0, 70, 26, COLORS.cloud),
        this.add.ellipse(-26, 6, 46, 20, COLORS.cloud),
        this.add.ellipse(28, 6, 50, 20, COLORS.cloud),
        this.add.ellipse(4, -10, 40, 24, COLORS.cloud)
      ]);
      cloud.setScale(scale).setAlpha(0.9);
      this.tweens.add({
        targets: cloud,
        x: cloud.x + 30,
        duration: 6000 + y * 10,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut'
      });
    }
  }

  /** The beach the castle stands on, with the sea along the bottom. */
  private drawBeach(): void {
    const { width, groundY } = this;
    const beach = this.add.graphics();
    beach.fillStyle(COLORS.seaDark);
    beach.fillRect(0, groundY - 46, width, 18);
    beach.fillStyle(COLORS.beach);
    beach.fillRect(0, groundY - 30, width, 80);
    beach.fillStyle(COLORS.wetSand);
    beach.fillRect(0, groundY + 44, width, 10);
    beach.fillStyle(COLORS.sea);
    beach.fillRect(0, groundY + 54, width, this.height);
    beach.fillStyle(COLORS.foam);
    for (let x = 0; x < width; x += 36)
      beach.fillEllipse(x + 18, groundY + 54, 30, 6);
    const random = new Phaser.Math.RandomDataGenerator(['beach']);
    beach.fillStyle(COLORS.sandDark);
    for (let i = 0; i < 60; i++) {
      beach.fillRect(
        random.between(0, width),
        random.between(groundY - 28, groundY + 40),
        2,
        2
      );
    }
    this.world.add(beach);
  }

  /**
   * A layer of packed sand: speckled, shaded along its bottom, with a window now and then. The
   * bottom one is the gatehouse, twice as tall, with a door.
   */
  private addLayer(
    left: number,
    width: number,
    y: number,
    isBase = false
  ): Layer {
    const height = isBase ? LAYER_HEIGHT * 2 : LAYER_HEIGHT;
    const art = this.add.graphics();
    const random = new Phaser.Math.RandomDataGenerator([
      `${this.tower.length}`
    ]);
    art.fillStyle(COLORS.sand);
    art.fillRect(0, 0, width, height);
    art.fillStyle(COLORS.sandLight);
    art.fillRect(0, 0, width, 3);
    art.fillStyle(COLORS.sandDark);
    art.fillRect(0, height - 4, width, 4);
    for (let i = 0; i < width / 6; i++) {
      art.fillStyle(
        random.pick([COLORS.sandDark, COLORS.sandLight, COLORS.sandShade])
      );
      art.fillRect(
        random.between(2, Math.max(2, width - 4)),
        random.between(4, height - 6),
        2,
        2
      );
    }
    // The edges, patted smooth
    art.lineStyle(2, COLORS.sandShade, 0.8);
    art.strokeRect(1, 1, width - 2, height - 2);
    if (isBase) {
      const doorWidth = 34;
      const doorX = width / 2 - doorWidth / 2;
      art.fillStyle(COLORS.window);
      art.fillRect(doorX, height - 30, doorWidth, 30);
      art.fillCircle(width / 2, height - 30, doorWidth / 2);
      art.fillStyle(COLORS.sandShade);
      for (const x of [width * 0.18, width * 0.82])
        art.fillRect(x - 5, 12, 10, 14);
    } else if (this.tower.length % 2 === 0 && width > 36) {
      // An arched window, or two on a wide layer
      const windows = width > 120 ? [width * 0.3, width * 0.7] : [width / 2];
      art.fillStyle(COLORS.window);
      for (const x of windows) {
        art.fillRect(x - 4, 9, 8, 11);
        art.fillCircle(x, 9, 4);
      }
    }
    art.setPosition(left, y);
    this.world.add(art);
    const layer = { left, width, y, art };
    this.tower.push(layer);
    return layer;
  }

  /** The battlements along the top of the castle, wherever the top is now. */
  private drawBattlements(): void {
    const { left, width, y } = this.top;
    const g = this.battlements;
    g.clear();
    const merlon = 10;
    const count = Math.max(2, Math.floor(width / (merlon * 2)));
    const gap = (width - count * merlon) / Math.max(1, count - 1);
    for (let i = 0; i < count; i++) {
      const x = left + i * (merlon + gap);
      g.fillStyle(COLORS.sand);
      g.fillRect(x, y - 9, merlon, 9);
      g.fillStyle(COLORS.sandLight);
      g.fillRect(x, y - 9, merlon, 2);
      g.lineStyle(1, COLORS.sandShade, 0.8);
      g.strokeRect(x + 0.5, y - 8.5, merlon - 1, 9);
    }
  }

  /** A red pail full of sand, with a handle. */
  private makeBucketTexture(): void {
    if (this.textures.exists('sand-bucket')) return;
    const g = this.make.graphics({}, false);
    const w = 56;
    const h = 54;
    // The handle
    g.lineStyle(3, COLORS.handle);
    g.beginPath();
    g.arc(w / 2, 18, 24, Math.PI, 0, false);
    g.strokePath();
    // Sand heaped up in it
    g.fillStyle(COLORS.sand);
    g.fillEllipse(w / 2, 18, 44, 14);
    g.fillStyle(COLORS.sandLight);
    g.fillEllipse(w / 2 - 6, 15, 18, 5);
    // The pail, wider at the top
    g.fillStyle(COLORS.bucket);
    g.fillPoints(
      [
        new Phaser.Geom.Point(4, 20),
        new Phaser.Geom.Point(w - 4, 20),
        new Phaser.Geom.Point(w - 11, h),
        new Phaser.Geom.Point(11, h)
      ],
      true
    );
    g.fillStyle(COLORS.bucketDark);
    g.fillRect(2, 18, w - 4, 5);
    g.fillStyle(COLORS.bucketBand);
    g.fillRect(8, 34, w - 16, 5);
    g.fillStyle(0xffffff, 0.3);
    g.fillRect(12, 24, 4, 24);
    g.generateTexture('sand-bucket', w, h);
    g.destroy();
  }

  // ----- Playing -----

  /** The bucket comes back full over the castle, for a layer `width` wide. */
  private nextPour(width: number): void {
    const fromLeft = this.tower.length % 2 === 0;
    this.pour = { left: fromLeft ? 10 : this.width - width - 10, width };
    this.direction = fromLeft ? 1 : -1;
    this.bucket.setAngle(0);
    this.placeBucket();
    this.keepInView();
  }

  /** The bucket over the middle of where its layer would go, with an outline of it underneath. */
  private placeBucket(): void {
    const { left, width } = this.pour;
    const y = this.bucketY;
    this.bucket.setPosition(left + width / 2, y);
    this.guide.clear();
    this.guide.lineStyle(2, COLORS.sandShade, 0.8);
    this.guide.fillStyle(COLORS.sandLight, 0.5);
    this.guide.fillRect(left, y + 10, width, LAYER_HEIGHT);
    this.guide.strokeRect(left, y + 10, width, LAYER_HEIGHT);
  }

  /** Scrolls as the castle grows, so its top stays in the upper half. */
  private keepInView(): void {
    const wanted = this.height * 0.5 - this.top.y;
    if (wanted > this.world.y) {
      this.tweens.add({
        targets: this.world,
        y: wanted,
        duration: 300,
        ease: 'Sine.easeOut'
      });
    }
  }

  /** Tips the bucket, and the sand pours down onto the castle. */
  private tip(): void {
    if (this.isPouring || this.isOver) return;
    this.isPouring = true;
    this.guide.clear();
    const { left, width } = { ...this.pour };
    this.tweens.add({
      targets: this.bucket,
      angle: this.direction * 120,
      duration: TIP_MS,
      ease: 'Quad.easeOut'
    });
    const landY = this.top.y - LAYER_HEIGHT;
    const mouthY = this.bucketY - 20;
    for (let i = 0; i < GRAINS; i++) {
      const grain = this.add.rectangle(
        left + width / 2 + Phaser.Math.Between(-8, 8),
        mouthY,
        3,
        3,
        Phaser.Utils.Array.GetRandom([
          COLORS.sand,
          COLORS.sandLight,
          COLORS.sandDark
        ])
      );
      this.world.add(grain);
      this.tweens.add({
        targets: grain,
        x: left + Phaser.Math.Between(0, Math.max(0, width - 3)),
        y: landY + Phaser.Math.Between(4, LAYER_HEIGHT - 2),
        delay: TIP_MS * 0.6 + i * 4,
        duration: POUR_MS - TIP_MS - i * 2,
        ease: 'Quad.easeIn',
        onComplete: () => grain.destroy()
      });
    }
    this.time.delayedCall(POUR_MS, () => this.settle(left, width));
  }

  private settle(left: number, width: number): void {
    this.isPouring = false;
    const below = this.top;
    const landing = land(left, width, below);
    const y = below.y - LAYER_HEIGHT;
    if (!landing) {
      this.crumble(left, width, y, left < below.left ? -1 : 1);
      this.finish(false);
      return;
    }

    // What hangs over the edge crumbles away
    const cut = width - landing.width;
    if (!landing.isPerfect && cut > 0) {
      const cutLeft = left < landing.left ? left : landing.left + landing.width;
      this.crumble(cutLeft, cut, y, cutLeft < landing.left ? -1 : 1);
    }
    const layer = this.addLayer(landing.left, landing.width, y);
    this.drawBattlements();
    layer.art.setAlpha(0.4);
    this.tweens.add({ targets: layer.art, alpha: 1, duration: 160 });
    if (landing.isPerfect) this.popText('PERFECT!', layer);
    this.addScore(landing.isPerfect ? PERFECT_POINTS : BLOCK_POINTS);
    if (this.isOver) return;

    const built = this.tower.length - 1;
    if (built % WAVE_EVERY === 0) this.wave();
    this.nextPour(landing.width);
  }

  /** Sand with nothing under it falls away, off the side of the castle. */
  private crumble(left: number, width: number, y: number, side: number): void {
    for (let i = 0; i < Math.max(8, width / 3); i++) {
      const grain = this.add.rectangle(
        left + Phaser.Math.Between(0, Math.max(0, width - 3)),
        y + Phaser.Math.Between(2, LAYER_HEIGHT - 2),
        Phaser.Math.Between(3, 6),
        Phaser.Math.Between(3, 6),
        Phaser.Utils.Array.GetRandom([COLORS.sand, COLORS.sandDark])
      );
      this.world.add(grain);
      this.tweens.add({
        targets: grain,
        x: grain.x + side * Phaser.Math.Between(10, 70),
        y: grain.y + this.height * 0.6,
        alpha: 0,
        duration: Phaser.Math.Between(600, 1000),
        ease: 'Quad.easeIn',
        onComplete: () => grain.destroy()
      });
    }
  }

  /** A wave rolls up the beach, shakes the castle, and nudges its top. */
  private wave(): void {
    const top = this.top;
    const nudge =
      Phaser.Math.Between(-WAVE_NUDGE_PX, WAVE_NUDGE_PX) || WAVE_NUDGE_PX;
    top.left += nudge;
    this.tweens.add({
      targets: top.art,
      x: top.left,
      duration: 400,
      ease: 'Sine.easeInOut'
    });
    this.time.delayedCall(400, () => this.drawBattlements());

    const surf = this.add.graphics();
    surf.fillStyle(COLORS.sea, 0.85);
    surf.fillRoundedRect(0, 0, this.width * 0.7, 26, 12);
    surf.fillStyle(COLORS.foam);
    surf.fillRoundedRect(0, -4, this.width * 0.7, 10, 5);
    surf.setPosition(this.width, this.groundY + 30);
    this.world.add(surf);
    this.tweens.add({
      targets: surf,
      x: -this.width * 0.7,
      duration: 1300,
      ease: 'Sine.easeInOut',
      onComplete: () => surf.destroy()
    });
    this.cameras.main.shake(300, 0.004);
    const splash = this.add
      .text(this.width / 2, this.height - 130, '~ A WAVE! ~', {
        fontSize: '14px',
        color: '#ffffff',
        fontFamily: FONT,
        stroke: '#1f4e5f',
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(100);
    this.tweens.add({
      targets: splash,
      alpha: 0,
      y: splash.y - 30,
      duration: 1000,
      onComplete: () => splash.destroy()
    });
  }

  private popText(text: string, layer: Layer): void {
    const label = this.add
      .text(layer.left + layer.width / 2, layer.y - 14, text, {
        fontSize: '12px',
        color: '#10b981',
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 4
      })
      .setOrigin(0.5);
    this.world.add(label);
    this.tweens.add({
      targets: label,
      y: label.y - 40,
      alpha: 0,
      duration: 800,
      onComplete: () => label.destroy()
    });
  }

  private scoreLabel(): string {
    return this.targetScore
      ? `Score: ${this.score}/${this.targetScore}`
      : `Score: ${this.score}`;
  }

  private addScore(points: number): void {
    this.score += points;
    this.scoreText.setText(this.scoreLabel());
    if (this.targetScore && this.score >= this.targetScore) this.finish(true);
  }

  /** The round is over: the target's been reached, or some sand missed. */
  private finish(won: boolean): void {
    if (this.isOver) return;
    this.isOver = true;
    this.guide.clear();
    if (sandcastleExp(this.score) > 0) {
      this.events.emit('round-finished', { score: this.score });
    }
    if (won) {
      // A flag on the top, and back to the story
      this.tweens.add({ targets: this.bucket, alpha: 0, duration: 300 });
      const { left, width, y } = this.top;
      const flag = this.add.graphics();
      flag.fillStyle(COLORS.handle);
      flag.fillRect(0, -34, 3, 34);
      flag.fillStyle(COLORS.flag);
      flag.fillTriangle(3, -34, 26, -27, 3, -20);
      flag.setPosition(left + width / 2, y - 9);
      this.world.add(flag);
      this.banner('MAGNIFICENT!');
      this.time.delayedCall(1100, () => this.exit(true));
      return;
    }
    this.time.delayedCall(800, () => this.showResult());
  }

  private banner(text: string): void {
    this.add
      .text(this.width / 2, this.height * 0.3, text, {
        fontSize: this.width < 500 ? '24px' : '34px',
        color: '#10b981',
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 8
      })
      .setOrigin(0.5)
      .setDepth(300);
  }

  private showResult(): void {
    this.add
      .rectangle(0, 0, this.width, this.height, 0x000000, 0.8)
      .setOrigin(0)
      .setDepth(200);
    let y = this.height / 2 - 130;
    const text = (value: string, size: number, color: string) => {
      this.add
        .text(this.width / 2, y, value, {
          fontSize: `${size}px`,
          color,
          fontFamily: FONT,
          stroke: '#000000',
          strokeThickness: 6
        })
        .setOrigin(0.5)
        .setDepth(201);
    };
    text(this.targetScore ? 'WONKY!' : 'IT FELL!', 34, '#ef4444');
    y += 70;
    text(`Layers: ${this.tower.length - 1}`, 16, '#ffffff');
    y += 40;
    text(`Score: ${this.score}`, 18, '#ffffff');
    y += 50;
    text(`EXP EARNED: ${sandcastleExp(this.score)}`, 16, '#10b981');
    y += 80;

    const again = this.add
      .text(this.width / 2, y, 'BUILD AGAIN', {
        fontSize: '24px',
        color: '#ffffff',
        backgroundColor: '#3b82f6',
        padding: { x: 26, y: 14 }
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .setDepth(201);
    again.on('pointerdown', () => this.scene.restart());
    y += 80;
    const exit = this.add
      .text(this.width / 2, y, 'EXIT GAME', {
        fontSize: '20px',
        color: '#94a3b8'
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .setDepth(201);
    exit.on('pointerdown', () => this.exit(false));
  }

  private exit(reachedTarget: boolean): void {
    this.events.emit('game-exit', { reachedTarget });
  }

  public toggleMute(muted: boolean): void {
    (this.sound as Phaser.Sound.WebAudioSoundManager).mute = muted;
    const music = this.sound.get(
      'bg_music'
    ) as Phaser.Sound.WebAudioSound | null;
    if (!music) return;
    if (muted) {
      music.pause();
    } else {
      music.setVolume(this.musicVolume);
      if (!music.isPlaying) music.play();
    }
  }

  private setupMusic(): void {
    // The music comes from the internet. The game has to work without it.
    if (!this.cache.audio.exists('bg_music')) return;
    const music =
      this.sound.get('bg_music') ??
      this.sound.add('bg_music', { loop: true, volume: this.musicVolume });
    const sound = this.sound as Phaser.Sound.WebAudioSoundManager;
    sound.mute = this.startMuted;
    if (this.startMuted || music.isPlaying) return;
    if (sound.context?.state === 'suspended') {
      this.input.once('pointerdown', () => {
        void sound.context.resume();
        if (!sound.mute) music.play();
      });
    } else {
      music.play();
    }
    this.events.once('shutdown', () => this.sound.stopAll());
  }
}
