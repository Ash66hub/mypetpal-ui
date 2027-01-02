import Phaser from 'phaser';

/** How long Shelly takes to reach the finish (ms). The player has to get their points before that. */
export const RACE_MS = 90_000;
/** What the player races to in free play, when nobody has set a target. */
export const FREE_PLAY_GOAL = 2000;
/** Points a second for running, at the start and at full speed. */
const RUN_POINTS = 22;
const RUN_POINTS_FAST = 34;
const PEBBLE_POINTS = 50;
const WAVE_PENALTY = 60;
const GULL_PENALTY = 40;
/** How fast the beach goes by (px/s), at the start and at its fastest. */
const START_SPEED = 260;
const TOP_SPEED = 520;
const LANES = 3;
/** After a hit, nothing else hits for this long (ms). */
const SAFE_MS = 700;
const STUN_MS = 450;

/** What a round is worth; the API gives the same (MiniGameScoresController.Games). */
export function crabRaceExp(score: number): number {
  return Math.min(200, Math.floor(score / 50) * 2);
}

type Thing = 'wave' | 'gull' | 'pebble';

interface Moving {
  sprite: Phaser.GameObjects.Image;
  shadow?: Phaser.GameObjects.Ellipse;
  lane: number;
  kind: Thing;
}

const FONT = '"Press Start 2P"';
const COLORS = {
  sand: 0xf0d898,
  sandDark: 0xdcbf78,
  wetSand: 0xcfae6c,
  sea: 0x2a9db5,
  foam: 0xd8f1fb,
  crab: 0xe0533d,
  crabDark: 0x9e2f1f,
  shelly: 0xf08a4b,
  shellyDark: 0xa85320,
  gull: 0xfdfdfd,
  gullWing: 0x9aa3ad,
  beak: 0xf1c40f,
  pebble: 0xb8c4cc,
  track: 0x0f172a
};

/**
 * The Crab Race, Dune's challenge. The player's crab scuttles along the beach while it scrolls by:
 * switch lanes to dodge waves and gulls and pick up shiny pebbles. Dune's crab Shelly runs along the
 * top; get the points before she gets to the finish.
 */
export class CrabRaceScene extends Phaser.Scene {
  private width = 0;
  private height = 0;
  private laneTop = 0;
  private laneHeight = 0;

  private crab!: Phaser.GameObjects.Image;
  private lane = 1;
  private things: Moving[] = [];
  private scoreText!: Phaser.GameObjects.Text;
  private youMarker!: Phaser.GameObjects.Image;
  private shellyMarker!: Phaser.GameObjects.Image;
  private trackLeft = 0;
  private trackRight = 0;
  private stripes: Phaser.GameObjects.Rectangle[] = [];

  private score = 0;
  private elapsed = 0;
  private spawnIn = 0;
  private safeUntil = 0;
  private stunnedUntil = 0;
  private isOver = false;

  private targetScore: number | null = null;
  private musicVolume = 0.5;
  private startMuted = false;

  constructor() {
    super({ key: 'CrabRaceScene' });
  }

  init(data: {
    musicVolume?: number;
    isMuted?: boolean;
    targetScore?: number | null;
  }): void {
    this.targetScore = data.targetScore ?? null;
    if (data.musicVolume !== undefined) this.musicVolume = data.musicVolume;
    if (data.isMuted !== undefined) this.startMuted = data.isMuted;
    this.score = 0;
    this.elapsed = 0;
    this.spawnIn = 1200;
    this.safeUntil = 0;
    this.stunnedUntil = 0;
    this.isOver = false;
    this.lane = 1;
    this.things = [];
    this.stripes = [];
  }

  preload(): void {
    this.load.audio(
      'bg_music',
      'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/mini-game-music-1.ogg'
    );
  }

  /** What the player is racing to: the challenge's target, or the free-play goal. */
  private get goal(): number {
    return this.targetScore ?? FREE_PLAY_GOAL;
  }

  create(): void {
    this.width = this.cameras.main.width;
    this.height = this.cameras.main.height;
    this.makeTextures();

    // The race track along the top, with both crabs on it
    const trackY = 74;
    this.trackLeft = 62;
    this.trackRight = this.width - 60;
    this.add.rectangle(0, 0, this.width, 120, COLORS.track).setOrigin(0);
    this.add
      .rectangle(
        this.trackLeft,
        trackY - 14,
        this.trackRight - this.trackLeft,
        4,
        0x334155
      )
      .setOrigin(0, 0.5);
    this.add
      .rectangle(
        this.trackLeft,
        trackY + 18,
        this.trackRight - this.trackLeft,
        4,
        0x334155
      )
      .setOrigin(0, 0.5);
    this.add
      .text(this.trackRight + 12, trackY + 2, '🏁', { fontSize: '24px' })
      .setOrigin(0, 0.5);
    this.shellyMarker = this.add
      .image(this.trackLeft, trackY - 14, 'crab-shelly')
      .setScale(0.6);
    this.youMarker = this.add
      .image(this.trackLeft, trackY + 18, 'crab')
      .setScale(0.6);
    this.add
      .text(6, trackY - 14, 'SHELLY', {
        fontSize: '8px',
        color: '#f08a4b',
        fontFamily: FONT
      })
      .setOrigin(0, 0.5);
    this.add
      .text(6, trackY + 18, 'YOU', {
        fontSize: '8px',
        color: '#e0533d',
        fontFamily: FONT
      })
      .setOrigin(0, 0.5);

    this.scoreText = this.add
      .text(16, 14, this.scoreLabel(), {
        fontSize: '16px',
        color: '#ffffff',
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 4
      })
      .setDepth(100);

    // The beach: the sea at the top, then wet sand, then the lanes
    const seaHeight = 40;
    this.add.rectangle(0, 120, this.width, seaHeight, COLORS.sea).setOrigin(0);
    this.add
      .rectangle(0, 120 + seaHeight, this.width, 6, COLORS.foam)
      .setOrigin(0);
    this.laneTop = 120 + seaHeight + 6;
    this.laneHeight = (this.height - 40 - this.laneTop) / LANES;
    this.add
      .rectangle(
        0,
        this.laneTop,
        this.width,
        this.height - this.laneTop,
        COLORS.sand
      )
      .setOrigin(0);
    for (let i = 1; i < LANES; i++) {
      const y = this.laneTop + i * this.laneHeight;
      for (let x = 0; x < this.width + 40; x += 40) {
        this.stripes.push(
          this.add.rectangle(x, y, 18, 3, COLORS.sandDark).setOrigin(0, 0.5)
        );
      }
    }

    this.crab = this.add
      .image(this.width * 0.18, this.laneY(this.lane), 'crab')
      .setDepth(20);
    this.tweens.add({
      targets: this.crab,
      scaleY: 0.9,
      duration: 110,
      yoyo: true,
      repeat: -1
    });

    this.input.keyboard?.on('keydown-UP', () => this.move(-1));
    this.input.keyboard?.on('keydown-W', () => this.move(-1));
    this.input.keyboard?.on('keydown-DOWN', () => this.move(1));
    this.input.keyboard?.on('keydown-S', () => this.move(1));
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (pointer.y < this.laneTop) return;
      if (pointer.y < this.crab.y - 12) this.move(-1);
      else if (pointer.y > this.crab.y + 12) this.move(1);
    });

    const hint = this.add
      .text(
        this.width / 2,
        this.height - 20,
        'TAP ABOVE OR BELOW, OR USE UP/DOWN',
        {
          fontSize: '10px',
          color: '#7a5a2a',
          fontFamily: FONT
        }
      )
      .setOrigin(0.5)
      .setDepth(100);
    this.time.delayedCall(4000, () =>
      this.tweens.add({ targets: hint, alpha: 0, duration: 1000 })
    );

    this.setupMusic();
  }

  override update(_time: number, delta: number): void {
    if (this.isOver) return;
    this.elapsed += delta;
    const pace = Math.min(1, this.elapsed / RACE_MS);
    const speed = START_SPEED + (TOP_SPEED - START_SPEED) * pace;
    const seconds = delta / 1000;

    this.addScore(
      (RUN_POINTS + (RUN_POINTS_FAST - RUN_POINTS) * pace) * seconds
    );
    if (this.isOver) return;

    for (const stripe of this.stripes) {
      stripe.x -= speed * seconds;
      if (stripe.x < -40) stripe.x += Math.ceil((this.width + 40) / 40) * 40;
    }

    this.spawnIn -= delta;
    if (this.spawnIn <= 0) {
      this.spawn();
      this.spawnIn = Phaser.Math.Between(900, 1300) - 450 * pace;
    }

    for (const thing of [...this.things]) {
      const factor = thing.kind === 'gull' ? 1.5 : 1;
      thing.sprite.x -= speed * factor * seconds;
      if (thing.shadow) thing.shadow.x = thing.sprite.x;
      if (thing.sprite.x < -80) {
        this.remove(thing);
        continue;
      }
      if (
        thing.lane === this.lane &&
        Math.abs(thing.sprite.x - this.crab.x) < 30
      ) {
        this.hit(thing);
      }
    }

    this.shellyMarker.x = this.trackX(pace);
    this.youMarker.x = this.trackX(Math.min(1, this.score / this.goal));
    if (pace >= 1) this.finish(false);
  }

  private laneY(lane: number): number {
    return this.laneTop + (lane + 0.5) * this.laneHeight;
  }

  private trackX(progress: number): number {
    return this.trackLeft + (this.trackRight - this.trackLeft) * progress;
  }

  private move(step: number): void {
    if (this.isOver || this.time.now < this.stunnedUntil) return;
    const lane = Phaser.Math.Clamp(this.lane + step, 0, LANES - 1);
    if (lane === this.lane) return;
    this.lane = lane;
    this.tweens.add({
      targets: this.crab,
      y: this.laneY(lane),
      duration: 110,
      ease: 'Sine.easeOut'
    });
  }

  /** Something new comes along in a lane. There's always a way past. */
  private spawn(): void {
    const roll = Math.random();
    const kind: Thing = roll < 0.25 ? 'pebble' : roll < 0.65 ? 'wave' : 'gull';
    const busy = new Set(
      this.things
        .filter(t => t.kind !== 'pebble' && t.sprite.x > this.width - 200)
        .map(t => t.lane)
    );
    const free = [...Array(LANES).keys()].filter(lane => !busy.has(lane));
    if (kind !== 'pebble' && free.length <= 1) return;
    const lane = Phaser.Utils.Array.GetRandom(
      kind === 'pebble' ? [0, 1, 2] : free
    );
    const x = this.width + 60;
    const y = this.laneY(lane);
    if (kind === 'gull') {
      const shadow = this.add
        .ellipse(x, y + 14, 40, 10, 0x000000, 0.18)
        .setDepth(5);
      const sprite = this.add.image(x, y - 18, 'gull').setDepth(30);
      this.tweens.add({
        targets: sprite,
        y: y - 8,
        duration: 260,
        yoyo: true,
        repeat: -1
      });
      this.things.push({ sprite, shadow, lane, kind });
    } else {
      const sprite = this.add
        .image(x, y, kind)
        .setDepth(kind === 'wave' ? 10 : 8);
      if (kind === 'pebble') {
        this.tweens.add({
          targets: sprite,
          scale: 1.2,
          duration: 300,
          yoyo: true,
          repeat: -1
        });
      }
      this.things.push({ sprite, lane, kind });
    }
  }

  private remove(thing: Moving): void {
    thing.sprite.destroy();
    thing.shadow?.destroy();
    this.things = this.things.filter(other => other !== thing);
  }

  private hit(thing: Moving): void {
    if (thing.kind === 'pebble') {
      this.remove(thing);
      this.popText(`+${PEBBLE_POINTS}`, '#10b981');
      this.addScore(PEBBLE_POINTS);
      return;
    }
    if (this.time.now < this.safeUntil) return;
    this.safeUntil = this.time.now + SAFE_MS;
    const isWave = thing.kind === 'wave';
    const penalty = isWave ? WAVE_PENALTY : GULL_PENALTY;
    this.score = Math.max(0, this.score - penalty);
    this.scoreText.setText(this.scoreLabel());
    this.popText(`${isWave ? 'Splash!' : 'Peck!'} -${penalty}`, '#ef4444');
    this.crab.setTint(isWave ? 0x6bb4e8 : 0xffffff);
    this.time.delayedCall(SAFE_MS, () => this.crab.clearTint());
    if (!isWave) {
      this.stunnedUntil = this.time.now + STUN_MS;
      this.tweens.add({
        targets: this.crab,
        angle: 20,
        duration: 90,
        yoyo: true,
        repeat: 2
      });
    }
  }

  private popText(text: string, color: string): void {
    const label = this.add
      .text(this.crab.x, this.crab.y - 30, text, {
        fontSize: '14px',
        color,
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 4
      })
      .setOrigin(0.5)
      .setDepth(150);
    this.tweens.add({
      targets: label,
      y: label.y - 50,
      alpha: 0,
      duration: 800,
      onComplete: () => label.destroy()
    });
  }

  private scoreLabel(): string {
    return `Score: ${Math.floor(this.score)}/${this.goal}`;
  }

  private addScore(points: number): void {
    this.score += points;
    this.scoreText.setText(this.scoreLabel());
    if (this.score >= this.goal) this.finish(true);
  }

  /** The race is over: the player got there first, or Shelly did. */
  private finish(won: boolean): void {
    if (this.isOver) return;
    this.isOver = true;
    this.score = Math.floor(this.score);
    this.tweens.killTweensOf(this.crab);
    if (crabRaceExp(this.score) > 0) {
      this.events.emit('round-finished', { score: this.score });
    }
    // A challenge that's been won closes straight away, so the story can go on.
    if (won && this.targetScore) {
      this.banner('YOU WIN!', '#10b981');
      this.time.delayedCall(900, () => this.exit(true));
      return;
    }
    this.showResult(won);
  }

  private banner(text: string, color: string): void {
    this.add
      .text(this.width / 2, this.height / 2, text, {
        fontSize: '36px',
        color,
        fontFamily: FONT,
        stroke: '#000000',
        strokeThickness: 8
      })
      .setOrigin(0.5)
      .setDepth(300);
  }

  private showResult(won: boolean): void {
    this.add
      .rectangle(0, 0, this.width, this.height, 0x000000, 0.8)
      .setOrigin(0)
      .setDepth(200);
    let y = this.height / 2 - 130;
    const text = (value: string, size: number, color: string) => {
      const label = this.add
        .text(this.width / 2, y, value, {
          fontSize: `${size}px`,
          color,
          fontFamily: FONT,
          stroke: '#000000',
          strokeThickness: 6
        })
        .setOrigin(0.5)
        .setDepth(201);
      return label;
    };
    text(
      won ? 'YOU WIN!' : 'SHELLY WINS!',
      this.width < 500 ? 26 : 36,
      won ? '#10b981' : '#ef4444'
    );
    y += 70;
    text(`Score: ${this.score}`, 18, '#ffffff');
    y += 50;
    text(`EXP EARNED: ${crabRaceExp(this.score)}`, 16, '#10b981');
    y += 80;

    const again = this.add
      .text(this.width / 2, y, 'RACE AGAIN', {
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

  /** Draws the crabs, the wave, the gull and the pebble, once per game. */
  private makeTextures(): void {
    if (this.textures.exists('crab')) return;
    const g = this.make.graphics({}, false);
    const crab = (key: string, shell: number, dark: number) => {
      g.clear();
      g.fillStyle(dark);
      // Legs
      for (const x of [10, 16, 32, 38]) g.fillRect(x, 24, 3, 8);
      // Claws
      g.fillCircle(6, 12, 6);
      g.fillCircle(42, 12, 6);
      g.fillStyle(shell);
      g.fillCircle(6, 11, 4);
      g.fillCircle(42, 11, 4);
      g.fillEllipse(24, 20, 34, 20);
      g.fillStyle(dark);
      g.fillRect(18, 8, 2, 6);
      g.fillRect(28, 8, 2, 6);
      g.fillStyle(0xffffff);
      g.fillCircle(19, 7, 3);
      g.fillCircle(29, 7, 3);
      g.fillStyle(0x000000);
      g.fillCircle(19, 7, 1.5);
      g.fillCircle(29, 7, 1.5);
      g.generateTexture(key, 48, 34);
    };
    crab('crab', COLORS.crab, COLORS.crabDark);
    crab('crab-shelly', COLORS.shelly, COLORS.shellyDark);

    g.clear();
    g.fillStyle(COLORS.sea, 0.9);
    g.fillRoundedRect(0, 10, 70, 40, 14);
    g.fillStyle(COLORS.foam);
    g.fillRoundedRect(0, 4, 70, 12, 6);
    g.fillCircle(12, 8, 6);
    g.fillCircle(34, 6, 7);
    g.fillCircle(56, 8, 6);
    g.generateTexture('wave', 70, 50);

    g.clear();
    g.fillStyle(COLORS.gullWing);
    g.fillTriangle(0, 4, 22, 14, 8, 18);
    g.fillTriangle(56, 4, 34, 14, 48, 18);
    g.fillStyle(COLORS.gull);
    g.fillEllipse(28, 16, 26, 12);
    g.fillCircle(16, 13, 6);
    g.fillStyle(COLORS.beak);
    g.fillTriangle(4, 13, 11, 11, 11, 15);
    g.fillStyle(0x000000);
    g.fillCircle(14, 11, 1.5);
    g.generateTexture('gull', 56, 28);

    g.clear();
    g.fillStyle(COLORS.pebble);
    g.fillCircle(10, 10, 9);
    g.fillStyle(0xffffff);
    g.fillCircle(7, 6, 3);
    g.generateTexture('pebble', 20, 20);
    g.destroy();
  }
}
