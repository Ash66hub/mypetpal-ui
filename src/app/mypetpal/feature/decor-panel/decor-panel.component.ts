import {
  Component,
  OnInit,
  Input,
  DoCheck,
  OnDestroy,
  HostListener,
  Output,
  EventEmitter,
  Optional
} from '@angular/core';
import {
  DecorService,
  DecorItem,
  FLOOR2_STAIRS_ID
} from '../../../core/decor/decor.service';
import { DebugService } from '../../../core/debug/debug.service';
import { LeaderboardPanelComponent } from '../leaderboard-panel/leaderboard-panel.component';
import { SharedModule } from '../../../shared/shared.module';

/** How far (CSS px) the mouse moves before a press becomes a drag. */
const MOUSE_DRAG_SLOP = 4;

@Component({
  selector: 'app-decor-panel',
  templateUrl: './decor-panel.component.html',
  styleUrls: ['./decor-panel.component.scss'],
  standalone: true,
  imports: [SharedModule, LeaderboardPanelComponent]
})
export class DecorPanelComponent implements OnInit, DoCheck, OnDestroy {
  @Input() isCollapsed: boolean = true;
  @Input() activePanel: 'decor' | 'leaderboard' = 'decor';
  @Output() requestCollapse = new EventEmitter<boolean>();
  public activeCategory: 'furniture' | 'plant' | 'wall' = 'furniture';
  public filteredItems: DecorItem[] = [];
  public touchDraggingItemId: string | null = null;
  public touchGhostX = 0;
  public touchGhostY = 0;
  public touchGhostCanDrop = false;
  private lastKnownUserLevel: number = -1;
  private lastKnownDebugMode: boolean = false;
  private touchDraggingItem: DecorItem | null = null;
  private pendingTouchItem: DecorItem | null = null;
  private activeTouchIdentifier: number | null = null;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private isLongTouchDragging = false;
  private mousePress: { item: DecorItem; x: number; y: number } | null = null;
  private pendingClientX = 0;
  private pendingClientY = 0;
  private pendingStartX = 0;
  private pendingStartY = 0;
  private readonly longPressDurationMs = 450;
  private readonly longPressCancelDistancePx = 10;
  private shouldRestoreAfterMobileDrag = false;

  @Input() isVisiting: boolean = false;

  constructor(
    public decorService: DecorService,
    @Optional() private debugService?: DebugService
  ) {}

  ngOnInit(): void {
    this.updateFilteredItems();
    this.lastKnownUserLevel = this.decorService.userLevel();
    this.lastKnownDebugMode = this.debugService?.debugMode ?? false;
  }

  ngDoCheck(): void {
    const currentLevel = this.decorService.userLevel();
    const currentDebugMode = this.debugService?.debugMode ?? false;
    if (
      currentLevel !== this.lastKnownUserLevel ||
      currentDebugMode !== this.lastKnownDebugMode
    ) {
      this.lastKnownUserLevel = currentLevel;
      this.lastKnownDebugMode = currentDebugMode;
      this.updateFilteredItems();
    }
  }

  ngOnDestroy(): void {
    this.cancelDrag();
  }

  /** The game cancels drags on Esc or window blur. */
  @HostListener('window:decor-drag-cancel')
  @HostListener('window:blur')
  public cancelDrag(): void {
    this.mousePress = null;
    this.clearLongPressTimer();
    const wasDragging = !!this.touchDraggingItem;
    this.clearTouchDragState();
    if (wasDragging) window.dispatchEvent(new CustomEvent('decor-drag-end'));
  }

  public setPanelMode(mode: 'decor' | 'leaderboard'): void {
    this.activePanel = mode;
  }

  public setCategory(category: 'furniture' | 'plant' | 'wall'): void {
    this.activeCategory = category;
    this.updateFilteredItems();
  }

  private updateFilteredItems(): void {
    this.filteredItems = this.decorService
      .getItemsByCategory(this.activeCategory)
      .slice()
      .sort((a, b) => {
        const lockDelta = Number(this.isLocked(a)) - Number(this.isLocked(b));
        if (lockDelta !== 0) {
          return lockDelta;
        }

        if (a.levelRequired !== b.levelRequired) {
          return a.levelRequired - b.levelRequired;
        }

        return a.name.localeCompare(b.name);
      });
  }

  public isLocked(item: DecorItem): boolean {
    return this.decorService.isItemLocked(item);
  }

  /** The Floor 2 stairs can only be placed on the ground floor. */
  public isFloorRestricted(item: DecorItem): boolean {
    return (
      item.id === FLOOR2_STAIRS_ID && this.decorService.currentFloor() !== 1
    );
  }

  public isBlocked(item: DecorItem): boolean {
    return this.isLocked(item) || this.isFloorRestricted(item);
  }

  // Pointer-based rather than HTML5 drag and drop, which swallows key presses (R to rotate).
  public onMouseDown(event: MouseEvent, item: DecorItem): void {
    if (this.isBlocked(item) || event.button !== 0) {
      return;
    }
    event.preventDefault(); // no text selection or image dragging
    (document.activeElement as HTMLElement | null)?.blur?.(); // so R isn't typed into chat
    this.mousePress = { item, x: event.clientX, y: event.clientY };
  }

  @HostListener('window:mousemove', ['$event'])
  public onMouseMove(event: MouseEvent): void {
    const press = this.mousePress;
    if (!press) return;
    if (event.buttons === 0) {
      this.cancelDrag(); // released outside the window
      return;
    }
    if (!this.touchDraggingItem) {
      const moved = Math.hypot(
        event.clientX - press.x,
        event.clientY - press.y
      );
      if (moved < MOUSE_DRAG_SLOP) return;
      this.touchDraggingItem = press.item;
      this.touchDraggingItemId = press.item.id;
      this.collapsePanelForMobileDrag();
    }
    this.updateTouchGhostFromPoint(event.clientX, event.clientY);
    this.dispatchDragMoveEvent(press.item, event.clientX, event.clientY);
  }

  @HostListener('window:mouseup', ['$event'])
  public onMouseUp(event: MouseEvent): void {
    const press = this.mousePress;
    if (!press) return;
    if (this.touchDraggingItem) {
      this.emitDropIfInsideGame(press.item, event.clientX, event.clientY);
    }
    this.cancelDrag();
  }

  public onTouchDragStart(event: TouchEvent, item: DecorItem): void {
    if (this.isBlocked(item)) {
      return;
    }

    const touch = event.changedTouches[0];
    if (!touch) {
      return;
    }

    this.pendingTouchItem = item;
    this.activeTouchIdentifier = touch.identifier;
    this.pendingClientX = touch.clientX;
    this.pendingClientY = touch.clientY;
    this.pendingStartX = touch.clientX;
    this.pendingStartY = touch.clientY;
    this.isLongTouchDragging = false;
    this.clearLongPressTimer();

    this.longPressTimer = setTimeout(() => {
      if (
        !this.pendingTouchItem ||
        this.activeTouchIdentifier !== touch.identifier
      ) {
        return;
      }

      this.touchDraggingItem = this.pendingTouchItem;
      this.touchDraggingItemId = this.pendingTouchItem.id;
      this.isLongTouchDragging = true;
      this.updateTouchGhostFromPoint(this.pendingClientX, this.pendingClientY);
      this.collapsePanelForMobileDrag();
      this.dispatchDragMoveEvent(
        this.touchDraggingItem,
        this.pendingClientX,
        this.pendingClientY
      );
    }, this.longPressDurationMs);
  }

  public onTouchDragMove(event: TouchEvent): void {
    const touch = this.findMatchingTouch(event.touches);
    if (!touch) {
      return;
    }

    this.pendingClientX = touch.clientX;
    this.pendingClientY = touch.clientY;

    if (!this.isLongTouchDragging || !this.touchDraggingItem) {
      const movedDistance = Math.hypot(
        touch.clientX - this.pendingStartX,
        touch.clientY - this.pendingStartY
      );
      if (movedDistance > this.longPressCancelDistancePx) {
        this.clearLongPressTimer();
        this.clearTouchDragState();
      }
      return;
    }

    this.updateTouchGhostFromPoint(touch.clientX, touch.clientY);
    this.dispatchDragMoveEvent(
      this.touchDraggingItem,
      touch.clientX,
      touch.clientY
    );
    event.preventDefault();
  }

  public onTouchDragEnd(event: TouchEvent): void {
    this.clearLongPressTimer();

    if (!this.isLongTouchDragging || !this.touchDraggingItem) {
      this.clearTouchDragState();
      return;
    }

    const touch = this.findMatchingTouch(event.changedTouches);
    if (!touch) {
      this.clearTouchDragState();
      return;
    }

    this.emitDropIfInsideGame(
      this.touchDraggingItem,
      touch.clientX,
      touch.clientY
    );

    window.dispatchEvent(new CustomEvent('decor-drag-end'));
    this.clearTouchDragState();
    event.preventDefault();
  }

  public onTouchDragCancel(): void {
    this.cancelDrag();
  }

  private findMatchingTouch(touches: TouchList): Touch | null {
    if (this.activeTouchIdentifier === null) {
      return touches[0] ?? null;
    }

    for (let i = 0; i < touches.length; i += 1) {
      const touch = touches.item(i);
      if (touch && touch.identifier === this.activeTouchIdentifier) {
        return touch;
      }
    }

    return null;
  }

  private clearTouchDragState(): void {
    this.touchDraggingItem = null;
    this.pendingTouchItem = null;
    this.activeTouchIdentifier = null;
    this.touchDraggingItemId = null;
    this.touchGhostCanDrop = false;
    this.isLongTouchDragging = false;
    this.restorePanelAfterMobileDrag();
  }

  private collapsePanelForMobileDrag(): void {
    if (!this.isMobileViewport() || this.isCollapsed) {
      return;
    }

    this.shouldRestoreAfterMobileDrag = true;
    this.isCollapsed = true;
    this.requestCollapse.emit(true);
  }

  private restorePanelAfterMobileDrag(): void {
    if (!this.shouldRestoreAfterMobileDrag) {
      return;
    }

    this.isCollapsed = false;
    this.activePanel = 'decor';
    this.shouldRestoreAfterMobileDrag = false;
    this.requestCollapse.emit(false);
  }

  private isMobileViewport(): boolean {
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      window.innerWidth <= 768
    );
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private updateTouchGhostFromPoint(clientX: number, clientY: number): void {
    this.touchGhostX = clientX;
    this.touchGhostY = clientY;

    const gameContainer = document.getElementById('game-container');
    if (!gameContainer) {
      this.touchGhostCanDrop = false;
      return;
    }

    const rect = gameContainer.getBoundingClientRect();
    this.touchGhostCanDrop =
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom;
  }

  private dispatchDragMoveEvent(
    item: DecorItem | null,
    clientX: number,
    clientY: number
  ): void {
    if (!item) return;

    window.dispatchEvent(
      new CustomEvent('decor-drag-move', {
        detail: { item, clientX, clientY }
      })
    );
  }

  public get touchGhostItem(): DecorItem | null {
    return this.touchDraggingItem;
  }

  private emitDropIfInsideGame(
    item: DecorItem,
    clientX: number,
    clientY: number
  ): void {
    const gameContainer = document.getElementById('game-container');
    if (!gameContainer) {
      return;
    }

    const rect = gameContainer.getBoundingClientRect();
    const isInsideGame =
      clientX >= rect.left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom;

    if (!isInsideGame) {
      return;
    }

    window.dispatchEvent(
      new CustomEvent('decor-touch-drop', {
        detail: {
          item,
          clientX,
          clientY
        }
      })
    );
  }

  public getRemaining(item: DecorItem): number {
    const counts = this.decorService.activeCounts();
    const limit = this.decorService.getLimitForItem(item);
    return Math.max(0, limit - (counts[item.id] || 0));
  }
}
