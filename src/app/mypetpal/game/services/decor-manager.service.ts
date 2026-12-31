import { Injectable } from '@angular/core';
import * as Phaser from 'phaser';
import {
  DecorInstance,
  DecorItem,
  DecorService,
  FLOOR2_STAIRS_ID
} from '../../../core/decor/decor.service';
import { Placement } from '../grid/grid-types';
import { encodePlacement } from '../grid/legacy-layout';
import { PlacedDecor } from './decor-layer';

const TOOLBOX_DEPTH = 30;

@Injectable({
  providedIn: 'root'
})
export class DecorManagerService {
  constructor(private decorService: DecorService) {}

  findItem(decorId: string): DecorItem | undefined {
    return this.decorService.items().find(item => item.id === decorId);
  }

  getLimitForItem(item: DecorItem): number {
    return this.decorService.getLimitForItem(item);
  }

  isStairsItem(itemOrId: DecorItem | string): boolean {
    const id = typeof itemOrId === 'string' ? itemOrId : itemOrId.id;
    return id === FLOOR2_STAIRS_ID;
  }

  canAddMoreDecor(item: DecorItem, decor: readonly PlacedDecor[]): boolean {
    const count = decor.filter(entry => entry.item.id === item.id).length;
    return count < this.getLimitForItem(item);
  }

  refreshDecorCounts(decor: readonly PlacedDecor[]): void {
    const counts: Record<string, number> = {};
    for (const { item } of decor) {
      counts[item.id] = (counts[item.id] || 0) + 1;
    }
    this.decorService.activeCounts.set(counts);
  }

  /** Serializes a single floor's placements and unknown rows. */
  getDecorInstances(
    decor: readonly PlacedDecor[],
    userId: number,
    unknown: readonly DecorInstance[] = [],
    floor = 1
  ): DecorInstance[] {
    return [
      ...decor
        .filter(entry => !entry.stairwell)
        .map(entry =>
          encodePlacement(
            entry.placement,
            userId,
            entry.item.id === FLOOR2_STAIRS_ID ? 1 : floor
          )
        ),
      ...unknown.map(({ decorId, x, y, rotation, floor: savedFloor }) => ({
        userId,
        decorId,
        x,
        y,
        rotation,
        floor: savedFloor ?? floor
      }))
    ];
  }

  /** Serializes all floors' layouts together so saving preserves both Floor 1 and Floor 2. */
  serializeMultiFloorLayout(
    floors: Readonly<
      Record<
        1 | 2,
        { placements: readonly Placement[]; unknown: readonly DecorInstance[] }
      >
    >,
    userId: number
  ): DecorInstance[] {
    const out: DecorInstance[] = [];
    for (const floor of [1, 2] as const) {
      for (const placement of floors[floor].placements) {
        if (floor === 2 && placement.decorId === FLOOR2_STAIRS_ID) continue;
        out.push(encodePlacement(placement, userId, floor));
      }
      for (const { decorId, x, y, rotation, floor: savedFloor } of floors[floor]
        .unknown) {
        out.push({
          userId,
          decorId,
          x,
          y,
          rotation,
          floor: savedFloor ?? floor
        });
      }
    }
    return out;
  }

  setupDecorToolbox(
    scene: Phaser.Scene,
    onRotate: () => void,
    onDelete: () => void
  ): Phaser.GameObjects.Container {
    const iconSize = 48;
    const button = (x: number, texture: string, action: () => void) => {
      const icon = scene.add
        .image(x, 0, texture)
        .setOrigin(0.5)
        .setDisplaySize(iconSize, iconSize)
        .setInteractive({ useHandCursor: true });
      icon.setData('uiControl', true);
      icon.on('pointerdown', (p: any, lx: any, ly: any, event: any) => {
        event.stopPropagation();
        action();
      });
      icon.on('pointerup', (p: any, lx: any, ly: any, event: any) => {
        event.stopPropagation();
      });
      return icon;
    };

    return scene.add
      .container(0, 0, [
        button(-32, 'rotate', onRotate),
        button(32, 'trash', onDelete)
      ])
      .setDepth(TOOLBOX_DEPTH)
      .setScale(0.3);
  }
}
