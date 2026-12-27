import { Injectable } from '@angular/core';
import * as Phaser from 'phaser';
import {
  DecorItem,
  DecorService,
  DecorInstance,
  FLOOR2_STAIRS_ID,
  isRugItem,
  isWalkableItem
} from '../../../core/decor/decor.service';
import { DebugService } from '../../../core/debug/debug.service';

@Injectable({
  providedIn: 'root'
})
export class DecorManagerService {
  private readonly DECOR_SCALE = 0.25;
  private readonly STAIRS_SCALE = 0.145;
  readonly STAIRS_DOWN_SE_KEY = 'f105_down_SE';
  readonly STAIRS_DOWN_SW_KEY = 'f105_down_SW';
  // Where the bottom step meets the floor, as a fraction of the texture, and the
  // direction of the climb across the floor. SW is a mirror image of SE.
  private readonly STAIRS_ENTRY: Record<
    string,
    { u: number; v: number; climbX: number; climbY: number }
  > = {
    SE: { u: 0.166, v: 0.905, climbX: 0.847, climbY: -0.532 },
    SW: { u: 0.834, v: 0.905, climbX: -0.847, climbY: -0.532 }
  };
  // Distance across the floor from the bottom step to the top, as a fraction of the
  // texture's width. The stairwell on Floor 2 is entered from that end.
  private readonly STAIRS_RUN = 0.78;
  private readonly STAIRS_WELL_HALF_WIDTH = 10;
  // World units around that point. The zone reaches out from the step because
  // the pet is blocked by the stairs before its feet reach them.
  private readonly STAIRS_ENTRY_HALF_WIDTH = 13;
  private readonly STAIRS_ENTRY_REACH = 3;
  private readonly STAIRS_ENTRY_DEPTH = 6;
  // Cosine of the widest angle from the climb direction that counts as walking in.
  // Kept permissive (~81° half-cone) so any natural arrow-key/joystick direction
  // heading into the open side triggers smoothly, while walking away does not.
  private readonly STAIRS_MIN_HEADING = 0.15;
  // How far out from the stairs the pet arrives after changing floor.
  // Must exceed STAIRS_ENTRY_REACH + STAIRS_REARM_MARGIN so arriving doesn't leave
  // the pet trapped inside the unarmed zone.
  private readonly STAIRS_ARRIVAL_DISTANCE = 12;
  // The walkway kept clear of furniture, so the pet can always get to and from the stairs.
  private readonly STAIRS_WALKWAY_LENGTH = 10;
  private readonly STAIRS_WALKWAY_HALF_WIDTH = 7;
  // Shrink the stairs' box during decor-overlap checks so diagonal art doesn't block
  // nearby items, without changing the physics body used for pet movement.
  private readonly STAIRS_PLACEMENT_BODY_SCALE = 0.35;
  private readonly DECOR_PIXEL_BLOCK_SIZE = 1;
  private readonly SW_HORIZONTAL_SKEW_DEGREES = 15;
  private readonly SE_WALL_HORIZONTAL_SKEW_DEGREES = -5;
  private readonly SE_LEFT_TILT_ANGLE = 2;
  private readonly SW_LEFT_TILT_ANGLE = -13;
  private readonly SE_WALL_RIGHT_TILT_ANGLE = 7;
  private readonly LOUNGE_SOFA_CORNER_SW_RIGHT_TILT_ANGLE = -5;
  private readonly LOUNGE_SOFA_CORNER_DECOR_ID = 'f19';
  private readonly BED_SW_RIGHT_TILT_ANGLE = 2;
  private readonly BED_SW_HORIZONTAL_SKEW_DEGREES = -5;
  private readonly BED_DECOR_ID = 'f5';
  private readonly SELECTION_DEPTH = 9;
  private readonly SELECTION_HALO_SCALE = 1.04;
  private readonly SELECTION_HALO_ALPHA = 0.45;
  private readonly SELECTION_HALO_COLOR = 0x7c3aed;
  private readonly TOOLBOX_DEPTH = 30;
  private readonly ALPHA_THRESHOLD = 10;
  private readonly WALL_OVERLAP_RATIO = 0.5;
  private readonly MIXED_WALL_OVERLAP_RATIO = 0.5;
  private readonly DECOR_WALL_OVERLAP_RATIO = 0.5;
  private readonly GENERAL_OVERLAP_RATIO = 0.5;
  private readonly opaqueBoundsCache = new Map<
    string,
    { x: number; y: number; width: number; height: number }
  >();

  private debugGraphics: Phaser.GameObjects.Graphics | null = null;
  private readonly stairsByGroup = new WeakMap<
    Phaser.GameObjects.Group,
    Phaser.Physics.Arcade.Sprite
  >();

  constructor(
    private decorService: DecorService,
    private debugService: DebugService
  ) {}

  canAddMoreDecor(
    item: DecorItem,
    decorSprites: Phaser.GameObjects.Group | null
  ): boolean {
    if (!decorSprites) return true;

    const children = decorSprites.getChildren();
    const sameTypeCount = children.filter(
      (c: any) => this.isOnCurrentFloor(c) && this.getDecorId(c) === item.id
    ).length;

    return sameTypeCount < this.getLimitForItem(item);
  }

  getLimitForItem(item: DecorItem): number {
    return this.decorService.getLimitForItem(item);
  }

  isGoingDownStairs(): boolean {
    return this.decorService.currentFloor() === 2;
  }

  private getScaleForItem(item: DecorItem): number {
    return item.id === FLOOR2_STAIRS_ID ? this.STAIRS_SCALE : this.DECOR_SCALE;
  }

  // `along` and `across` are relative to the way onto the stairs on that floor, heading in.
  private getStairsApproach(
    stairs: Phaser.GameObjects.Sprite,
    footX: number,
    footY: number,
    floor: number = this.decorService.currentFloor()
  ): { along: number; across: number; climbX: number; climbY: number } {
    const entry =
      this.STAIRS_ENTRY[stairs.getData('rotation') as string] ??
      this.STAIRS_ENTRY['SE'];

    const cos = Math.cos(stairs.rotation);
    const sin = Math.sin(stairs.rotation);
    const rotate = (x: number, y: number) => ({
      x: x * cos - y * sin,
      y: x * sin + y * cos
    });

    const point = rotate(
      (entry.u - 0.5) * stairs.displayWidth,
      (entry.v - 0.5) * stairs.displayHeight
    );
    const climb = rotate(entry.climbX, entry.climbY);
    const run = this.getStairsRun(stairs);
    // Floor 2 goes in from the top of the stairs, back towards the bottom.
    const heading = floor === 1 ? 1 : -1;
    const startX = stairs.x + point.x + (floor === 1 ? 0 : climb.x * run);
    const startY = stairs.y + point.y + (floor === 1 ? 0 : climb.y * run);
    const inX = climb.x * heading;
    const inY = climb.y * heading;
    const offsetX = footX - startX;
    const offsetY = footY - startY;

    return {
      along: offsetX * inX + offsetY * inY,
      across: offsetY * inX - offsetX * inY,
      climbX: inX,
      climbY: inY
    };
  }

  private getStairsRun(stairs: Phaser.GameObjects.Sprite): number {
    return this.STAIRS_RUN * stairs.displayWidth;
  }

  // Where the pet's feet land on a floor, just outside that floor's way onto the stairs.
  getStairsArrival(
    stairs: Phaser.GameObjects.Sprite,
    floor: number
  ): { x: number; y: number } {
    const origin = this.getStairsApproach(stairs, 0, 0, floor);
    const startX = -(origin.along * origin.climbX - origin.across * origin.climbY);
    const startY = -(origin.along * origin.climbY + origin.across * origin.climbX);

    return {
      x: startX - origin.climbX * this.STAIRS_ARRIVAL_DISTANCE,
      y: startY - origin.climbY * this.STAIRS_ARRIVAL_DISTANCE
    };
  }

  // The opening on Floor 2, which the pet can't walk across.
  isInStairwell(
    stairs: Phaser.GameObjects.Sprite,
    footX: number,
    footY: number
  ): boolean {
    const { along, across } = this.getStairsApproach(stairs, footX, footY, 2);
    return (
      Math.abs(across) <= this.STAIRS_WELL_HALF_WIDTH &&
      along >= 0 &&
      along <= this.getStairsRun(stairs)
    );
  }

  private isInStairsKeepClearArea(
    stairs: Phaser.GameObjects.Sprite,
    x: number,
    y: number,
    floor: number
  ): boolean {
    const { along, across } = this.getStairsApproach(stairs, x, y, floor);
    const isInWalkway =
      Math.abs(across) <= this.STAIRS_WALKWAY_HALF_WIDTH &&
      along >= -this.STAIRS_WALKWAY_LENGTH &&
      along <= this.STAIRS_ENTRY_DEPTH;

    return isInWalkway || (floor === 2 && this.isInStairwell(stairs, x, y));
  }

  // Only test the item's actual collision body (ignoring wall decor and walkable items)
  // so furniture that doesn't collide with the stairs or walkway doesn't block placement.
  private blocksStairsArea(
    decor: Phaser.Physics.Arcade.Sprite,
    stairs: Phaser.GameObjects.Sprite,
    floor: number
  ): boolean {
    const body = decor.body as Phaser.Physics.Arcade.Body | null;
    if (!body || isWalkableItem(decor.getData('item')) || this.isWallDecor(decor)) {
      return false;
    }

    body.updateFromGameObject();
    const width = body.right - body.x;
    const height = body.bottom - body.y;
    const samples = 4;

    for (let i = 0; i <= samples; i++) {
      for (let j = 0; j <= samples; j++) {
        const x = body.x + (width * i) / samples;
        const y = body.y + (height * j) / samples;
        if (this.isInStairsKeepClearArea(stairs, x, y, floor)) {
          return true;
        }
      }
    }

    return false;
  }

  // Whether this decor would be in the way of the stairs, on the floor it belongs to.
  isBlockingStairs(
    sprite: Phaser.Physics.Arcade.Sprite,
    decorSprites: Phaser.GameObjects.Group
  ): boolean {
    const children = decorSprites.getChildren() as Phaser.Physics.Arcade.Sprite[];

    if (this.isStairs(sprite)) {
      return children.some(
        other =>
          other !== sprite &&
          !this.isStairs(other) &&
          this.blocksStairsArea(other, sprite, other.getData('floor') ?? 1)
      );
    }

    const stairs = this.findStairs(decorSprites);
    return (
      !!stairs &&
      this.blocksStairsArea(sprite, stairs, this.decorService.currentFloor())
    );
  }

  isInStairsEntry(
    stairs: Phaser.GameObjects.Sprite,
    footX: number,
    footY: number,
    margin: number = 0
  ): boolean {
    const { along, across } = this.getStairsApproach(stairs, footX, footY);
    return (
      Math.abs(across) <= this.STAIRS_ENTRY_HALF_WIDTH + margin &&
      along >= -this.STAIRS_ENTRY_REACH - margin &&
      along <= this.STAIRS_ENTRY_DEPTH + margin
    );
  }

  // True only when a move ends at the foot of the stairs and heads up them.
  isClimbingStairs(
    stairs: Phaser.GameObjects.Sprite,
    footX: number,
    footY: number,
    moveX: number,
    moveY: number
  ): boolean {
    const length = Math.hypot(moveX, moveY);
    if (length === 0 || !this.isInStairsEntry(stairs, footX, footY)) {
      return false;
    }

    const { climbX, climbY } = this.getStairsApproach(stairs, footX, footY);
    const heading = (moveX * climbX + moveY * climbY) / length;
    return heading >= this.STAIRS_MIN_HEADING;
  }

  isStairs(sprite: Phaser.GameObjects.GameObject): boolean {
    const s = sprite as any;
    const id = s.getData?.('decorId') || s.getData?.('item')?.id;
    return id === FLOOR2_STAIRS_ID;
  }

  // The stairs are stored on the ground floor, but appear on both floors.
  isOnFloor(sprite: Phaser.GameObjects.GameObject, floor: number): boolean {
    if (this.isStairs(sprite)) return true;
    return ((sprite as any).getData?.('floor') ?? 1) === floor;
  }

  isOnCurrentFloor(sprite: Phaser.GameObjects.GameObject): boolean {
    return this.isOnFloor(sprite, this.decorService.currentFloor());
  }

  addDecorToGroup(
    sprite: Phaser.Physics.Arcade.Sprite,
    decorSprites: Phaser.GameObjects.Group
  ): void {
    decorSprites.add(sprite);
    if (this.isStairs(sprite) && !this.stairsByGroup.has(decorSprites)) {
      this.stairsByGroup.set(decorSprites, sprite);
    }
  }

  // Called every frame, so this doesn't search the room.
  findStairs(
    decorSprites: Phaser.GameObjects.Group | null
  ): Phaser.Physics.Arcade.Sprite | null {
    return (decorSprites && this.stairsByGroup.get(decorSprites)) ?? null;
  }

  hasDecorAboveGroundFloor(
    decorSprites: Phaser.GameObjects.Group | null
  ): boolean {
    return !!decorSprites
      ?.getChildren()
      .some(child => !this.isStairs(child) && !this.isOnFloor(child, 1));
  }

  // Going up on the ground floor, and a stairwell going down on Floor 2.
  private applyStairsTexture(sprite: Phaser.GameObjects.Sprite): void {
    const seDownKey = sprite.getData('seDownRenderKey') as string | undefined;
    const swDownKey = sprite.getData('swDownRenderKey') as string | undefined;
    if (!seDownKey || !swDownKey) return;

    const isSw = sprite.getData('rotation') === 'SW';
    const isGoingDown = this.decorService.currentFloor() === 2;
    sprite.setTexture(
      isGoingDown
        ? isSw
          ? swDownKey
          : seDownKey
        : sprite.getData(isSw ? 'swRenderKey' : 'seRenderKey')
    );
  }

  applyFloorVisibility(sprite: Phaser.GameObjects.GameObject): void {
    const isVisible = this.isOnCurrentFloor(sprite);
    (sprite as Phaser.GameObjects.Sprite).setVisible(isVisible);
    this.applyStairsTexture(sprite as Phaser.GameObjects.Sprite);

    const body = (sprite as Phaser.Physics.Arcade.Sprite)
      .body as Phaser.Physics.Arcade.Body | null;
    if (body) {
      body.enable = isVisible;
    }
  }

  // The stairs occupy the same spot on both floors, so they can't overlap anything on either.
  private canOverlap(
    moving: Phaser.GameObjects.GameObject,
    other: Phaser.GameObjects.GameObject
  ): boolean {
    return this.isStairs(moving) || this.isOnCurrentFloor(other);
  }

  addDecorToGame(
    scene: Phaser.Scene,
    item: DecorItem,
    x: number,
    y: number,
    initialRotation: string = 'SE',
    onSpriteAdded?: (sprite: Phaser.Physics.Arcade.Sprite) => void
  ): void {
    const seKey = `${item.id}_SE`;
    const swKey = `${item.id}_SW`;

    const loadAndAdd = () => {
      this.applyPixelFilter(scene, seKey);
      this.applyPixelFilter(scene, swKey);

      const seRenderKey = this.ensurePixelatedTexture(scene, seKey);
      const swRenderKey = this.ensurePixelatedTexture(scene, swKey);
      const swSkewRenderKey = this.ensureHorizontallySkewedTexture(
        scene,
        swRenderKey,
        this.SW_HORIZONTAL_SKEW_DEGREES
      );
      const bedSwSkewRenderKey = this.ensureHorizontallySkewedTexture(
        scene,
        swRenderKey,
        this.BED_SW_HORIZONTAL_SKEW_DEGREES
      );
      const swEffectiveRenderKey = this.getSwRenderKey(
        item,
        swRenderKey,
        swSkewRenderKey,
        bedSwSkewRenderKey
      );
      const seWallSkewRenderKey = this.ensureHorizontallySkewedTexture(
        scene,
        seRenderKey,
        this.SE_WALL_HORIZONTAL_SKEW_DEGREES
      );
      const seEffectiveRenderKey =
        item.category === 'wall' ? seWallSkewRenderKey : seRenderKey;

      const initialRenderKey =
        initialRotation === 'SW' ? swEffectiveRenderKey : seEffectiveRenderKey;

      const sprite = scene.physics.add.sprite(x, y, initialRenderKey);
      sprite.setScale(this.getScaleForItem(item));
      sprite.setAngle(
        this.getAngleForRotation(initialRotation, item.id, item.category)
      );
      this.applyOpaqueCollisionBounds(scene, sprite, initialRenderKey);

      sprite.setImmovable(true);
      const isRug = isRugItem(item);
      sprite.setDepth(isRug ? 0.001 : 10);
      sprite.setData('item', item);
      sprite.setData('decorId', item.id);
      sprite.setData('decorCategory', item.category);
      sprite.setData('rotation', initialRotation);
      sprite.setData('seRenderKey', seEffectiveRenderKey);
      sprite.setData('swRenderKey', swEffectiveRenderKey);
      if (item.id === FLOOR2_STAIRS_ID) {
        sprite.setData(
          'seDownRenderKey',
          this.ensurePixelatedTexture(scene, this.STAIRS_DOWN_SE_KEY)
        );
        sprite.setData(
          'swDownRenderKey',
          this.ensurePixelatedTexture(scene, this.STAIRS_DOWN_SW_KEY)
        );
      }

      if (onSpriteAdded) {
        onSpriteAdded(sprite);
      }
    };

    const sePath = item.imagePath.startsWith('/')
      ? item.imagePath
      : `/${item.imagePath}`;

    if (!scene.textures.exists(seKey)) {
      scene.load.image(seKey, sePath);
      const swPath = sePath.replace('_SE.png', '_SW.png');
      scene.load.image(swKey, swPath);

      scene.load.once('complete', loadAndAdd);
      scene.load.start();
    } else {
      loadAndAdd();
    }
  }

  private getSwRenderKey(
    item: DecorItem,
    plainKey: string,
    skewKey: string,
    bedSkewKey: string
  ): string {
    // The stairs' SW art is already drawn for that view.
    if (item.id === FLOOR2_STAIRS_ID) return plainKey;
    return item.id === this.BED_DECOR_ID || item.id === 'f61'
      ? bedSkewKey
      : skewKey;
  }

  private applyPixelFilter(scene: Phaser.Scene, textureKey: string): void {
    const texture = scene.textures.get(textureKey);
    if (!texture) return;

    texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  private ensurePixelatedTexture(
    scene: Phaser.Scene,
    textureKey: string
  ): string {
    const pixelKey = `${textureKey}_px`;
    if (scene.textures.exists(pixelKey)) {
      return pixelKey;
    }

    const texture = scene.textures.get(textureKey);
    const sourceImage = texture?.getSourceImage() as
      | HTMLImageElement
      | HTMLCanvasElement
      | undefined;

    if (!sourceImage) {
      return textureKey;
    }

    const width = sourceImage.width;
    const height = sourceImage.height;
    const block = this.DECOR_PIXEL_BLOCK_SIZE;

    const downW = Math.max(1, Math.floor(width / block));
    const downH = Math.max(1, Math.floor(height / block));

    const tiny = document.createElement('canvas');
    tiny.width = downW;
    tiny.height = downH;
    const tinyCtx = tiny.getContext('2d');

    const output = document.createElement('canvas');
    output.width = width;
    output.height = height;
    const outCtx = output.getContext('2d');

    if (!tinyCtx || !outCtx) {
      return textureKey;
    }

    tinyCtx.imageSmoothingEnabled = false;
    outCtx.imageSmoothingEnabled = false;

    tinyCtx.clearRect(0, 0, downW, downH);
    tinyCtx.drawImage(sourceImage, 0, 0, downW, downH);

    outCtx.clearRect(0, 0, width, height);
    outCtx.drawImage(tiny, 0, 0, downW, downH, 0, 0, width, height);

    scene.textures.addCanvas(pixelKey, output);
    this.applyPixelFilter(scene, pixelKey);

    return pixelKey;
  }

  private ensureHorizontallySkewedTexture(
    scene: Phaser.Scene,
    textureKey: string,
    skewDegrees: number
  ): string {
    const skewKey = `${textureKey}_skx${skewDegrees}`;
    if (scene.textures.exists(skewKey)) {
      return skewKey;
    }

    const texture = scene.textures.get(textureKey);
    const sourceImage = texture?.getSourceImage() as
      | HTMLImageElement
      | HTMLCanvasElement
      | undefined;

    if (!sourceImage) {
      return textureKey;
    }

    const width = sourceImage.width;
    const height = sourceImage.height;
    const shear = Math.tan(Phaser.Math.DegToRad(skewDegrees));
    const shearX = -shear * height;
    const minShift = Math.min(0, shearX);
    const maxShift = Math.max(0, shearX);
    const translateX = -minShift;

    const output = document.createElement('canvas');
    output.width = Math.ceil(width + (maxShift - minShift));
    output.height = height;
    const ctx = output.getContext('2d');

    if (!ctx) {
      return textureKey;
    }

    ctx.imageSmoothingEnabled = false;

    // Positive skew pulls the top toward the right; negative pulls it toward the left.
    ctx.setTransform(1, 0, -shear, 1, translateX, 0);
    ctx.drawImage(sourceImage, 0, 0, width, height);
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    scene.textures.addCanvas(skewKey, output);
    this.applyPixelFilter(scene, skewKey);

    return skewKey;
  }

  selectDecor(
    sprite: Phaser.GameObjects.Sprite,
    scene: Phaser.Scene,
    onSelect: (sprite: Phaser.GameObjects.Sprite) => void
  ): void {
    onSelect(sprite);
    this.showSelectionFeedback(sprite, scene);
  }

  refreshSelectionFeedback(
    sprite: Phaser.GameObjects.Sprite,
    scene: Phaser.Scene
  ): void {
    this.showSelectionFeedback(sprite, scene);
  }

  private showSelectionFeedback(
    sprite: Phaser.GameObjects.Sprite,
    scene: Phaser.Scene
  ): void {
    let selectionOverlay = (sprite as any).__selectionOverlay as
      | Phaser.GameObjects.Image
      | undefined;
    if (!selectionOverlay) {
      selectionOverlay = scene.add.image(
        sprite.x,
        sprite.y,
        sprite.texture.key
      );
      (sprite as any).__selectionOverlay = selectionOverlay;
    }

    const frameName = (sprite.frame as any)?.name;
    if (frameName !== undefined && frameName !== null) {
      selectionOverlay.setTexture(sprite.texture.key, frameName);
    } else {
      selectionOverlay.setTexture(sprite.texture.key);
    }

    const item = sprite.getData('item') as DecorItem | undefined;
    const isRug = item?.name.toLowerCase().includes('rug') || item?.imagePath.toLowerCase().includes('rug');

    selectionOverlay
      .setPosition(sprite.x, sprite.y)
      .setOrigin(sprite.originX, sprite.originY)
      .setScale(
        sprite.scaleX * this.SELECTION_HALO_SCALE,
        sprite.scaleY * this.SELECTION_HALO_SCALE
      )
      .setAngle(sprite.angle)
      .setAlpha(this.SELECTION_HALO_ALPHA)
      .setTint(this.SELECTION_HALO_COLOR)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(isRug ? 0.005 : this.SELECTION_DEPTH)
      .setVisible(true);

    selectionOverlay.setFlip(sprite.flipX, sprite.flipY);

    // Backward compatibility: if an older rectangular border exists, hide it.
    const selectionBorder = (sprite as any).__selectionBorder as
      | Phaser.GameObjects.Graphics
      | undefined;
    if (selectionBorder) {
      selectionBorder.setVisible(false);
    }
  }

  deleteDecor(
    sprite: Phaser.GameObjects.Sprite,
    decorSprites: Phaser.GameObjects.Group
  ): void {
    const selectionBorder = (sprite as any).__selectionBorder;
    if (selectionBorder) {
      selectionBorder.destroy();
    }

    const selectionOverlay = (sprite as any).__selectionOverlay;
    if (selectionOverlay) {
      selectionOverlay.destroy();
    }

    decorSprites.remove(sprite);
    sprite.destroy();

    if (this.stairsByGroup.get(decorSprites) === sprite) {
      // An older save can hold a second staircase, which then takes over.
      const next = decorSprites.getChildren().find(child => this.isStairs(child));
      if (next) {
        this.stairsByGroup.set(decorSprites, next as Phaser.Physics.Arcade.Sprite);
      } else {
        this.stairsByGroup.delete(decorSprites);
      }
    }
  }

  toggleRotation(sprite: Phaser.GameObjects.Sprite): void {
    const currentRotation = sprite.getData('rotation');
    const nextRotation = currentRotation === 'SE' ? 'SW' : 'SE';
    const seRenderKey = sprite.getData('seRenderKey');
    const swRenderKey = sprite.getData('swRenderKey');
    const nextKey = nextRotation === 'SW' ? swRenderKey : seRenderKey;

    sprite.setTexture(nextKey);
    sprite.setData('rotation', nextRotation);
    this.applyStairsTexture(sprite);
    sprite.setAngle(
      this.getAngleForRotation(
        nextRotation,
        sprite.getData('decorId'),
        sprite.getData('decorCategory')
      )
    );
    this.applyOpaqueCollisionBounds(
      sprite.scene,
      sprite as Phaser.Physics.Arcade.Sprite,
      nextKey
    );
  }

  private applyOpaqueCollisionBounds(
    scene: Phaser.Scene,
    sprite: Phaser.Physics.Arcade.Sprite,
    textureKey: string
  ): void {
    const bounds = this.getOpaqueBounds(scene, textureKey);

    // Shrink the body by the overlap ratio so the debug bounds
    // reflect the actual effective collision area.
    const shrinkX = bounds.width * this.GENERAL_OVERLAP_RATIO * 0.5;
    const shrinkY = bounds.height * this.GENERAL_OVERLAP_RATIO * 0.5;
    const effectiveWidth = Math.max(1, bounds.width - shrinkX * 2);
    const effectiveHeight = Math.max(1, bounds.height - shrinkY * 2);

    sprite.setBodySize(effectiveWidth, effectiveHeight);
    sprite.setOffset(bounds.x + shrinkX, bounds.y + shrinkY);
  }

  private getOpaqueBounds(
    scene: Phaser.Scene,
    textureKey: string
  ): { x: number; y: number; width: number; height: number } {
    const cached = this.opaqueBoundsCache.get(textureKey);
    if (cached) {
      return cached;
    }

    const texture = scene.textures.get(textureKey);
    const sourceImage = texture?.getSourceImage() as
      | HTMLImageElement
      | HTMLCanvasElement
      | undefined;

    if (!sourceImage) {
      const fallback = { x: 0, y: 0, width: 1, height: 1 };
      this.opaqueBoundsCache.set(textureKey, fallback);
      return fallback;
    }

    const width = sourceImage.width;
    const height = sourceImage.height;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      const fallback = { x: 0, y: 0, width, height };
      this.opaqueBoundsCache.set(textureKey, fallback);
      return fallback;
    }

    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sourceImage, 0, 0, width, height);

    const data = ctx.getImageData(0, 0, width, height).data;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > this.ALPHA_THRESHOLD) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    const resolved =
      maxX >= minX && maxY >= minY
        ? {
            x: minX,
            y: minY,
            width: maxX - minX + 1,
            height: maxY - minY + 1
          }
        : { x: 0, y: 0, width, height };

    this.opaqueBoundsCache.set(textureKey, resolved);
    return resolved;
  }

  private getAngleForRotation(
    rotation: string,
    decorId?: string,
    decorCategory?: string
  ): number {
    if (decorId === FLOOR2_STAIRS_ID) {
      return rotation === 'SW'
        ? -this.SE_LEFT_TILT_ANGLE
        : this.SE_LEFT_TILT_ANGLE;
    }

    if (rotation === 'SW') {
      if (decorId === this.LOUNGE_SOFA_CORNER_DECOR_ID) {
        return this.LOUNGE_SOFA_CORNER_SW_RIGHT_TILT_ANGLE;
      }

      return (decorId === this.BED_DECOR_ID || decorId === 'f61')
        ? this.BED_SW_RIGHT_TILT_ANGLE
        : this.SW_LEFT_TILT_ANGLE;
    }

    if (rotation === 'SE') {
      if (decorCategory === 'wall') {
        return this.SE_WALL_RIGHT_TILT_ANGLE;
      }

      return (decorId === this.BED_DECOR_ID || decorId === 'f61') ? -4 : this.SE_LEFT_TILT_ANGLE;
    }

    return 0;
  }

  resolveDecorOverlap(
    sprite: Phaser.GameObjects.Sprite,
    scene: Phaser.Scene,
    decorSprites: Phaser.GameObjects.Group
  ): void {
    const movingSprite = sprite as Phaser.Physics.Arcade.Sprite;
    const movingBody = movingSprite.body as Phaser.Physics.Arcade.Body | null;
    if (!movingBody) {
      return;
    }

    const isMovingWall = this.isWallDecor(movingSprite);

    let attempts = 0;
    const maxAttempts = 60;
    const defaultEdgePadding = 0;

    while (attempts < maxAttempts) {
      movingBody.updateFromGameObject();

      let separatedThisPass = false;

      for (const item of decorSprites.getChildren()) {
        if (item === sprite || !this.canOverlap(sprite, item)) continue;

        const otherSprite = item as Phaser.Physics.Arcade.Sprite;
        
        // Rugs don't cause or receive push-back
        const isRug = isRugItem(sprite.getData('item'));
        const isOtherRug = isRugItem(otherSprite.getData('item'));
        if (isRug || isOtherRug) continue;

        const otherBody = otherSprite.body as Phaser.Physics.Arcade.Body | null;
        if (!otherBody) continue;

        const isOtherWall = this.isWallDecor(otherSprite);
        const movingRotation =
          (movingSprite.getData('rotation') as string) || '';
        const otherRotation = (otherSprite.getData('rotation') as string) || '';
        const wallPair = isMovingWall && isOtherWall;
        const decorWallPair =
          (isMovingWall && !isOtherWall) || (!isMovingWall && isOtherWall);
        if (wallPair) {
          continue;
        }
        const sameWallOrientation =
          wallPair && movingRotation === otherRotation;
        const mixedWallPair = wallPair && movingRotation !== otherRotation;
        // Bodies are already shrunk by the general overlap ratio,
        // so no additional negative padding is needed.
        const edgePadding = 0;

        otherBody.updateFromGameObject();

        const isOverlapping =
          movingBody.right > otherBody.x &&
          movingBody.x < otherBody.right &&
          movingBody.bottom > otherBody.y &&
          movingBody.y < otherBody.bottom;

        if (!isOverlapping) continue;

        if (decorWallPair) {
          const wallSprite = isMovingWall ? movingSprite : otherSprite;
          const decorSprite = isMovingWall ? otherSprite : movingSprite;

          // If decor is visually behind the wall, allow overlap without pushback.
          if (decorSprite.depth < wallSprite.depth) {
            continue;
          }
        }

        const moveLeft = otherBody.x - movingBody.right - edgePadding;
        const moveRight = otherBody.right - movingBody.x + edgePadding;
        const moveUp = otherBody.y - movingBody.bottom - edgePadding;
        const moveDown = otherBody.bottom - movingBody.y + edgePadding;

        const candidates = [
          { axis: 'x' as const, delta: moveLeft },
          { axis: 'x' as const, delta: moveRight },
          { axis: 'y' as const, delta: moveUp },
          { axis: 'y' as const, delta: moveDown }
        ];

        const best = candidates.reduce((prev, curr) =>
          Math.abs(curr.delta) < Math.abs(prev.delta) ? curr : prev
        );

        if (best.axis === 'x') {
          sprite.x += best.delta;
        } else {
          sprite.y += best.delta;
        }

        movingBody.updateFromGameObject();
        separatedThisPass = true;
        break;
      }

      if (!separatedThisPass) {
        break;
      }

      attempts++;
    }
  }

  private isWallDecor(sprite: Phaser.GameObjects.Sprite): boolean {
    const category =
      ((sprite as any).getData?.('decorCategory') as string) || '';
    if (category === 'wall') {
      return true;
    }

    const decorId = ((sprite as any).getData?.('decorId') as string) || '';
    if (decorId.toLowerCase().startsWith('w')) {
      return true;
    }

    const item = (sprite as any).getData?.('item') as DecorItem | undefined;
    const name = item?.name?.toLowerCase() || '';
    return name.includes('wall');
  }

  updateDecorPreview(
    scene: Phaser.Scene,
    ghost: Phaser.Physics.Arcade.Sprite,
    item: DecorItem,
    worldX: number,
    worldY: number,
    rotation: string = 'SE',
    isValid: boolean
  ): void {
    const seKey = `${item.id}_SE`;
    const swKey = `${item.id}_SW`;

    // Ensure assets are loaded for the ghost
    if (!scene.textures.exists(seKey)) {
      scene.load.image(seKey, item.imagePath);
      const swPath = item.imagePath.replace('_SE.png', '_SW.png');
      scene.load.image(swKey, swPath);
      scene.load.start();
      return; 
    }

    const seRenderKey = this.ensurePixelatedTexture(scene, seKey);
    const swRenderKey = this.ensurePixelatedTexture(scene, swKey);
    
    // Simplified key rotation logic for preview
    const swSkewRenderKey = this.ensureHorizontallySkewedTexture(scene, swRenderKey, this.SW_HORIZONTAL_SKEW_DEGREES);
    const bedSwSkewRenderKey = this.ensureHorizontallySkewedTexture(scene, swRenderKey, this.BED_SW_HORIZONTAL_SKEW_DEGREES);
    const swKeyEff = this.getSwRenderKey(item, swRenderKey, swSkewRenderKey, bedSwSkewRenderKey);
    
    const seWallSkewRenderKey = this.ensureHorizontallySkewedTexture(scene, seRenderKey, this.SE_WALL_HORIZONTAL_SKEW_DEGREES);
    const seKeyEff = item.category === 'wall' ? seWallSkewRenderKey : seRenderKey;

    const textureKey = rotation === 'SW' ? swKeyEff : seKeyEff;
    
    ghost.setTexture(textureKey);
    ghost.setPosition(worldX, worldY);
    ghost.setScale(this.getScaleForItem(item));
    ghost.setAngle(this.getAngleForRotation(rotation, item.id, item.category));
    ghost.setAlpha(0.6);
    ghost.setDepth(100); 
    ghost.setVisible(true);
    ghost.setData('item', item);
    ghost.setData('rotation', rotation);

    if (!isValid) {
      ghost.setTint(0xff0000);
    } else {
      ghost.clearTint();
    }
    
    this.applyOpaqueCollisionBounds(scene, ghost, textureKey);
  }

  checkDecorOverlap(
    sprite: Phaser.Physics.Arcade.Sprite,
    decorSprites: Phaser.GameObjects.Group
  ): boolean {
    const movingBody = sprite.body as Phaser.Physics.Arcade.Body | null;
    if (!movingBody) return false;

    movingBody.updateFromGameObject();

    const isMovingWall = this.isWallDecor(sprite);
    const movingRotation = (sprite.getData('rotation') as string) || '';
    const movingItem = sprite.getData('item') as DecorItem | undefined;
    const isMovingRug = isRugItem(movingItem);

    if (isMovingRug) return false;

    if (this.isBlockingStairs(sprite, decorSprites)) return true;

    const movingBounds = this.getPlacementBounds(sprite, movingBody);

    for (const item of decorSprites.getChildren()) {
      if (item === sprite || !this.canOverlap(sprite, item)) continue;

      const otherSprite = item as Phaser.Physics.Arcade.Sprite;
      const otherItem = otherSprite.getData('item') as DecorItem | undefined;
      const isOtherRug = isRugItem(otherItem);
      
      if (isOtherRug) continue;

      const otherBody = otherSprite.body as Phaser.Physics.Arcade.Body | null;
      if (!otherBody) continue;

      const isOtherWall = this.isWallDecor(otherSprite);
      const otherRotation = (otherSprite.getData('rotation') as string) || '';
      
      const wallPair = isMovingWall && isOtherWall;
      const decorWallPair = (isMovingWall && !isOtherWall) || (!isMovingWall && isOtherWall);

      if (wallPair) continue;

      otherBody.updateFromGameObject();
      const otherBounds = this.getPlacementBounds(otherSprite, otherBody);

      const isOverlapping =
        movingBounds.right > otherBounds.x &&
        movingBounds.x < otherBounds.right &&
        movingBounds.bottom > otherBounds.y &&
        movingBounds.y < otherBounds.bottom;

      if (!isOverlapping) continue;

      if (decorWallPair) {
        const wallSprite = isMovingWall ? sprite : otherSprite;
        const decorSprite = isMovingWall ? otherSprite : sprite;

        // If decor is visually behind the wall, allow overlap.
        if (decorSprite.depth < wallSprite.depth) {
          continue;
        }
      }

      return true;
    }

    return false;
  }

  private getPlacementBounds(
    sprite: Phaser.Physics.Arcade.Sprite,
    body: Phaser.Physics.Arcade.Body
  ): { x: number; y: number; right: number; bottom: number } {
    if (!this.isStairs(sprite)) {
      return { x: body.x, y: body.y, right: body.right, bottom: body.bottom };
    }

    const centerX = (body.x + body.right) / 2;
    const centerY = (body.y + body.bottom) / 2;
    const halfWidth = ((body.right - body.x) * this.STAIRS_PLACEMENT_BODY_SCALE) / 2;
    const halfHeight = ((body.bottom - body.y) * this.STAIRS_PLACEMENT_BODY_SCALE) / 2;

    return {
      x: centerX - halfWidth,
      y: centerY - halfHeight,
      right: centerX + halfWidth,
      bottom: centerY + halfHeight
    };
  }

  refreshDecorCounts(decorSprites: Phaser.GameObjects.Group | null): void {
    if (!decorSprites) return;

    const counts: Record<string, number> = {};
    decorSprites.getChildren().forEach((child: any) => {
      if (!this.isOnCurrentFloor(child)) return;
      const id = this.getDecorId(child);
      if (!id) return;
      counts[id] = (counts[id] || 0) + 1;
    });

    this.decorService.activeCounts.set(counts);
  }

  clearAllDecor(decorSprites: Phaser.GameObjects.Group | null): void {
    if (!decorSprites) {
      this.decorService.activeCounts.set({});
      return;
    }

    decorSprites.getChildren().forEach((child: any) => {
      const border = (child as any).__selectionBorder;
      if (border) border.destroy();
      const overlay = (child as any).__selectionOverlay;
      if (overlay) overlay.destroy();
      child.destroy();
    });

    decorSprites.clear(true, true);
    this.stairsByGroup.delete(decorSprites);
    this.decorService.activeCounts.set({});
  }

  getDecorInstances(
    decorSprites: Phaser.GameObjects.Group | null,
    userId: number
  ): DecorInstance[] {
    if (!decorSprites) return [];

    return decorSprites
      .getChildren()
      .map((child: any) => {
        const decorId = this.getDecorId(child);
        if (!decorId) return null;

        return {
          userId,
          decorId,
          x: child.x,
          y: child.y,
          rotation: child.getData('rotation'),
          floor: child.getData('floor') ?? 1
        } as DecorInstance;
      })
      .filter((instance): instance is DecorInstance => instance !== null);
  }

  private getDecorId(sprite: Phaser.GameObjects.GameObject): string {
    const textureKey = (sprite as any).texture?.key as string | undefined;
    if (textureKey) {
      const match = textureKey.match(/^([a-z]\d+)_/i);
      if (match?.[1]) {
        return match[1].toLowerCase();
      }
    }

    const directId = (sprite as any).getData?.('decorId');
    if (directId) return directId;

    const item = (sprite as any).getData?.('item');
    return item?.id || '';
  }

  restoreDecorSnapshot(
    scene: Phaser.Scene,
    instances: DecorInstance[],
    onDecorAdded: (
      item: DecorItem,
      x: number,
      y: number,
      rotation: string,
      floor: number
    ) => void
  ): void {
    instances.forEach(instance => {
      const item = this.decorService
        .items()
        .find(i => i.id === instance.decorId);
      if (item) {
        onDecorAdded(
          item,
          instance.x,
          instance.y,
          instance.rotation,
          instance.floor ?? 1
        );
      }
    });
  }

  setupDecorToolbox(
    scene: Phaser.Scene,
    onRotate: () => void,
    onDelete: () => void
  ): Phaser.GameObjects.Container {
    const iconSize = 48;

    const rotateIcon = scene.add
      .image(-32, 0, 'rotate')
      .setOrigin(0.5)
      .setDisplaySize(iconSize, iconSize);
    const trashIcon = scene.add
      .image(32, 0, 'trash')
      .setOrigin(0.5)
      .setDisplaySize(iconSize, iconSize);

    const toolbox = scene.add.container(0, 0, [rotateIcon, trashIcon]);
    toolbox.setDepth(this.TOOLBOX_DEPTH);
    toolbox.setScale(0.3);

    rotateIcon.setInteractive({ useHandCursor: true });
    rotateIcon.on('pointerdown', (p: any, lx: any, ly: any, e: any) => {
      e.stopPropagation();
      onRotate();
    });
    rotateIcon.on('pointerup', (p: any, lx: any, ly: any, e: any) => {
      e.stopPropagation();
    });

    trashIcon.setInteractive({ useHandCursor: true });
    trashIcon.on('pointerdown', (p: any, lx: any, ly: any, e: any) => {
      e.stopPropagation();
      onDelete();
    });
    trashIcon.on('pointerup', (p: any, lx: any, ly: any, e: any) => {
      e.stopPropagation();
    });

    return toolbox;
  }

  drawDebugBounds(
    scene: Phaser.Scene,
    decorSprites: Phaser.GameObjects.Group | null
  ): void {
    if (!this.debugService.debugMode) {
      if (this.debugGraphics) {
        this.debugGraphics.clear();
      }
      return;
    }

    if (!decorSprites) return;

    if (!this.debugGraphics) {
      this.debugGraphics = scene.add.graphics();
    }
    this.debugGraphics.clear();
    this.debugGraphics.setDepth(999);

    for (const child of decorSprites.getChildren()) {
      const sprite = child as Phaser.Physics.Arcade.Sprite;
      if (!sprite.visible) continue;
      const textureKey = sprite.texture.key;
      const bounds = this.opaqueBoundsCache.get(textureKey);
      if (!bounds) continue;

      // Calculate the four corners of the opaque bounds in local space
      // (relative to sprite origin)
      const originX = sprite.originX * sprite.width;
      const originY = sprite.originY * sprite.height;

      const localX = bounds.x - originX;
      const localY = bounds.y - originY;

      const corners = [
        { x: localX, y: localY },
        { x: localX + bounds.width, y: localY },
        { x: localX + bounds.width, y: localY + bounds.height },
        { x: localX, y: localY + bounds.height }
      ];

      // Transform each corner by the sprite's scale and rotation
      const cos = Math.cos(sprite.rotation);
      const sin = Math.sin(sprite.rotation);
      const sx = sprite.scaleX;
      const sy = sprite.scaleY;

      const worldCorners = corners.map(c => {
        const scaledX = c.x * sx;
        const scaledY = c.y * sy;
        return {
          x: sprite.x + (scaledX * cos - scaledY * sin),
          y: sprite.y + (scaledX * sin + scaledY * cos)
        };
      });

      // Draw the rotated rectangle
      this.debugGraphics.lineStyle(1, 0x00ff00, 0.8);
      this.debugGraphics.beginPath();
      this.debugGraphics.moveTo(worldCorners[0].x, worldCorners[0].y);
      for (let i = 1; i < worldCorners.length; i++) {
        this.debugGraphics.lineTo(worldCorners[i].x, worldCorners[i].y);
      }
      this.debugGraphics.closePath();
      this.debugGraphics.strokePath();
    }
  }
}

