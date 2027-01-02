import {
  Directive,
  OnInit,
  OnDestroy,
  HostListener,
  ViewChild,
  AfterViewInit,
  NgZone,
  computed,
  effect,
  inject
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import * as Phaser from 'phaser';
import { Router, ActivatedRoute } from '@angular/router';
import { Subscription, retry, timer } from 'rxjs';
import { PetStreamService } from '../feature/pet/pet-service/pet-stream.service';
import { PetService } from '../feature/pet/pet-service/pet.service';
import { Pet, RoomKey } from '../feature/pet/pet';
import {
  DecorItem,
  DecorService,
  DecorInstance,
  FLOOR2_STAIRS_ID
} from '../../core/decor/decor.service';
import {
  UserSettingsService,
  UserSettings
} from '../../core/user-settings/user-settings.service';
import { BackgroundMusicService } from '../../core/audio/background-music.service';
import { FriendService } from '../../core/social/friend.service';
import { ChatService } from './services/chat.service';
import { PetMovementService } from './services/pet-movement.service';
import { DecorManagerService } from './services/decor-manager.service';
import {
  Bedtime,
  BedtimePet,
  createSleepCloud,
  sleepCloudBob
} from './services/bedtime';
import { DecorEditor } from './services/decor-editor';
import { DecorLayer, PlacedDecor } from './services/decor-layer';
import { LayoutSaver, RoomLayoutSaverService } from './services/layout-saver';
import { slideStep } from './grid/collision';
import { Placement } from './grid/grid-types';
import { RoomLayout, readLayout } from './grid/legacy-layout';
import { Occupancy, OccupancyOptions, claims, snap } from './grid/placement';
import {
  FLOOR_MARGIN,
  isOnFloor,
  petAtFoot,
  petFoot,
  toGrid,
  toWorld
} from './grid/room-projection';
import {
  isNearStairsEntry,
  stairsEndsFitInRoom,
  stairsEntryPoint,
  stairsWalkedInto,
  stairsWalkwayClaims
} from './grid/stairs';
import {
  clearDoormat,
  doormatArrival,
  doormatClaims,
  doormatCorners,
  exitWalkedInto
} from './grid/house-exit';
import { DEPTH } from './grid/depth-sort';
import {
  WORLD_EVENTS,
  WORLD_SCENE_KEY,
  WorldMovedEvent,
  WorldScene,
  WorldSceneData,
  WorldTileEvent,
  entryPosition
} from './world/world-scene';
import { ProgressService } from '../../core/progress/progress.service';
import { MinigameResult } from './minigames/minigame';
import { StoryDirector } from './story/story-director';
import { availableRecipes, unlockedMinigames } from './story/story-engine';
import { STORIES } from './story/story-registry';
import type { WorldDefinition } from './worlds/world-definition';
import { HOME_WORLD, WORLDS, findWorld } from './worlds/world-registry';
import { PlayerLevelService } from './services/player-level.service';
import { RoomMultiplayerService } from './services/room-multiplayer.service';
import { GameSceneService } from './services/game-scene.service';
import { GameSidePanelsComponent } from './components/game-side-panels/game-side-panels.component';
import { GameTutorialService } from './services/game-tutorial.service';
import { JoystickEvent } from './components/mobile-joystick/mobile-joystick.component';
import { Floor2RoomDialogComponent } from '../feature/pet/room-picker/floor2-room-dialog.component';

const DECOR_RETRY_INTERVAL_MS = 5000;
const FLOOR_FADE_MS = 180;
/** How far (game px) a press may wander and still count as a tap. */
const TAP_SLOP = 8;
/** Diagonal steps follow the 2:1 floor, at the speed the old 45° ones had. */
const DIAGONAL_Y = Math.sqrt(2 / 5);
const DIAGONAL_X = 2 * DIAGONAL_Y;
const SETTINGS_SAVE_DELAY_MS = 5000;
/** A pet's shadow sits just under it without slipping behind the furniture it's in front of. */
const SHADOW_DEPTH_GAP = 0.00002;
/** Extra margin (in cells) outside the stairs entry before the trigger re-arms after arriving. */
const STAIRS_REARM_CELLS = 0.42;
const HOUSE_SCENE_KEY = 'GameScene';
/** The overworld starts at this zoom, and it's also as far out as it goes. */
const WORLD_DEFAULT_ZOOM = 6;
const WORLD_MIN_ZOOM = WORLD_DEFAULT_ZOOM;
const WORLD_MAX_ZOOM = 8;
const WORLD_ZOOM_STEP = 0.5;

/** How long a reload waits for the house before showing it, when the pet was last outside (ms). */
const RETURN_WAIT_MS = 10_000;
/** How long each toast stays up (ms). */
const TOAST_MS = 4000;
/** How long the centered stage entry banner stays up (ms). */
const STAGE_BANNER_MS = 2800;
/** Toasts waiting beyond this many drop the oldest, so a burst can't hold them up for long. */
const MAX_QUEUED_TOASTS = 4;

/** Somewhere the pet can be, and go back to. */
type PetPlace =
  | { kind: 'world'; world: WorldDefinition; x: number; y: number }
  | { kind: 'house'; floor: 1 | 2; x: number; y: number };

@Directive()
export class GameComponentCore implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('sidePanels') sidePanels?: GameSidePanelsComponent;

  public activeMinigame: string | null = null;

  protected game!: Phaser.Game;
  private dog: any;
  protected scene: Phaser.Scene | null = null;
  private isMoving = false;
  private roomSubs: Subscription[] = [];
  private settingsSaveTimeout: any;
  private pendingSettingsSave: UserSettings | null = null;
  private lastActivityPingAt = 0;
  private lastLocalInteractionAt = 0;
  private isSleeping = false;

  public isGameLoading = true;
  public isSavingRoom = false;
  public isCameraLockedToPet = true;
  public toastMessage: string | null = null;
  public toastIcon = '⚠️';
  public stageBanner: { id: number; stage: string; title: string } | null = null;
  private stageBannerSeq = 0;
  private stageBannerTimeout: ReturnType<typeof setTimeout> | null = null;
  private decorLoadSub?: Subscription;
  private isPlacementSaveQueued = false;
  private toastTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly toastQueue: { message: string; icon: string }[] = [];

  public currentPlayerLevel = 1;
  public currentPlayerExp = 0;
  public showTutorial = false;
  public tutorialStepIndex = 0;
  public readonly totalTutorialSteps: number;

  public tutorialSpotStyles: Record<string, Record<string, string>> = {
    welcome: { display: 'none' },
    pet: { display: 'none' },
    decor: { display: 'none' },
    friends: { display: 'none' },
    meadow: { display: 'none' }
  };

  public touchDraggingItemSelf: DecorItem | null = null;
  public touchGhostX = 0;
  public touchGhostY = 0;
  public touchGhostCanDrop = false;
  public touchGhostIsValid = true;

  private currentZoom = 1.0;
  protected settings: UserSettings | null = null;
  private currentPet: Pet | null = null;
  protected selectedPetAssetKey: string = 'GoldenRetriever_spritesheet';
  private selectedRoomKey: RoomKey = 'room1';
  private floor2RoomKey: RoomKey | null = null;
  private currentFloor: 1 | 2 = 1;
  private isFloorTransitioning = false;
  // The pet has to step off the stairs before they can be used again.
  private isStairsArmed = false;
  // From dropping the stairs until they're in the room, as the limit can't count them before that.
  private isFloor2SetupPending = false;
  // The stairs were removed during a floor change, so it has to end on the ground floor.
  private isGroundFloorForced = false;
  /** The pet is out in the overworld (WorldScene) and the house scene is asleep. */
  public isOutside = false;
  private isWorldTransitioning = false;
  private worldPosition: { x: number; y: number } | null = null;
  private currentWorld: WorldDefinition = HOME_WORLD;
  /**
   * Where the pet really is while home is only showing for a moment, as the game loads or for the
   * tutorial. It goes back there afterwards, and that's what gets saved in the meantime.
   */
  private placeToReturnTo: PetPlace | null = null;
  private returnWaitTimer: ReturnType<typeof setTimeout> | null = null;
  /** The overworld's own camera zoom, once it's been changed with the zoom buttons. */
  private worldZoomLevel: number | null = null;
  private doormat: Phaser.GameObjects.Graphics | null = null;
  private boundWorldScene: WorldScene | null = null;
  /** A chat box has focus, so the game's arrow keys are switched off. */
  private isTextInputFocused = false;
  /** Furniture was moved off the doormat while loading; save that once the room is loaded. */
  private hasClearedDoormat = false;
  /** Suppresses repeated exit-blocked toasts until movement input is released or changes away from the mat. */
  private isExitBlockedUntilRelease = false;
  /** Starts the tutorial as soon as an in-flight world/house transition finishes indoors. */
  private pendingTutorialStart = false;
  private remotePetFloors: Map<string, number> = new Map();
  private readonly dialog = inject(MatDialog);
  private readonly progressService = inject(ProgressService);
  /** Plays the story of whichever world the pet is in. */
  public readonly story = new StoryDirector(this.progressService, {
    showToast: (message, icon) => this.showToast(message, icon),
    showPickup: icon => this.getWorldScene()?.showPickup(icon),
    setTalking: talking => this.getWorldScene()?.setTalking(talking),
    openMinigame: minigame => this.handleLaunchMinigame(minigame),
    setHeld: itemId => this.getWorldScene()?.setHeldItem(itemId),
    petGround: () =>
      this.isOutside ? (this.getWorldScene()?.getPetGround() ?? null) : null
  });
  public readonly bag = computed(() => this.progressService.progress().bag);
  /** What's in the mini-games panel: the starters, and any beaten in a story. */
  public readonly unlockedMinigames = computed(() =>
    unlockedMinigames(this.progressService.progress(), STORIES)
  );
  public readonly recipes = computed(() =>
    availableRecipes(
      STORIES,
      this.progressService.progress(),
      this.decorService.userLevel()
    )
  );
  private readonly showStoryInWorld = effect(() => {
    const view = this.story.view();
    if (this.isOutside) this.getWorldScene()?.setStory(view);
  });
  private readonly rootLayoutSaver = inject(RoomLayoutSaverService, {
    optional: true
  });
  private readonly fallbackLayoutSaver?: LayoutSaver;
  private unsubscribeLayoutSaver?: () => void;

  public roomOwnerId: string | null = null;
  public roomOwnerUsername: string | null = null;
  public isHomeViewMode = false;
  public activeRoomId: string | null = null;
  private remotePets: Map<string, Phaser.GameObjects.Sprite> = new Map();
  private remoteRestIcons: Map<string, Phaser.GameObjects.Image> = new Map();
  private localRestIcon: Phaser.GameObjects.Image | null = null;
  private remoteChatBubbles: Map<string, Phaser.GameObjects.Container[]> =
    new Map();
  private chatBubbles: Phaser.GameObjects.Container[] = [];

  private decorLayer: DecorLayer | null = null;
  private decorEditor: DecorEditor | null = null;
  private bedtime: Bedtime | null = null;
  private hasExplainedBedtime = false;
  private decorToolbox: Phaser.GameObjects.Container | null = null;
  private isDraggingDecor = false;
  /** Suppresses camera panning while the mouse button stays down after Esc cancels a decor move (L1b). */
  private suppressPanUntilRelease = false;
  private decorPress: {
    x: number;
    y: number;
    hit: PlacedDecor | null;
    /** Pressed on the selected item, so moving drags it instead of panning. */
    grabbed: boolean;
    moved: boolean;
  } | null = null;
  /** Bumped whenever the layout is reset, so slower loads can tell they're stale. */
  private layoutGeneration = 0;
  /** Per-floor layouts so switching or saving floors preserves both Floor 1 and Floor 2. */
  private floorLayouts: Record<1 | 2, RoomLayout> = {
    1: { placements: [], unknown: [] },
    2: { placements: [], unknown: [] }
  };

  private arrowGroup: Phaser.GameObjects.Group | null = null;
  private arrowsVisible = false;
  private cursors: Phaser.Types.Input.Keyboard.CursorKeys | null = null;
  private pressedArrowKeys: Set<string> = new Set();
  private arrowHoverSources = 0;
  private arrowHideTimer: ReturnType<typeof setTimeout> | null = null;
  private arrowAutoHideTimer: ReturnType<typeof setTimeout> | null = null;
  private currentJoystickDirection: string | null = null;
  private currentJoystickIntensity: number = 0;

  private selectedVisitor: string | null = null;
  private currentlyKickingUserId: string | null = null;
  private kickToolbox: Phaser.GameObjects.Container | null = null;
  private readonly gameRouteContextStorageKey = 'mpp_game_route_context';
  private snapshotRoamTimer: Phaser.Time.TimerEvent | null = null;
  private snapshotRoamTween: Phaser.Tweens.Tween | null = null;

  // Zzzz icon offset (anchored at the cloud's bottom-left thought tail).
  private readonly restIconOffsetX = 2.5;
  private readonly restIconOffsetY = 10;
  private readonly minZoomLevel = 2;
  private readonly maxZoomLevel = 12;
  private readonly defaultZoomLevel = 7.0;
  private isPinchZooming = false;
  private pinchStartDistance = 0;
  private pinchStartZoom = 1;

  readonly emojis = [
    '😂',
    '❤️',
    '😍',
    '👍',
    '😊',
    '🐾',
    '🐶',
    '🐱',
    '✨',
    '🎮',
    '🔥',
    '🎉',
    '😎',
    '🤔',
    '👏',
    '🌟',
    '🎵',
    '😴',
    '😭',
    '😡',
    '🥺',
    '🥳',
    '🙌',
    '👀'
  ];

  get isVisiting(): boolean {
    return !!this.roomOwnerId;
  }

  get isRealtimeVisit(): boolean {
    return !!this.roomOwnerId && !this.isHomeViewMode;
  }

  get isHosting(): boolean {
    return !this.roomOwnerId && this.remotePets.size > 0;
  }

  get visitingUsername(): string {
    if (!this.roomOwnerId) return '';
    const ownerName = this.roomOwnerUsername?.trim() || 'User';
    return `${this.isHomeViewMode ? 'Viewing' : 'Visiting'} ${ownerName}'s pet home`;
  }

  get hostingCount(): number {
    return this.remotePets.size;
  }

  get currentVisitorIds(): number[] {
    return Array.from(this.remotePets.keys())
      .map(id => parseInt(id, 10))
      .filter(id => !Number.isNaN(id));
  }

  get currentTutorialStep() {
    return this.gameTutorialService.getStep(this.tutorialStepIndex);
  }

  get isTutorialLastStep(): boolean {
    return this.gameTutorialService.isLastStep(this.tutorialStepIndex);
  }

  constructor(
    private petStreamService: PetStreamService,
    private petService: PetService,
    private router: Router,
    private route: ActivatedRoute,
    private decorService: DecorService,
    private userSettingsService: UserSettingsService,
    public playerLevelService: PlayerLevelService,
    private chatService: ChatService,
    private petMovementService: PetMovementService,
    private decorManagerService: DecorManagerService,
    private roomMultiplayer: RoomMultiplayerService,
    private gameScene: GameSceneService,
    private gameTutorialService: GameTutorialService,
    protected backgroundMusicService: BackgroundMusicService,
    private friendService: FriendService,
    private ngZone: NgZone
  ) {
    this.totalTutorialSteps = this.gameTutorialService.getStepCount();

    const callbacks = {
      onSaved: ({
        userId,
        rows
      }: {
        userId: number;
        rows: DecorInstance[];
      }) => {
        if (String(userId) === localStorage.getItem('userId')) {
          this.onLayoutSaved(userId, rows);
        }
      },
      onFailed: (error: unknown) => {
        console.error('Failed to save decor:', error);
        this.showToast('Could not save your room. Your next change will retry.');
      },
      onIdle: () => {
        setTimeout(() => {
          if (!this.isSaverBusy()) {
            this.isSavingRoom = false;
          }
        }, 800);
      }
    };

    if (this.rootLayoutSaver) {
      this.isSavingRoom = this.rootLayoutSaver.isBusy;
      this.unsubscribeLayoutSaver = this.rootLayoutSaver.subscribe(callbacks);
    } else {
      this.fallbackLayoutSaver = new LayoutSaver(
        ({ userId, rows }) => this.decorService.saveDecor(userId, rows),
        callbacks.onSaved,
        callbacks.onFailed,
        callbacks.onIdle
      );
    }
  }

  private isSaverBusy(): boolean {
    return this.rootLayoutSaver
      ? this.rootLayoutSaver.isBusy
      : !!this.fallbackLayoutSaver?.isBusy;
  }

  private saveRowsToQueue(userId: number, rows: DecorInstance[]): void {
    if (this.rootLayoutSaver) {
      this.rootLayoutSaver.save(userId, rows);
    } else {
      this.fallbackLayoutSaver?.save(userId, rows);
    }
  }

  private getPendingSavedRows(userId: number): DecorInstance[] | null {
    return this.rootLayoutSaver
      ? this.rootLayoutSaver.latestPending(userId)
      : (this.fallbackLayoutSaver?.latestPending(userId) ?? null);
  }

  public handleLaunchMinigame(gameName: string): void {
    this.onMinigameOpened(gameName);
    this.backgroundMusicService.applyPreferences(false, 0);
    this.game?.scene.pause(this.activeSceneKey());
  }

  public handleMinigameClosed(result: MinigameResult): void {
    this.onMinigameClosed();
    this.syncBackgroundMusic();
    this.game?.scene.resume(this.activeSceneKey());

    void this.showMinigameExp(result.exp);
    this.story.finishChallenge(result.reachedTarget ?? false);
    if (this.placeToReturnTo && this.decorService.isRoomLoaded()) {
      this.returnToPlace();
    }
  }

  private async showMinigameExp(earned: Promise<number>): Promise<void> {
    try {
      const exp = await earned;
      if (exp > 0) this.showToast(`You earned ${exp} EXP!`, '⭐');
    } catch (error) {
      console.warn('Mini-game EXP was not saved:', error);
      this.showToast('Could not save your EXP. Please check your connection.');
    }
  }

  protected onMinigameOpened(gameName: string): void {
    this.activeMinigame = gameName;
    this.pressedArrowKeys.clear();
    this.currentJoystickDirection = null;
    this.currentJoystickIntensity = 0;
    this.getWorldScene()?.setJoystick(null, 0);
    this.story.cancel();
    this.cancelAnyDecorEdit();
  }

  protected onMinigameClosed(): void {
    this.activeMinigame = null;
    this.pressedArrowKeys.clear();
    this.currentJoystickDirection = null;
    this.currentJoystickIntensity = 0;
  }

  private cancelAnyDecorEdit(): void {
    if (this.decorEditor?.isDragging) {
      this.decorEditor.cancel();
      this.decorPress = null;
      this.isDraggingDecor = false;
      this.hideDragHint();
      this.updateToolboxPosition();
      window.dispatchEvent(new CustomEvent('decor-drag-cancel'));
    }
  }

  ngOnInit(): void {}

  ngAfterViewInit(): void {
    this.initialize();
  }

  ngOnDestroy(): void {
    this.stopWaitingToReturn();
    if (this.toastTimeout) clearTimeout(this.toastTimeout);
    this.toastTimeout = null;
    this.toastQueue.length = 0;
    this.clearStageBanner();
    // Up to date, rather than where the pet was when it last stopped
    if (this.isOutside) this.saveUserSettings();
    this.unsubscribeLayoutSaver?.();
    this.unsubscribeLayoutSaver = undefined;
    this.resetRoomLayout();
    this.disposeDecor();
    this.stopSnapshotRoaming();

    if (this.game) {
      this.game.destroy(true);
    }
    this.cancelArrowHide();
    this.playerLevelService.stopRealtimeLevelTracking();
    if (this.settingsSaveTimeout) {
      clearTimeout(this.settingsSaveTimeout);
      this.settingsSaveTimeout = null;
    }
    if (this.pendingSettingsSave) {
      const settingsToFlush = this.pendingSettingsSave;
      this.pendingSettingsSave = null;
      this.userSettingsService.saveSettings(settingsToFlush).subscribe();
    }
    if (this.activeRoomId) {
      this.roomMultiplayer.leaveRoom(this.activeRoomId);
    }
    if (this.roomSubs.length > 0) {
      this.roomMultiplayer.cleanupRoom(this.roomSubs);
    }
    if (this.localRestIcon) {
      this.localRestIcon.destroy();
      this.localRestIcon = null;
    }
    const localShadow = (this.dog as any)?.shadow;
    if (localShadow) {
      localShadow.destroy();
    }
  }

  /** Phones can close a page in the background without another word, so this saves first. */
  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    // A normal save, as the page is usually still there to renew the login if it has run out
    if (document.visibilityState === 'hidden') this.saveUserSettings(0);
  }

  /** Saves where the pet is right now, as the page closes or reloads. */
  @HostListener('window:pagehide')
  saveBeforeLeaving(): void {
    const settings = this.currentUserSettings();
    if (!settings) return;
    this.clearPendingSettingsSave();
    this.userSettingsService.saveSettingsOnUnload(settings);
  }

  @HostListener('document:click')
  onDocumentClick() {
    this.markLocalActivity();
  }

  @HostListener('window:mouseup')
  @HostListener('window:touchend')
  onGlobalPointerRelease(): void {
    this.suppressPanUntilRelease = false;
  }

  @HostListener('window:mousedown', ['$event'])
  onWindowClick(event: MouseEvent) {
    const target = event.target as HTMLElement;
    const clickedInsideChatControls = !!target.closest(
      'app-game-chat-controls'
    );
    const isButton = target.tagName === 'BUTTON';
    const clickedInsideGame = !!target.closest('#game-container');

    if (!clickedInsideChatControls && !isButton) {
      const activeElement = document.activeElement as HTMLElement | null;
      if (activeElement?.tagName === 'INPUT') {
        activeElement.blur();
      }
    }

    if (!clickedInsideChatControls && !isButton && !clickedInsideGame) {
      this.deselectDecor();
      this.hideKickToolbox();
    }
  }

  @HostListener('window:debug-toggled', ['$event'])
  onDebugToggled(event: Event): void {
    const { resetStoryId, jumpStoryId } =
      (
        event as CustomEvent<{
          resetStoryId?: string | null;
          jumpStoryId?: string;
        }>
      ).detail ?? {};
    this.story.cancel();
    if (resetStoryId) this.leaveResetWorld(resetStoryId);
    if (jumpStoryId) this.goToStoryWorld(jumpStoryId);
    // The rebuilt game puts the pet back here.
    this.saveUserSettings(0);
    this.resetRoomLayout();
    this.disposeDecor();
    if (this.game) {
      this.game.destroy(true);
    }
    // Nothing to save until the new ones are there
    this.scene = null;
    this.dog = null;
    setTimeout(() => this.initializeGame(), 300);
  }

  @HostListener('window:replay-tutorial')
  onReplayTutorialRequested(): void {
    const currentUserId =
      localStorage.getItem('id') || localStorage.getItem('userId');

    if (currentUserId) {
      localStorage.setItem('firstTimeTutorialPendingFor', currentUserId);
      localStorage.removeItem(`firstTimeTutorialCompleted:${currentUserId}`);
    }

    if (this.isGameLoading || this.isVisiting) {
      return;
    }

    this.requestTutorialStart();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (this.showTutorial) {
      this.updateTutorialSpotStyles();
    }
  }

  @HostListener('window:mpp-switch-view-home', ['$event'])
  onSwitchViewHome(event: Event): void {
    const customEvent = event as CustomEvent<{
      mode?: string;
      roomOwnerId?: string | number;
      roomOwnerUsername?: string;
    }>;

    const mode = customEvent.detail?.mode;
    const roomOwnerId = customEvent.detail?.roomOwnerId;

    if (mode !== 'viewMode' || roomOwnerId == null) {
      return;
    }

    const nextRoomOwnerId = String(roomOwnerId);
    const nextRoomOwnerUsername = customEvent.detail?.roomOwnerUsername || null;

    if (
      this.isHomeViewMode &&
      this.roomOwnerId === nextRoomOwnerId &&
      this.roomOwnerUsername === nextRoomOwnerUsername
    ) {
      return;
    }

    void this.rebuildSceneForHomeViewTarget(
      nextRoomOwnerId,
      nextRoomOwnerUsername
    );
  }

  public zoomIn(): void {
    if (this.isOutside) {
      this.stepWorldZoom(1);
      return;
    }
    this.currentZoom = this.petMovementService.zoomIn(this.currentZoom);
    this.applyZoom();
  }

  public zoomOut(): void {
    if (this.isOutside) {
      this.stepWorldZoom(-1);
      return;
    }
    this.currentZoom = this.petMovementService.zoomOut(this.currentZoom);
    this.applyZoom();
  }

  public toggleCameraLock(): void {
    this.isCameraLockedToPet = !this.isCameraLockedToPet;
    this.updateCameraFollow();
  }

  private updateCameraFollow(): void {
    if (this.isOutside) {
      this.getWorldScene()?.setCameraLocked(this.isCameraLockedToPet);
      return;
    }
    if (!this.scene) return;
    if (this.isCameraLockedToPet && this.dog) {
      this.scene.cameras.main.startFollow(this.dog, false, 0.08, 0.08);
    } else {
      this.scene.cameras.main.stopFollow();
    }
  }

  public moveStep(direction: string, immediate = false): void {
    if (
      this.isHomeViewMode ||
      this.isFloorTransitioning ||
      this.isOutside ||
      this.isWorldTransitioning ||
      this.activeMinigame
    ) {
      return;
    }
    if (!this.dog || !this.scene || this.isMoving) return;

    this.markLocalActivity();
    if (this.bedtime?.isBusy) {
      this.bedtime.wake(direction);
      return;
    }
    if (this.arrowsVisible) {
      this.resetArrowAutoHide();
    }

    let targetX = this.dog.x;
    let targetY = this.dog.y;

    let stepDist = 4.4;
    if (this.currentJoystickDirection && this.currentJoystickIntensity > 0) {
      stepDist = 4.4 * Math.max(0.3, this.currentJoystickIntensity);
    }
    const animSuffix = this.getMovementAnimationKey(direction);
    const animKey =
      this.resolvePetAnimationKey(this.dog, animSuffix) || animSuffix;

    switch (direction) {
      case 'up':
        targetY -= stepDist;
        break;
      case 'down':
        targetY += stepDist;
        break;
      case 'left':
        targetX -= stepDist;
        break;
      case 'right':
        targetX += stepDist;
        break;
      case 'up-left':
        targetX -= stepDist * DIAGONAL_X;
        targetY -= stepDist * DIAGONAL_Y;
        break;
      case 'up-right':
        targetX += stepDist * DIAGONAL_X;
        targetY -= stepDist * DIAGONAL_Y;
        break;
      case 'down-left':
        targetX -= stepDist * DIAGONAL_X;
        targetY += stepDist * DIAGONAL_Y;
        break;
      case 'down-right':
        targetX += stepDist * DIAGONAL_X;
        targetY += stepDist * DIAGONAL_Y;
        break;
    }

    const { x: fromX, y: fromY } = this.dog;
    const fromFoot = petFoot(fromX, fromY);
    const toFoot = petFoot(targetX, targetY);

    if (this.tryClimbStairs(fromFoot, toFoot)) {
      return;
    }

    if (this.tryExitHouse(fromFoot, toFoot, immediate)) {
      return;
    }

    if (
      this.bedtime &&
      !this.isDraggingDecor &&
      this.decorService.isRoomLoaded() &&
      this.bedtime.tryTuckIn(fromFoot, toFoot, immediate)
    ) {
      this.hideArrows();
      return;
    }

    const step = slideStep(fromFoot, toFoot, (start, end) => {
      const { x, y } = petAtFoot(end);
      return (
        this.isInsideFloor(x, y) &&
        !this.decorLayer?.isBlocked(start, end) &&
        !this.petMovementService.isCollidingWithRemotePets(
          x,
          y,
          this.remotePets
        )
      );
    });

    if (step) {
      ({ x: targetX, y: targetY } = petAtFoot(step));
      this.isMoving = true;

      if (
        !this.dog.anims.isPlaying ||
        this.dog.anims.currentAnim?.key !== animKey
      ) {
        this.dog.play(animKey);
      }

      this.scene.tweens.add({
        targets: this.dog,
        x: targetX,
        y: targetY,
        duration: 150,
        ease: 'Linear',
        onComplete: () => this.onMoveComplete()
      });

      const userId = localStorage.getItem('userId');
      if (this.activeRoomId && userId) {
        this.roomMultiplayer.syncPetPosition(
          this.activeRoomId,
          targetX,
          targetY,
          userId,
          this.currentFloor
        );
      }
    }
  }

  public handleJoystickUpdate(event: JoystickEvent): void {
    if (this.activeMinigame) return;
    if (this.isOutside) {
      this.currentJoystickDirection = event.direction;
      this.currentJoystickIntensity = event.intensity;
      this.getWorldScene()?.setJoystick(event.direction, event.intensity);
      return;
    }
    const justPushed = !this.currentJoystickDirection && !!event.direction;
    this.currentJoystickDirection = event.direction;
    this.currentJoystickIntensity = event.intensity;
    if (justPushed && this.bedtime?.isAsleep) {
      this.moveStep(event.direction!);
    }
  }

  private movePetToPoint(targetX: number, targetY: number): void {
    if (!this.dog || !this.scene || this.isFloorTransitioning) {
      return;
    }

    const startX = this.dog.x;
    const startY = this.dog.y;

    const wasMoving = this.isMoving;
    if (wasMoving) {
      this.cancelCurrentMovement();
    }

    const safeTarget = this.resolveSafeTouchTarget(
      startX,
      startY,
      targetX,
      targetY
    );
    const travelDistance = Phaser.Math.Distance.Between(
      startX,
      startY,
      safeTarget.x,
      safeTarget.y
    );

    if (travelDistance < 0.5) {
      if (wasMoving) {
        this.dog.play('idle');
        this.saveUserSettings();
      }
      return;
    }

    const deltaX = safeTarget.x - this.dog.x;
    const deltaY = safeTarget.y - this.dog.y;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    let direction = 'down';
    if (absX > absY) {
      direction = deltaX < 0 ? 'left' : 'right';
    } else {
      direction = deltaY < 0 ? 'up' : 'down';
    }

    this.markLocalActivity();
    this.isMoving = true;
    this.dog.play(this.getMovementAnimationKey(direction));

    const distance = Phaser.Math.Distance.Between(
      this.dog.x,
      this.dog.y,
      safeTarget.x,
      safeTarget.y
    );
    const duration = Math.max(180, distance * 45);

    const fastPhaseRatio = 0.88;
    const midX = this.dog.x + (safeTarget.x - this.dog.x) * fastPhaseRatio;
    const midY = this.dog.y + (safeTarget.y - this.dog.y) * fastPhaseRatio;
    const fastDuration = Math.max(120, Math.floor(duration * fastPhaseRatio));
    const settleDuration = Math.max(70, duration - fastDuration);

    this.scene.tweens.add({
      targets: this.dog,
      x: midX,
      y: midY,
      duration: fastDuration,
      ease: 'Linear',
      onComplete: () => {
        this.scene?.tweens.add({
          targets: this.dog,
          x: safeTarget.x,
          y: safeTarget.y,
          duration: settleDuration,
          ease: 'Sine.easeOut',
          onComplete: () => this.onMoveComplete()
        });
      }
    });
  }

  private resolveSafeTouchTarget(
    startX: number,
    startY: number,
    targetX: number,
    targetY: number
  ): { x: number; y: number } {
    if (!this.dog || !this.scene) {
      return { x: startX, y: startY };
    }

    const totalDistance = Phaser.Math.Distance.Between(
      startX,
      startY,
      targetX,
      targetY
    );

    if (totalDistance < 0.001) {
      return { x: startX, y: startY };
    }

    const sampleStep = 2;
    let lastSafeX = startX;
    let lastSafeY = startY;

    for (
      let distance = sampleStep;
      distance <= totalDistance;
      distance += sampleStep
    ) {
      const t = Math.min(1, distance / totalDistance);
      const sampleX = startX + (targetX - startX) * t;
      const sampleY = startY + (targetY - startY) * t;

      const blocked =
        !this.isInsideFloor(sampleX, sampleY) ||
        this.isBlockedByDecor(lastSafeX, lastSafeY, sampleX, sampleY) ||
        this.petMovementService.isCollidingWithRemotePets(
          sampleX,
          sampleY,
          this.remotePets
        );

      if (blocked) {
        break;
      }

      lastSafeX = sampleX;
      lastSafeY = sampleY;
    }

    return { x: lastSafeX, y: lastSafeY };
  }

  private cancelCurrentMovement(): void {
    if (!this.scene || !this.dog) {
      return;
    }

    this.scene.tweens.killTweensOf(this.dog);
    this.isMoving = false;
  }

  private getMovementAnimationKey(direction: string): string {
    switch (direction) {
      case 'down':
        return 'walk_down';
      case 'down-right':
        return 'walk_down_right';
      case 'right':
        return 'walk_right';
      case 'up-right':
        return 'walk_up_right';
      case 'up':
        return 'walk_up';
      case 'up-left':
        return 'walk_up_left';
      case 'left':
        return 'walk_left';
      case 'down-left':
        return 'walk_down_left';
      default:
        return 'idle';
    }
  }

  public talk(text: string): void {
    if (this.isHomeViewMode) return;
    if (!text || !this.dog || !this.scene) return;

    const userId = localStorage.getItem('userId');
    const username = localStorage.getItem('username') || 'You';

    if (!this.isOutside && this.activeRoomId && userId) {
      this.roomMultiplayer.sendChatMessage(
        this.activeRoomId,
        text,
        userId,
        username
      );
      this.roomMultiplayer.syncPetPosition(
        this.activeRoomId,
        this.dog.x,
        this.dog.y,
        userId,
        this.currentFloor
      );
    }

    // Outside, the bubble goes over the pet in the overworld (the house scene is asleep).
    const world = this.isOutside ? this.getWorldScene() : null;
    const worldPet = world?.getPet();
    if (world && worldPet) {
      this.chatService.renderChatBubble(
        text,
        worldPet,
        world.chatBubbles,
        world
      );
    } else {
      this.chatService.renderChatBubble(
        text,
        this.dog,
        this.chatBubbles,
        this.scene!
      );
    }

    this.markLocalActivity();
  }

  public onInputFocus(): void {
    this.setKeyboardEnabled(false);
  }

  public onInputBlur(): void {
    this.setKeyboardEnabled(true);
  }

  private setKeyboardEnabled(enabled: boolean): void {
    this.isTextInputFocused = !enabled;
    for (const scene of this.game?.scene?.scenes ?? []) {
      if (scene.input?.keyboard) {
        scene.input.keyboard.enabled = enabled;
      }
    }
  }

  public nextTutorialStep(): void {
    if (this.isTutorialLastStep) {
      this.completeTutorial();
      return;
    }

    this.tutorialStepIndex += 1;
    this.applyTutorialStepFocus();
  }

  public skipTutorial(): void {
    this.completeTutorial();
  }

  public getTutorialMessage(): string {
    const step = this.currentTutorialStep;
    if (!step) {
      return '';
    }

    return this.gameTutorialService.getStepMessage(
      step,
      this.isMobileViewport()
    );
  }

  @HostListener('window:decor-drag-move', ['$event'])
  public onDecorDragMove(event: Event): void {
    if (
      this.activeMinigame ||
      this.isFloorTransitioning ||
      this.isOutside ||
      this.isWorldTransitioning
    ) {
      return;
    }
    const { item, clientX, clientY } = this.dragDetail(event);
    if (!item || clientX === undefined || clientY === undefined) return;
    if (!this.decorEditor || !this.decorLayer || this.isVisiting) return;
    if (!this.decorService.isRoomLoaded()) return;

    if (!this.decorEditor.isDragging) {
      this.deselectDecor();
      const full =
        !this.decorManagerService.canAddMoreDecor(item, this.decorLayer.all) ||
        (item.id === FLOOR2_STAIRS_ID && this.isFloor2SetupPending);
      this.decorEditor.startNew(item, full);
    }

    const point = this.clientToWorld(clientX, clientY);
    const valid = this.decorEditor.moveTo(point);
    this.touchGhostIsValid = valid;
    this.touchDraggingItemSelf = point ? item : null;
    this.touchGhostX = clientX;
    this.touchGhostY = clientY;
    this.touchGhostCanDrop = !!point;
  }

  /** Also fires for cancelled drags (touchcancel, Esc, window blur). */
  @HostListener('window:decor-drag-end')
  public onDecorDragEnd(): void {
    if (this.decorEditor?.isMoving) return;
    this.decorEditor?.cancel();
    this.hideDragHint();
  }

  @HostListener('window:decor-touch-drop', ['$event'])
  public onTouchDrop(event: Event): void {
    if (
      this.activeMinigame ||
      this.isFloorTransitioning ||
      this.isOutside ||
      this.isWorldTransitioning
    ) {
      return;
    }
    const { item, clientX, clientY } = this.dragDetail(event);
    if (!item || clientX === undefined || clientY === undefined) return;

    if (!this.decorService.isRoomLoaded()) {
      this.showToast('Your room is still loading. Please wait a moment.');
      return;
    }
    if (!this.decorEditor || !this.decorLayer) return;

    // Snap to exactly where it was released, which may be past the last move event.
    this.onDecorDragMove(event);
    const dropped = this.decorEditor.drop();
    this.hideDragHint();
    if (!dropped?.resolved) return;

    if (
      !this.decorManagerService.canAddMoreDecor(item, this.decorLayer.all) ||
      (item.id === FLOOR2_STAIRS_ID && this.isFloor2SetupPending)
    ) {
      const limit = this.decorManagerService.getLimitForItem(item);
      this.showToast(
        item.category === 'wall'
          ? `Max ${limit} wall items allowed!`
          : `Max ${limit} ${item.name} allowed!`
      );
      return;
    }

    const { placement, valid } = dropped.resolved;
    if (!valid) return;

    if (item.id === FLOOR2_STAIRS_ID) {
      if (this.currentFloor !== 1) return;
      this.promptFloor2Room(item, placement);
      return;
    }

    this.addDecor(item, placement);
  }

  @HostListener('window:keydown', ['$event'])
  public onDecorKey(event: KeyboardEvent): void {
    if (
      this.activeMinigame ||
      this.isFloorTransitioning ||
      this.isOutside ||
      this.isWorldTransitioning ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      this.isVisiting
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target?.closest?.('input, textarea, select, [contenteditable="true"]')
    ) {
      return;
    }
    const editor = this.decorEditor;
    if (!editor) return;

    if (event.key === 'Escape') {
      if (editor.isMoving) {
        this.suppressPanUntilRelease = true;
        this.cancelDecorMove();
      } else if (editor.isDragging) {
        editor.cancel();
        this.decorPress = null;
        this.isDraggingDecor = false;
        this.hideDragHint();
        window.dispatchEvent(new CustomEvent('decor-drag-cancel'));
      } else {
        this.deselectDecor();
      }
    } else if ((event.key === 'r' || event.key === 'R') && !event.repeat) {
      if (editor.isDragging) this.touchGhostIsValid = editor.rotateDrag();
      else if (editor.selected) this.toggleRotation();
    }
  }

  private dragDetail(event: Event): {
    item?: DecorItem;
    clientX?: number;
    clientY?: number;
  } {
    return (event as CustomEvent).detail ?? {};
  }

  private hideDragHint(): void {
    this.touchDraggingItemSelf = null;
    this.touchGhostX = 0;
    this.touchGhostY = 0;
    this.touchGhostCanDrop = false;
    this.touchGhostIsValid = true;
  }

  /** A screen point in world coordinates, or null when it isn't over the game. */
  private clientToWorld(
    clientX: number,
    clientY: number
  ): { x: number; y: number } | null {
    if (!this.scene) return null;
    if (
      !document.elementFromPoint(clientX, clientY)?.closest('#game-container')
    ) {
      return null;
    }
    const canvas = this.scene.game.canvas;
    const rect = canvas.getBoundingClientRect();
    const camera = this.scene.cameras.main;
    const world = camera.getWorldPoint(
      ((clientX - rect.left) / rect.width) * canvas.width,
      ((clientY - rect.top) / rect.height) * canvas.height
    );
    return { x: world.x, y: world.y };
  }

  /** Accepts a grid `Placement` (or legacy `(x, y)` coordinates in unit tests). */
  private promptFloor2Room(
    item: DecorItem,
    placementOrX: Placement | number,
    maybeY?: number
  ): void {
    if (this.isFloor2SetupPending) return;
    this.isFloor2SetupPending = true;

    const placement: Placement =
      typeof placementOrX === 'number'
        ? {
            decorId: item.id,
            rotation: 'SE',
            ...snap(item.id, 'SE', toGrid(placementOrX, maybeY ?? 1000))
          }
        : placementOrX;

    this.ngZone.run(() => {
      this.dialog
        .open(Floor2RoomDialogComponent, {
          width: 'min(720px, 92vw)',
          maxWidth: '92vw'
        })
        .afterClosed()
        .subscribe((roomKey?: RoomKey) => {
          if (roomKey) {
            void this.placeStairs(item, placement, roomKey);
          } else {
            this.isFloor2SetupPending = false;
          }
        });
    });
  }

  private async placeStairs(
    item: DecorItem,
    placement: Placement,
    roomKey: RoomKey
  ): Promise<void> {
    const scene = this.scene;
    const petId = this.currentPet?.petId;
    if (!scene || !petId) {
      this.isFloor2SetupPending = false;
      return;
    }

    try {
      const pet = await this.petService.setFloor2Room(petId, roomKey);
      await this.gameScene.ensureRoomTexture(scene, roomKey);
      this.currentPet = pet;
      this.petStreamService.currentPetStream.next(pet);
      this.floor2RoomKey = roomKey;
    } catch (err) {
      console.error('Failed to set up Floor 2:', err);
      this.showToast('Unable to set up Floor 2. Please try again.');
      this.isFloor2SetupPending = false;
      return;
    }

    if (this.scene !== scene) {
      this.isFloor2SetupPending = false;
      return;
    }

    this.isFloor2SetupPending = false;
    this.addDecor(item, placement);
  }

  private getRoomKeyForFloor(floor: number): RoomKey {
    return floor === 2 && this.floor2RoomKey
      ? this.floor2RoomKey
      : this.selectedRoomKey;
  }

  private findStairsPlacement(): Placement | null {
    if (this.decorLayer) {
      const activeStairs = this.decorLayer.all.find(
        entry => entry.item.id === FLOOR2_STAIRS_ID
      );
      if (activeStairs) return activeStairs.placement;
    }
    return (
      this.floorLayouts[1].placements.find(
        p => p.decorId === FLOOR2_STAIRS_ID
      ) ?? null
    );
  }

  private hasDecorAboveGroundFloor(): boolean {
    if (this.currentFloor === 2 && this.decorLayer) {
      return this.decorLayer.all.some(
        entry => entry.item.id !== FLOOR2_STAIRS_ID && !entry.stairwell
      );
    }
    return this.floorLayouts[2].placements.some(
      p => p.decorId !== FLOOR2_STAIRS_ID
    );
  }

  private updateStairsArmed(): void {
    if (this.isHomeViewMode || this.isFloorTransitioning || !this.dog) {
      return;
    }

    const stairs = this.findStairsPlacement();
    if (!stairs || this.isDraggingDecor) {
      this.isStairsArmed = false;
      return;
    }

    if (
      !isNearStairsEntry(
        stairs,
        this.currentFloor,
        petFoot(this.dog.x, this.dog.y),
        STAIRS_REARM_CELLS
      )
    ) {
      this.isStairsArmed = true;
    }
  }

  private tryClimbStairs(
    fromFoot: { u: number; v: number },
    toFoot: { u: number; v: number }
  ): boolean {
    const stairs = this.findStairsPlacement();
    if (!stairs || !this.decorLayer) return false;

    const placements = this.decorLayer.all.map(entry => entry.placement);
    if (
      !stairsWalkedInto(stairs, this.currentFloor, placements, fromFoot, toFoot)
    ) {
      return false;
    }

    if (!this.isStairsArmed) {
      return false;
    }

    void this.changeFloor(this.currentFloor === 1 ? 2 : 1);
    return true;
  }

  private async changeFloor(floor: 1 | 2): Promise<void> {
    const scene = this.scene;
    if (!scene || this.isFloorTransitioning) return;

    this.isFloorTransitioning = true;
    this.isStairsArmed = false;

    try {
      if (floor === 2 && !this.floor2RoomKey) {
        await this.loadRoomOwnerSelectionContext();
        if (!this.floor2RoomKey) {
          throw new Error('Floor 2 has no room');
        }
      }
      await this.gameScene.ensureRoomTexture(
        scene,
        this.getRoomKeyForFloor(floor)
      );
    } catch (err) {
      console.error('Failed to change floor:', err);
      this.showToast('Unable to change floor right now.');
      this.finishFloorTransition();
      return;
    }

    if (this.scene !== scene) {
      this.finishFloorTransition();
      return;
    }

    this.deselectDecor();

    const camera = scene.cameras.main;
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      const nextFloor: 1 | 2 = this.isGroundFloorForced ? 1 : floor;
      this.isGroundFloorForced = false;
      this.applyFloor(nextFloor);
      this.movePetToStairsArrival(nextFloor);
      camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () =>
        this.finishFloorTransition()
      );
      camera.fadeIn(FLOOR_FADE_MS);
    });
    camera.fadeOut(FLOOR_FADE_MS);
  }

  private finishFloorTransition(): void {
    this.isFloorTransitioning = false;
    if (this.isGroundFloorForced) {
      this.isGroundFloorForced = false;
      this.returnToGroundFloor();
    }
  }

  private returnToGroundFloor(): void {
    if (this.isFloorTransitioning) {
      this.isGroundFloorForced = true;
    } else if (this.currentFloor === 2) {
      void this.changeFloor(1);
    }
  }

  private movePetToStairsArrival(floor: 1 | 2): void {
    const stairs = this.findStairsPlacement();
    if (!stairs || !this.dog || !this.scene) return;

    const arrivalSpot = stairsEntryPoint(stairs, floor);
    const { x, y } = petAtFoot(arrivalSpot);
    if (!this.isInsideFloor(x, y)) return;

    this.cancelCurrentMovement();
    this.dog.setPosition(x, y);
    this.syncPetShadow(this.dog);
    const idleAnim = this.resolvePetAnimationKey(this.dog, 'idle') || 'idle';
    this.dog.play(idleAnim);
    this.scene.cameras.main.centerOn(x, y);
  }

  private applyFloor(floor: 1 | 2): void {
    if (!this.scene) return;

    // Persist any edits on the current floor in memory before swapping the active layer.
    this.syncActiveLayerToFloorLayouts();

    this.currentFloor = floor;
    this.decorService.currentFloor.set(floor);
    this.gameScene.setRoomTexture(this.scene, this.getRoomKeyForFloor(floor));
    this.doormat?.setVisible(floor === 1);

    this.renderFloorIntoLayer(floor);

    this.remotePets.forEach((_, userId) =>
      this.applyRemotePetVisibility(userId)
    );

    this.broadcastPetPosition();
    if (!this.isVisiting) {
      this.saveUserSettings();
    }
  }

  private applyRemotePetVisibility(userId: string): void {
    const remotePet = this.remotePets.get(userId);
    if (!remotePet) return;

    const isVisible =
      (this.remotePetFloors.get(userId) ?? 1) === this.currentFloor;

    remotePet.setVisible(isVisible);
    (remotePet as any).shadow?.setVisible(isVisible);
    const hoverText = (remotePet as any).hoverText;
    hoverText?.setVisible(isVisible);
    if (!isVisible) {
      hoverText?.setAlpha?.(0);
    }
    this.remoteRestIcons.get(userId)?.setVisible(isVisible);
    this.remoteChatBubbles
      .get(userId)
      ?.forEach(bubble => bubble.setVisible(isVisible));

    if (!isVisible && this.selectedVisitor === userId) {
      this.hideKickToolbox();
    }
  }

  public stopMove(): void {}

  // ----- The overworld: out through the doormat, back in through the front door -----

  /** The Phaser scene that's currently showing: the house or the overworld. */
  protected activeSceneKey(): string {
    return this.isOutside ? WORLD_SCENE_KEY : HOUSE_SCENE_KEY;
  }

  private getWorldScene(): WorldScene | null {
    return (this.game?.scene.getScene(WORLD_SCENE_KEY) as WorldScene) ?? null;
  }

  private bindWorldSceneEvents(): void {
    const world = this.getWorldScene();
    if (!world || this.boundWorldScene === world) return;
    this.boundWorldScene = world;
    world.events.on(WORLD_EVENTS.EnterHouse, () =>
      this.ngZone.run(() => this.enterHouse())
    );
    // Only updates private state, so there's no need to go through Angular's zone.
    world.events.on(WORLD_EVENTS.Moved, (event: WorldMovedEvent) =>
      this.onWorldMoved(event)
    );
    world.events.on(WORLD_EVENTS.ZoomChanged, (zoom: number) => {
      this.worldZoomLevel = Phaser.Math.Clamp(
        zoom,
        WORLD_MIN_ZOOM,
        WORLD_MAX_ZOOM
      );
    });
    world.events.on(WORLD_EVENTS.TalkRequested, ({ npcId }: { npcId: string }) =>
      this.ngZone.run(() => {
        if (!this.isWorldTransitioning) this.story.talk(npcId);
      })
    );
    world.events.on(
      WORLD_EVENTS.TileEntered,
      ({ tile, ground }: WorldTileEvent) =>
        this.ngZone.run(() => this.story.search(tile, ground))
    );
    world.events.on(WORLD_EVENTS.Ready, () =>
      this.ngZone.run(() => {
        // It was asked for during a cutscene, which nothing interrupts.
        if (this.pendingTutorialStart) this.requestTutorialStart();
      })
    );
    world.events.on(WORLD_EVENTS.ExitReached, () =>
      this.ngZone.run(() => {
        if (this.story.reachExit()) this.leaveExit();
      })
    );
    world.events.on(
      WORLD_EVENTS.TravelRequested,
      ({ worldId }: { worldId: string }) =>
        this.ngZone.run(() => {
          const next = findWorld(worldId);
          if (next) this.travelTo(next);
        })
    );
    world.events.on(
      WORLD_EVENTS.StepReached,
      ({ stepId }: { stepId: string }) =>
        this.ngZone.run(() => this.story.reachStep(stepId))
    );
    world.events.on(
      WORLD_EVENTS.ToastRequested,
      ({ message, icon }: { message: string; icon: string }) =>
        this.ngZone.run(() => this.showToast(message, icon))
    );
    world.events.on(WORLD_EVENTS.TransitionStarted, () =>
      this.ngZone.run(() => this.backgroundMusicService.playTransitionJingle())
    );
    // The world may start while a chat box has focus; its arrow keys must stay off then too.
    world.events.on(Phaser.Scenes.Events.CREATE, () => {
      if (world.input?.keyboard) {
        world.input.keyboard.enabled = !this.isTextInputFocused;
      }
      // After a reload, the loading screen stays up until the pet is back outside.
      if (this.isGameLoading) {
        this.ngZone.run(() => (this.isGameLoading = false));
      }
    });
  }

  private worldZoom(): number {
    return this.worldZoomLevel ?? WORLD_DEFAULT_ZOOM;
  }

  private stepWorldZoom(direction: 1 | -1): void {
    this.worldZoomLevel = Phaser.Math.Clamp(
      this.worldZoom() + direction * WORLD_ZOOM_STEP,
      WORLD_MIN_ZOOM,
      WORLD_MAX_ZOOM
    );
    this.getWorldScene()?.setCameraZoom(this.worldZoomLevel);
  }

  private hasMultiplayerPetsInHouse(): boolean {
    return !this.isHomeViewMode && this.remotePets.size > 0;
  }

  private clearHouseChatBubbles(): void {
    this.chatBubbles.forEach(bubble => bubble.destroy());
    this.chatBubbles = [];
    this.remoteChatBubbles.forEach(bubbles => {
      bubbles.forEach(bubble => bubble.destroy());
      bubbles.length = 0;
    });
  }

  private tryExitHouse(
    fromFoot: { u: number; v: number },
    toFoot: { u: number; v: number },
    immediate = false
  ): boolean {
    if (
      this.currentFloor !== 1 ||
      this.isHomeViewMode ||
      this.isDraggingDecor ||
      this.showTutorial ||
      !exitWalkedInto(fromFoot, toFoot)
    ) {
      this.isExitBlockedUntilRelease = false;
      return false;
    }
    if (this.hasMultiplayerPetsInHouse() || this.isVisiting) {
      if (immediate || !this.isExitBlockedUntilRelease) {
        this.isExitBlockedUntilRelease = true;
        this.showToast(
          this.hasMultiplayerPetsInHouse()
            ? 'Meadow unavailable while hosting.'
            : 'Meadow unavailable while visiting.'
        );
      }
      return true;
    }
    this.isExitBlockedUntilRelease = false;
    this.goOutside(HOME_WORLD, null);
    return true;
  }

  /**
   * Leaves the house for a world. `spawn` is a saved position in it, or null for its way in (the
   * front door, in the home world). The house scene sleeps (keeping its state) while the pet is outside.
   */
  private goOutside(
    world: WorldDefinition,
    spawn: { x: number; y: number } | null,
    fade = true
  ): void {
    const game = this.game;
    const scene = this.scene;
    if (
      !game ||
      !scene ||
      this.isOutside ||
      this.isWorldTransitioning ||
      this.activeMinigame
    ) {
      return;
    }
    if (this.isVisiting || this.hasMultiplayerPetsInHouse()) {
      if (this.hasMultiplayerPetsInHouse()) {
        this.showToast('Meadow unavailable while hosting.');
      } else {
        this.showToast('Meadow unavailable while visiting.');
      }
      return;
    }

    this.isWorldTransitioning = true;
    this.cancelCurrentMovement();
    this.cancelAnyDecorEdit();
    this.deselectDecor();
    this.sidePanels?.collapseDecorIfExpanded();
    this.hideArrows();
    this.bindWorldSceneEvents();

    const leave = () => {
      if (this.scene !== scene || this.game !== game) {
        this.isWorldTransitioning = false;
        return;
      }
      if (
        this.isVisiting ||
        this.hasMultiplayerPetsInHouse() ||
        this.pendingTutorialStart
      ) {
        const shouldStartTutorial = this.pendingTutorialStart;
        this.pendingTutorialStart = false;
        this.isWorldTransitioning = false;
        // Staying in, so the pet isn't on its way back to anywhere any more.
        if (!shouldStartTutorial) this.placeToReturnTo = null;
        if (fade) {
          scene.cameras.main.fadeIn(FLOOR_FADE_MS);
        }
        if (shouldStartTutorial) {
          this.beginTutorial();
        } else if (this.hasMultiplayerPetsInHouse()) {
          this.showToast('Meadow unavailable while hosting.');
        }
        return;
      }
      // Friends in the room see the pet parked on the mat until it comes back in.
      this.placePetAtDoormat();
      this.broadcastPetPosition();
      this.clearHouseChatBubbles();

      this.isOutside = true;
      this.pressedArrowKeys.clear();
      game.scene.sleep(HOUSE_SCENE_KEY);
      this.startWorld(world, spawn);
    };

    if (!fade) {
      leave();
      return;
    }
    const camera = scene.cameras.main;
    camera.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, leave);
    camera.fadeOut(FLOOR_FADE_MS);
  }

  /** Shows a world with the pet in it: at `spawn`, or the world's way in if that's null. */
  private startWorld(
    world: WorldDefinition,
    spawn: { x: number; y: number } | null
  ): void {
    this.story.enter(world);
    this.currentWorld = world;
    this.placeToReturnTo = null;
    // Saved right away, in case the page is reloaded before the pet moves.
    this.worldPosition = spawn ?? entryPosition(world);
    const data: WorldSceneData = {
      world,
      houseRoomKey: this.selectedRoomKey,
      petTextureKey: this.selectedPetAssetKey,
      spawn,
      zoom: this.worldZoom(),
      minZoom: WORLD_MIN_ZOOM,
      maxZoom: WORLD_MAX_ZOOM,
      cameraLocked: this.isCameraLockedToPet,
      story: this.story.view(),
      renderBubble: (worldScene, text, anchor, bubbles) =>
        this.chatService.renderChatBubble(text, anchor, bubbles, worldScene),
      fadeMs: FLOOR_FADE_MS,
      joystick: {
        direction: this.currentJoystickDirection,
        intensity: this.currentJoystickIntensity
      }
    };
    this.game.scene.start(WORLD_SCENE_KEY, data);
    this.isWorldTransitioning = false;
    this.showStageBanner(world);
    this.syncBackgroundMusic();
    this.saveUserSettings();
  }

  private showStageBanner(world: WorldDefinition): void {
    this.clearStageBanner();
    if (!world.banner) return;
    this.stageBanner = {
      id: ++this.stageBannerSeq,
      stage: world.banner.stage,
      title: world.banner.title
    };
    this.stageBannerTimeout = setTimeout(() => {
      this.stageBanner = null;
      this.stageBannerTimeout = null;
    }, STAGE_BANNER_MS);
  }

  private clearStageBanner(): void {
    if (this.stageBannerTimeout) {
      clearTimeout(this.stageBannerTimeout);
      this.stageBannerTimeout = null;
    }
    this.stageBanner = null;
  }

  /** From one world straight to another, arriving where the way from this one comes in. */
  private travelTo(world: WorldDefinition): void {
    const game = this.game;
    const scene = this.getWorldScene();
    if (!game || !scene || !this.isOutside || this.isWorldTransitioning) return;
    const arrival = world.arrivals?.[this.currentWorld.id];
    this.isWorldTransitioning = true;
    scene.freeze();
    scene.fadeOutThen(FLOOR_FADE_MS, () => {
      if (this.game !== game) {
        this.isWorldTransitioning = false;
        return;
      }
      this.startWorld(world, arrival ? entryPosition({ entry: arrival }) : null);
    });
  }

  /** From the card at a world's exit: on to the next world, or back if there isn't one yet. */
  public leaveExit(): void {
    const next = this.story.nextWorldId();
    this.story.closeExitCard();
    const world = next ? findWorld(next) : null;
    if (world) {
      this.travelTo(world);
    } else {
      this.getWorldScene()?.returnFromExit(FLOOR_FADE_MS);
    }
  }

  /** Back inside from the overworld, standing on the doormat. */
  public enterHouse(): void {
    const game = this.game;
    const house = this.scene;
    // A minigame pauses the world; going in now would wake the house under the minigame.
    if (
      !game ||
      !house ||
      !this.isOutside ||
      this.isWorldTransitioning ||
      this.activeMinigame
    ) {
      return;
    }
    const world = this.getWorldScene();
    if (world?.isInCutscene) return;
    this.story.cancel();
    this.isWorldTransitioning = true;

    const comeIn = () => {
      if (this.game !== game || this.scene !== house) {
        this.isWorldTransitioning = false;
        return;
      }
      this.worldPosition = world?.getPetPosition() ?? this.worldPosition;
      game.scene.stop(WORLD_SCENE_KEY);
      game.scene.wake(HOUSE_SCENE_KEY);
      this.isOutside = false;
      this.clearStageBanner();
      this.syncBackgroundMusic();
      // Key-ups that happened while the house slept were never seen.
      this.pressedArrowKeys.clear();
      this.placePetAtDoormat();
      // The camera lock may have been toggled outside; the house camera catches up now.
      this.updateCameraFollow();
      this.broadcastPetPosition();
      this.saveUserSettings();

      if (this.pendingTutorialStart) {
        this.pendingTutorialStart = false;
        this.beginTutorial();
      }

      const camera = house.cameras.main;
      camera.once(Phaser.Cameras.Scene2D.Events.FADE_IN_COMPLETE, () => {
        this.isWorldTransitioning = false;
      });
      camera.fadeIn(FLOOR_FADE_MS);
    };

    if (!world?.sys.isActive()) {
      comeIn();
      return;
    }
    world.freeze();
    world.fadeOutThen(FLOOR_FADE_MS, comeIn);
  }

  private onWorldMoved(event: WorldMovedEvent): void {
    this.worldPosition = { x: event.x, y: event.y };
    this.markLocalActivity();
    if (event.stopped) {
      this.saveUserSettings();
    }
  }

  private placePetAtDoormat(): void {
    if (!this.dog || !this.scene) return;
    const { x, y } = petAtFoot(doormatArrival());
    this.cancelCurrentMovement();
    this.dog.setPosition(x, y);
    this.movePetOutOfDecor(this.dog);
    this.syncPetShadow(this.dog);
    const idleAnim = this.resolvePetAnimationKey(this.dog, 'idle') || 'idle';
    this.dog.play(idleAnim);
    this.scene.cameras.main.centerOn(this.dog.x, this.dog.y);
  }

  /** The fixed doormat on the ground floor's front-left edge that leads outside. */
  private drawDoormat(scene: Phaser.Scene): void {
    this.doormat?.destroy();
    const corners = doormatCorners().map(toWorld);
    const centre = {
      x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length,
      y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length
    };
    const inset = (scale: number) =>
      corners.map(p => ({
        x: centre.x + (p.x - centre.x) * scale,
        y: centre.y + (p.y - centre.y) * scale
      }));

    const mat = scene.add.graphics().setDepth(DEPTH.ROOM + 0.5);
    mat.fillStyle(0x5c3a22, 1);
    mat.fillPoints(corners, true);
    mat.fillStyle(0x9c6b43, 1);
    mat.fillPoints(inset(0.8), true);
    mat.lineStyle(0.6, 0x5c3a22, 0.8);
    mat.strokePoints(inset(0.5), true);
    mat.setVisible(this.currentFloor === 1);
    this.doormat = mat;
  }

  public returnHome(): void {
    this.isGameLoading = true;
    this.stopSnapshotRoaming();
    sessionStorage.removeItem(this.gameRouteContextStorageKey);
    this.router.navigate(['/game']);
  }

  /**
   * Shows a message for a few seconds. Messages that come while one is up wait their turn, so a
   * quick run of them (like lighting the lighthouse) can all be read.
   */
  public showToast(message: string, icon = '⚠️'): void {
    const isWaiting =
      this.toastMessage === message ||
      this.toastQueue.some(queued => queued.message === message);
    if (isWaiting) return;
    this.toastQueue.push({ message, icon });
    if (this.toastQueue.length > MAX_QUEUED_TOASTS) this.toastQueue.shift();
    if (!this.toastTimeout) this.showNextToast();
  }

  private showNextToast(): void {
    const next = this.toastQueue.shift();
    if (!next) {
      this.toastMessage = null;
      this.toastTimeout = null;
      return;
    }
    this.toastMessage = next.message;
    this.toastIcon = next.icon;
    this.toastTimeout = setTimeout(() => this.showNextToast(), TOAST_MS);
  }

  public getExpForNextLevel(): number {
    return this.playerLevelService.getExpForNextLevel(this.currentPlayerLevel);
  }

  public getCurrentLevelExp(): number {
    return this.playerLevelService.getCurrentLevelExp(
      this.currentPlayerLevel,
      this.currentPlayerExp
    );
  }

  public getExpProgressPercent(): number {
    return this.playerLevelService.getExpProgressPercent(
      this.currentPlayerLevel,
      this.currentPlayerExp
    );
  }

  public openKickToolbox(
    scene: Phaser.Scene,
    userId: string,
    visitorName: string,
    sprite: Phaser.GameObjects.Sprite
  ): void {
    this.selectedVisitor = userId;
    if (!this.kickToolbox) {
      const kickText = scene.add
        .text(0, 0, 'Kick out', {
          fontFamily: "'Nunito', 'Trebuchet MS', sans-serif",
          fontStyle: '700',
          fontSize: '32px',
          color: '#ffffff',
          backgroundColor: '#ef4444',
          padding: { x: 8, y: 4 }
        })
        .setOrigin(0.5);

      this.kickToolbox = scene.add.container(0, 0, [kickText]);
      this.kickToolbox.setDepth(30);
      this.kickToolbox.setScale(0.25);

      kickText.setInteractive({ useHandCursor: true });
      kickText.on(
        'pointerdown',
        (pointer: Phaser.Input.Pointer, lx: any, ly: any, event: any) => {
          if (event) event.stopPropagation();
          this.kickSelectedVisitor();
        }
      );
    }

    this.kickToolbox.setVisible(true);
    this.updateKickToolboxPosition();
  }

  private kickSelectedVisitor(): void {
    if (!this.selectedVisitor || !this.activeRoomId) return;

    this.roomMultiplayer.kickUserFromRoom(
      this.activeRoomId,
      this.selectedVisitor,
      () => {
        this.currentlyKickingUserId = this.selectedVisitor;
        this.removeRemotePet(this.selectedVisitor!);
        setTimeout(() => {
          if (this.currentlyKickingUserId === this.selectedVisitor)
            this.currentlyKickingUserId = null;
        }, 1000);
      }
    );
  }

  private updateKickToolboxPosition(): void {
    if (this.selectedVisitor && this.kickToolbox) {
      const remotePet = this.remotePets.get(this.selectedVisitor);
      if (remotePet) {
        this.kickToolbox.setPosition(remotePet.x, remotePet.y - 25);
      } else {
        this.hideKickToolbox();
      }
    }
  }

  private hideKickToolbox(): void {
    if (this.kickToolbox) {
      this.kickToolbox.setVisible(false);
    }
    this.selectedVisitor = null;
  }

  private removeRemotePet(userId: string): void {
    if (this.selectedVisitor === userId) {
      this.hideKickToolbox();
    }
    const remotePet = this.remotePets.get(userId);
    if (remotePet) {
      const shadow = (remotePet as any).shadow;
      if (shadow) shadow.destroy();
      const hoverText = (remotePet as any).hoverText;
      if (hoverText) hoverText.destroy();
      remotePet.destroy();
      this.remotePets.delete(userId);
    }
    this.remotePetFloors.delete(userId);
    const restIcon = this.remoteRestIcons.get(userId);
    if (restIcon) {
      restIcon.destroy();
      this.remoteRestIcons.delete(userId);
    }
    const bubbles = this.remoteChatBubbles.get(userId);
    if (bubbles) {
      bubbles.forEach(b => b.destroy());
      this.remoteChatBubbles.delete(userId);
    }
  }

  private updateRemoteRestIcon(userId: string, isOnline: boolean): void {
    const existing = this.remoteRestIcons.get(userId);

    if (this.isHomeViewMode && this.roomOwnerId === userId) {
      if (existing) {
        existing.destroy();
        this.remoteRestIcons.delete(userId);
      }
      return;
    }

    if (isOnline) {
      if (existing) {
        existing.destroy();
        this.remoteRestIcons.delete(userId);
      }
      return;
    }

    const remotePet = this.remotePets.get(userId);
    if (!remotePet || !this.scene) {
      return;
    }

    if (existing && existing.active) {
      return;
    }

    const icon = createSleepCloud(
      this.scene,
      remotePet.x + this.restIconOffsetX,
      remotePet.y - this.restIconOffsetY + sleepCloudBob(this.scene)
    );
    this.remoteRestIcons.set(userId, icon);
    this.applyRemotePetVisibility(userId);
  }

  private async initialize(): Promise<void> {
    this.resetRoomLayout();
    const { isHomeViewMode, roomOwnerId, roomOwnerUsername } =
      this.resolveRouteContext();
    this.isHomeViewMode = isHomeViewMode;
    this.roomOwnerId = roomOwnerId;
    this.roomOwnerUsername = roomOwnerUsername;
    const myId = localStorage.getItem('userId');
    this.activeRoomId = this.isHomeViewMode ? null : this.roomOwnerId || myId;

    if (!this.isHomeViewMode) {
      if (!(await this.getPetDetails())) {
        return;
      }

      await this.loadSelectionContext();
    } else {
      await this.loadRoomOwnerSelectionContext();
    }

    if (myId) {
      try {
        const s = await this.userSettingsService
          .getSettings(parseInt(myId))
          .toPromise();
        if (s) {
          this.settings = s;
          this.currentZoom = Math.max(
            s.zoomLevel ?? this.defaultZoomLevel,
            this.defaultZoomLevel
          );
          this.friendService.isCollapsed.set(
            s.neighborhoodPanelCollapsed ?? false
          );
        }
      } catch (e) {
        console.warn('Settings load failed:', e);
      }

      void this.progressService.load(parseInt(myId, 10));

      try {
        const levelData =
          await this.playerLevelService.ensureInitialLevelLoaded(myId);
        this.currentPlayerLevel = levelData.level;
        this.currentPlayerExp = levelData.exp;
        this.decorService.userLevel.set(this.currentPlayerLevel);

        this.playerLevelService.startRealtimeLevelTracking(myId, {
          onLeveledUp: (_newLevel, totalExp) => {
            this.currentPlayerLevel =
              this.playerLevelService.calculateLevelFromExpPublic(totalExp);
            this.currentPlayerExp = totalExp;
            this.decorService.userLevel.set(this.currentPlayerLevel);
            if (this.dog && this.scene) {
              this.playerLevelService.playLeveledUpAnimation(
                this.scene,
                this.dog,
                this.currentPlayerLevel
              );
            }
          },
          onExperienceUpdated: totalExp => {
            this.currentPlayerExp = totalExp;
            this.currentPlayerLevel =
              this.playerLevelService.calculateLevelFromExpPublic(totalExp);
            this.decorService.userLevel.set(this.currentPlayerLevel);
          }
        });
      } catch (e) {
        console.warn('Player level load failed:', e);
      }

      this.markLocalActivity();
    }

    setTimeout(() => this.initializeGame(), 100);
  }

  private resolveRouteContext(): {
    isHomeViewMode: boolean;
    roomOwnerId: string | null;
    roomOwnerUsername: string | null;
  } {
    const urlWithoutQuery = this.router.url.split('?')[0] ?? '';
    const isViewModeRoute = urlWithoutQuery.endsWith('/game/viewMode');
    const isVisitModeRoute = urlWithoutQuery.endsWith('/game/visitMode');

    if (!isViewModeRoute && !isVisitModeRoute) {
      const legacyIsViewMode = this.route.snapshot.url.some(
        segment => segment.path === 'view'
      );
      const legacyOwnerId = this.route.snapshot.paramMap.get('roomOwnerId');
      return {
        isHomeViewMode: legacyIsViewMode,
        roomOwnerId: legacyOwnerId,
        roomOwnerUsername: null
      };
    }

    const mode = isViewModeRoute ? 'viewMode' : 'visitMode';
    const state = history.state as
      | {
          roomOwnerId?: string | number;
          roomOwnerUsername?: string;
          mode?: string;
        }
      | undefined;

    if (
      state?.roomOwnerId != null &&
      (state.mode === mode || typeof state.mode === 'undefined')
    ) {
      return {
        isHomeViewMode: isViewModeRoute,
        roomOwnerId: String(state.roomOwnerId),
        roomOwnerUsername: state.roomOwnerUsername || null
      };
    }

    const rawStored = sessionStorage.getItem(this.gameRouteContextStorageKey);
    if (rawStored) {
      try {
        const stored = JSON.parse(rawStored) as {
          mode?: string;
          roomOwnerId?: string | number;
          roomOwnerUsername?: string;
        };

        if (stored.mode === mode && stored.roomOwnerId != null) {
          return {
            isHomeViewMode: isViewModeRoute,
            roomOwnerId: String(stored.roomOwnerId),
            roomOwnerUsername: stored.roomOwnerUsername || null
          };
        }
      } catch {
        // Ignore invalid storage payload and fall through.
      }
    }

    return {
      isHomeViewMode: isViewModeRoute,
      roomOwnerId: null,
      roomOwnerUsername: null
    };
  }

  private async loadRoomOwnerSelectionContext(): Promise<void> {
    if (!this.roomOwnerId) {
      return;
    }

    try {
      const roomOwnerPet = await this.petService.getUserPet(this.roomOwnerId);
      if (roomOwnerPet) {
        this.selectedRoomKey = this.resolveRoomKey(roomOwnerPet);
        this.floor2RoomKey = this.resolveFloor2RoomKey(roomOwnerPet);
      }
    } catch (error) {
      console.warn('Failed to load room selection for host:', error);
    }
  }

  private async rebuildSceneForHomeViewTarget(
    roomOwnerId: string,
    roomOwnerUsername: string | null
  ): Promise<void> {
    if (this.isOutside) this.saveUserSettings(0);
    this.resetRoomLayout();
    this.stopSnapshotRoaming();

    if (this.activeRoomId) {
      this.roomMultiplayer.leaveRoom(this.activeRoomId);
      this.activeRoomId = null;
    }

    if (this.roomSubs.length > 0) {
      this.roomMultiplayer.cleanupRoom(this.roomSubs);
      this.roomSubs = [];
    }

    this.playerLevelService.stopRealtimeLevelTracking();

    if (this.localRestIcon) {
      this.localRestIcon.destroy();
      this.localRestIcon = null;
    }

    this.remoteRestIcons.forEach(icon => icon.destroy());
    this.remoteRestIcons.clear();
    this.remoteChatBubbles.forEach(bubbles =>
      bubbles.forEach(b => b.destroy())
    );
    this.remoteChatBubbles.clear();
    this.remotePets.clear();
    this.chatBubbles = [];

    this.disposeDecor();
    if (this.game) {
      this.game.destroy(true);
    }

    this.scene = null;
    this.dog = null;
    this.kickToolbox = null;
    this.arrowGroup = null;
    this.arrowsVisible = false;
    this.isMoving = false;

    this.isGameLoading = true;
    this.isHomeViewMode = true;
    this.roomOwnerId = roomOwnerId;
    this.roomOwnerUsername = roomOwnerUsername;

    await this.loadRoomOwnerSelectionContext();

    setTimeout(() => this.initializeGame(), 100);
  }

  private async getPetDetails(): Promise<boolean> {
    let pet = this.petStreamService.currentPetStream.getValue();
    let petFetchFailed = false;

    if (!pet.petId) {
      const identifier =
        localStorage.getItem('id') || localStorage.getItem('userId');
      if (identifier) {
        try {
          await this.petStreamService.getUserPets(identifier);
          pet = this.petStreamService.currentPetStream.getValue();
        } catch (error) {
          petFetchFailed = true;
          console.error('Failed to fetch pet on reload:', error);
        }
      }
    }

    if (!pet.petId) {
      if (petFetchFailed) {
        this.toastMessage =
          'Unable to load your pet right now. Please check server connection and try again.';
        return false;
      }

      this.router.navigate(['/petCreation']);
      return false;
    }

    this.currentPet = pet;
    return true;
  }

  private async loadSelectionContext(): Promise<void> {
    const myId = localStorage.getItem('id') || localStorage.getItem('userId');
    if (!myId || !this.currentPet) {
      return;
    }

    this.selectedPetAssetKey = this.resolvePetAssetKey(this.currentPet);
    this.selectedRoomKey = this.resolveRoomKey(this.currentPet);
    this.floor2RoomKey = this.resolveFloor2RoomKey(this.currentPet);

    if (this.roomOwnerId && this.roomOwnerId !== myId) {
      this.floor2RoomKey = null;
      try {
        const roomOwnerPet = await this.petService.getUserPet(this.roomOwnerId);
        if (roomOwnerPet) {
          this.selectedRoomKey = this.resolveRoomKey(roomOwnerPet);
          this.floor2RoomKey = this.resolveFloor2RoomKey(roomOwnerPet);
        }
      } catch (error) {
        console.warn('Failed to load room selection for host:', error);
      }
    }
  }

  private resolvePetAssetKey(pet: Pet): string {
    return (
      pet.petAvatar ||
      pet.selection?.petAssetKey ||
      pet.petType ||
      'GoldenRetriever_spritesheet'
    );
  }

  private resolveRoomKey(pet: Pet): RoomKey {
    const roomKey =
      pet.selection?.roomKey || this.extractRoomKeyFromMetadata(pet.metadata);

    switch (roomKey) {
      case 'room2':
      case 'room3':
        return roomKey;
      default:
        return 'room1';
    }
  }

  private parseRoomKey(roomKey?: string | null): RoomKey | null {
    return roomKey === 'room1' || roomKey === 'room2' || roomKey === 'room3'
      ? roomKey
      : null;
  }

  private resolveFloor2RoomKey(pet: Pet): RoomKey | null {
    return this.parseRoomKey(pet.selection?.floor2RoomKey);
  }

  private extractRoomKeyFromMetadata(metadata?: string): RoomKey | null {
    if (!metadata) {
      return null;
    }

    try {
      const parsed = JSON.parse(metadata) as { SelectedRoomKey?: string };
      return parsed.SelectedRoomKey === 'room2' ||
        parsed.SelectedRoomKey === 'room3'
        ? (parsed.SelectedRoomKey as RoomKey)
        : 'room1';
    } catch {
      return null;
    }
  }

  private initializeGame(): void {
    // A new game always starts with the house. If the pet was outside, it goes back there once the
    // house has loaded (see returnToPlace).
    this.isOutside = false;
    this.isWorldTransitioning = false;
    this.isExitBlockedUntilRelease = false;
    this.pendingTutorialStart = false;
    // Known from the start, so that anything saved while loading doesn't say the pet is at home
    this.placeToReturnTo = this.savedPlaceOutside();
    this.stopWaitingToReturn();
    this.boundWorldScene = null;
    this.story.enter(null);
    this.game = new Phaser.Game(
      this.gameScene.createGameConfig(
        'game-container',
        {
          preload: scene => this.preload(scene),
          create: scene => this.create(scene),
          update: scene => this.update(scene)
        },
        [WorldScene]
      )
    );
    this.game.canvas.style.backgroundColor = 'transparent';
  }

  private preload(scene: Phaser.Scene): void {
    this.gameScene.preloadAssets(
      scene,
      this.selectedPetAssetKey,
      this.selectedRoomKey,
      this.floor2RoomKey
    );
  }

  private create(scene: Phaser.Scene): void {
    this.scene = scene;
    this.disposeDecor();

    // Visitors arrive on the ground floor.
    this.currentFloor =
      !this.roomOwnerId &&
      this.settings?.lastFloor === 2 &&
      this.floor2RoomKey
        ? 2
        : 1;
    this.decorService.currentFloor.set(this.currentFloor);
    this.isFloorTransitioning = false;
    this.isGroundFloorForced = false;
    this.isFloor2SetupPending = false;
    this.isStairsArmed = false;
    this.remotePetFloors.clear();

    this.decorLayer = new DecorLayer(scene, () =>
      this.showToast('Some decor images failed to load. Retrying...')
    );
    this.decorLayer.setOccupancyContext(except =>
      this.buildOccupancyOptions(except)
    );
    this.decorEditor = new DecorEditor(scene, this.decorLayer);

    const center = this.gameScene.getWorldCenter();
    const startX = this.settings?.lastPetX || center.x;
    const startY = this.settings?.lastPetY || center.y + 27;

    let dogX = startX;
    let dogY = startY;
    let camX = this.settings?.lastCameraX || center.x;
    let camY = this.settings?.lastCameraY || center.y;

    if (this.roomOwnerId) {
      dogX = center.x + 24;
      dogY = center.y + 20;
      camX = center.x;
      camY = center.y;
    }

    this.dog = this.gameScene.setupScene(
      scene,
      dogX,
      dogY,
      camX,
      camY,
      this.currentZoom,
      this.selectedPetAssetKey,
      this.getRoomKeyForFloor(this.currentFloor),
      () => {
        if (this.scene === scene && this.decorLayer) {
          this.bedtime = new Bedtime(scene, this.decorLayer, this.dog, {
            pets: () => this.petsWhoCanSleep(),
            moved: () => this.onBedtimeMove(),
            tuckedIn: () => this.onTuckedIn(),
            bedFull: () => this.showToast('That bed is taken.'),
            trapped: () => this.showToast('No room to get out of bed.')
          });
        }

        if (this.isHomeViewMode) {
          this.dog?.setVisible(false);
          const localShadow = (this.dog as any)?.shadow as
            | Phaser.GameObjects.Container
            | undefined;
          localShadow?.setVisible(false);
        }

        this.loadSavedDecor();

        if (this.isRealtimeVisit || !this.roomOwnerId) {
          this.initRoomMultiplayer();
        }

        if (this.roomOwnerId) {
          void this.spawnRoomOwnerSnapshotPet();
        }

        this.isGameLoading = false;
        this.syncBackgroundMusic();
        this.updateCameraFollow();
        if (this.isTutorialPending()) {
          this.requestTutorialStart();
        } else if (this.placeToReturnTo) {
          // The house has to finish loading first, as nothing loads in it while the pet is outside.
          this.isGameLoading = true;
          this.returnWaitTimer = setTimeout(
            () => (this.isGameLoading = false),
            RETURN_WAIT_MS
          );
        }
      }
    );
    this.drawDoormat(scene);

    const hoverZone = this.gameScene.setupPetInteractiveZone(
      scene,
      () => this.onArrowHoverStart(scene),
      () => this.onArrowHoverEnd()
    );
    (this as any)._hoverZone = hoverZone;

    this.gameScene.setupCameraPanning(
      scene,
      () => this.saveUserSettings(),
      () => !this.isDraggingDecor && !this.suppressPanUntilRelease
    );
    this.gameScene.setupMouseWheelZoom(scene, dir => {
      if (dir === 'in') this.zoomIn();
      else this.zoomOut();
    });
    this.setupPinchZoom(scene);

    const keyboardSetup = this.gameScene.setupKeyboardControls(scene, key =>
      this.moveStep(key)
    );
    this.cursors = keyboardSetup.cursors;
    this.pressedArrowKeys = keyboardSetup.keys;

    // Click-to-move is disabled globally as requested.
    // The pet only moves via Joystick, Keyboard, or Pet Arrows.
    this.setupDecorInput(scene);
  }

  private buildOccupancyOptions(except?: PlacedDecor): OccupancyOptions {
    const activeFloor = this.currentFloor;
    const otherFloor: 1 | 2 = activeFloor === 1 ? 2 : 1;
    const stairs =
      except?.item.id === FLOOR2_STAIRS_ID ? null : this.findStairsPlacement();
    const reservedKeys = stairs
      ? stairsWalkwayClaims(stairs, activeFloor)
      : [];
    if (activeFloor === 1) {
      reservedKeys.push(...doormatClaims());
    }

    return {
      reservedKeys,
      extraRule: (candidate: Placement) => {
        if (candidate.decorId !== FLOOR2_STAIRS_ID) return true;
        if (!stairsEndsFitInRoom(candidate)) return false;

        // Current floor's non-stairs items must not sit inside the stairs' entry walkway.
        const currentNonStairs = (this.decorLayer?.all ?? [])
          .filter(
            entry => entry !== except && entry.item.id !== FLOOR2_STAIRS_ID
          )
          .map(entry => entry.placement);
        const currentOcc = new Occupancy(currentNonStairs);
        if (
          !currentOcc.areKeysClear(stairsWalkwayClaims(candidate, activeFloor))
        ) {
          return false;
        }

        // The other floor must also be clear at both the stairs footprint and its entry walkway.
        const otherPlacements = this.floorLayouts[otherFloor].placements.filter(
          p => p.decorId !== FLOOR2_STAIRS_ID
        );
        const otherOcc = new Occupancy(otherPlacements);
        return (
          otherOcc.canPlace(candidate) &&
          otherOcc.areKeysClear(stairsWalkwayClaims(candidate, otherFloor))
        );
      }
    };
  }

  private setupArrows(scene: Phaser.Scene): void {
    if (this.isHomeViewMode) return;
    if (!this.dog) return;

    if (!this.arrowGroup && this.scene) {
      const arrowOffset = 18;
      const arrowUp = this.createArrow(scene, 'up', 0, -arrowOffset, 0);
      const arrowDown = this.createArrow(scene, 'down', 0, arrowOffset, 180);
      const arrowLeft = this.createArrow(scene, 'left', -arrowOffset, 0, 270);
      const arrowRight = this.createArrow(scene, 'right', arrowOffset, 0, 90);

      this.arrowGroup = scene.add.group([
        arrowUp,
        arrowDown,
        arrowLeft,
        arrowRight
      ]);
    }

    this.cancelArrowHide();
    this.arrowsVisible = true;
    this.arrowGroup?.getChildren().forEach((c: any) => {
      scene.tweens.killTweensOf(c);
      scene.tweens.add({ targets: c, alpha: 0.45, scale: 1, duration: 150 });
    });
  }

  private isTutorialPending(): boolean {
    if (this.roomOwnerId) {
      return false;
    }

    const currentUserId =
      localStorage.getItem('id') || localStorage.getItem('userId');
    if (!currentUserId) {
      return false;
    }

    const pendingTutorialFor = localStorage.getItem(
      'firstTimeTutorialPendingFor'
    );
    const completedKey = `firstTimeTutorialCompleted:${currentUserId}`;
    const hasCompleted = localStorage.getItem(completedKey) === 'true';

    return !hasCompleted && pendingTutorialFor === currentUserId;
  }

  private requestTutorialStart(): void {
    if (this.isWorldTransitioning) {
      this.pendingTutorialStart = true;
      return;
    }

    if (this.isOutside) {
      if (this.activeMinigame) {
        this.onMinigameClosed();
        this.syncBackgroundMusic();
        this.game?.scene.resume(this.activeSceneKey());
      }
      this.pendingTutorialStart = true;
      if (this.getWorldScene()?.isInCutscene) {
        this.showToast('The tutorial will start when you are back.', '⏳');
        return;
      }
      this.placeToReturnTo = this.currentPlace();
      this.enterHouse();
      return;
    }

    this.beginTutorial();
  }

  private beginTutorial(): void {
    this.placeToReturnTo ??= this.currentPlace();
    this.collapsePanelsForTutorial();
    this.centerPetForTutorial();
    this.tutorialStepIndex = 0;
    this.showTutorial = true;
    this.applyTutorialStepFocus();
  }

  private centerPetForTutorial(): void {
    if (!this.dog || !this.scene) return;
    const center = this.gameScene.getWorldCenter();
    this.cancelCurrentMovement();
    this.dog.setPosition(center.x, center.y);
    this.movePetOutOfDecor(this.dog);
    this.syncPetShadow(this.dog);
    const idleAnim = this.resolvePetAnimationKey(this.dog, 'idle') || 'idle';
    this.dog.play(idleAnim);
    this.scene.cameras.main.centerOn(this.dog.x, this.dog.y);
  }

  private collapsePanelsForTutorial(): void {
    this.sidePanels?.closeAllPanels();
  }

  private completeTutorial(): void {
    const currentUserId =
      localStorage.getItem('id') || localStorage.getItem('userId');

    if (currentUserId) {
      localStorage.setItem(
        `firstTimeTutorialCompleted:${currentUserId}`,
        'true'
      );
    }

    localStorage.removeItem('firstTimeTutorialPendingFor');

    this.sidePanels?.closeAllPanels();

    this.showTutorial = false;
    this.tutorialSpotStyles = this.gameTutorialService.getHiddenSpotStyles();
    this.updateCameraFollow();
    // If the house is still loading, finishRoomLoad does this instead.
    if (this.decorService.isRoomLoaded()) this.returnToPlace();
  }

  /** If the pet is in a later stage that was just reset, it goes back to the stage before. */
  private leaveResetWorld(storyId: string): void {
    const place = this.placeToReturnTo ?? this.currentPlace();
    if (
      place?.kind !== 'world' ||
      place.world === HOME_WORLD ||
      place.world.story?.id !== storyId
    ) {
      return;
    }
    const world =
      WORLDS.find(({ exit }) => exit?.leadsTo === place.world.id) ?? HOME_WORLD;
    this.placeToReturnTo = { kind: 'world', world, ...entryPosition(world) };
  }

  /** Developer mode has jumped to part of a story: the pet goes to that story's world. */
  private goToStoryWorld(storyId: string): void {
    const world = WORLDS.find(({ story }) => story?.id === storyId);
    if (world) {
      this.placeToReturnTo = { kind: 'world', world, ...entryPosition(world) };
    }
  }

  /** Where the pet was outside when it was last saved, if this is its own game. */
  private savedPlaceOutside(): PetPlace | null {
    const { settings } = this;
    if (this.roomOwnerId || settings?.lastLocation !== 'world') return null;
    return {
      kind: 'world',
      world: findWorld(settings.lastWorldId ?? HOME_WORLD.id) ?? HOME_WORLD,
      x: settings.lastWorldX ?? 0,
      y: settings.lastWorldY ?? 0
    };
  }

  private currentPlace(): PetPlace | null {
    if (this.isOutside) {
      const scene = this.getWorldScene();
      // In a cutscene the pet can be where it couldn't stand, like in the middle of a river.
      const position =
        (scene?.isInCutscene ? null : scene?.getPetPosition()) ??
        this.worldPosition;
      return position
        ? { kind: 'world', world: this.currentWorld, ...position }
        : null;
    }
    return this.dog
      ? {
          kind: 'house',
          floor: this.currentFloor,
          x: this.dog.x,
          y: this.dog.y
        }
      : null;
  }

  /** Takes the pet back to where it was before the game loaded or the tutorial started. */
  private returnToPlace(): void {
    this.stopWaitingToReturn();
    const place = this.placeToReturnTo;
    // With a mini-game open, it goes once that's closed.
    if (!place || this.showTutorial || this.activeMinigame) return;

    if (place.kind === 'world') {
      // After a reload there's nothing on screen yet to fade out from.
      this.goOutside(place.world, place, !this.isGameLoading);
      if (this.isOutside || this.isWorldTransitioning) return;
      // It couldn't go, because another pet is visiting. So now it lives here.
      this.isGameLoading = false;
    } else if (place.floor !== this.currentFloor) {
      this.dog?.setPosition(place.x, place.y);
      this.applyFloor(place.floor);
      this.movePetsOutOfDecor();
      this.updateCameraFollow();
    }
    this.placeToReturnTo = null;
    this.saveUserSettings();
  }

  private stopWaitingToReturn(): void {
    if (this.returnWaitTimer) clearTimeout(this.returnWaitTimer);
    this.returnWaitTimer = null;
  }

  private applyTutorialStepFocus(): void {
    const step = this.currentTutorialStep;
    if (!step) {
      return;
    }

    if (step.target === 'decor' && !this.isVisiting) {
      this.sidePanels?.openPanel('decor');
    }

    if (step.target === 'friends') {
      this.sidePanels?.openPanel('neighborhood');
    }

    if (step.target === 'meadow') {
      this.sidePanels?.closeAllPanels();
      if (this.currentFloor !== 1) {
        this.applyFloor(1);
      }
      const matCentre = this.getDoormatWorldCentre();
      if (this.scene && matCentre) {
        this.scene.cameras.main.stopFollow();
        this.scene.cameras.main.centerOn(matCentre.x, matCentre.y);
      }
    }

    this.updateTutorialSpotStyles();
    window.setTimeout(() => this.updateTutorialSpotStyles(), 80);
    window.setTimeout(() => this.updateTutorialSpotStyles(), 260);
  }

  private getDoormatWorldCentre(): { x: number; y: number } | null {
    const corners = doormatCorners().map(toWorld);
    if (corners.length === 0) return null;
    return {
      x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length,
      y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length
    };
  }

  private getDoormatClientRect(): {
    left: number;
    top: number;
    width: number;
    height: number;
  } | null {
    const canvas = this.scene?.game?.canvas;
    const camera = this.scene?.cameras?.main;
    if (!canvas || !camera || !canvas.width || !canvas.height) return null;

    const rect = canvas.getBoundingClientRect();
    const originX = canvas.width * camera.originX;
    const originY = canvas.height * camera.originY;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const world of doormatCorners().map(toWorld)) {
      const canvasX =
        (world.x - camera.scrollX - originX) * camera.zoom + originX;
      const canvasY =
        (world.y - camera.scrollY - originY) * camera.zoom + originY;
      const clientX = rect.left + (canvasX / canvas.width) * rect.width;
      const clientY = rect.top + (canvasY / canvas.height) * rect.height;
      minX = Math.min(minX, clientX);
      minY = Math.min(minY, clientY);
      maxX = Math.max(maxX, clientX);
      maxY = Math.max(maxY, clientY);
    }

    return {
      left: minX,
      top: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY)
    };
  }

  private updateTutorialSpotStyles(): void {
    const wrapper = document.querySelector(
      '.game-wrapper'
    ) as HTMLElement | null;
    const gameContainer = document.getElementById('game-container');
    const decorContainer = document.querySelector(
      '.decor-panel-container'
    ) as HTMLElement | null;
    const friendsContainer = document.querySelector(
      '.social-panel-container'
    ) as HTMLElement | null;

    this.tutorialSpotStyles = {
      welcome: { display: 'none' },
      pet: this.gameTutorialService.getPetSpotStyle(wrapper, gameContainer),
      decor: this.gameTutorialService.getElementSpotStyle(
        wrapper,
        decorContainer,
        4
      ),
      friends: this.gameTutorialService.getElementSpotStyle(
        wrapper,
        friendsContainer,
        4
      ),
      meadow: this.gameTutorialService.getClientRectSpotStyle(
        wrapper,
        this.getDoormatClientRect(),
        10
      )
    };
  }

  private isMobileViewport(): boolean {
    return (
      window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 768
    );
  }

  private createArrow(
    scene: Phaser.Scene,
    direction: string,
    offsetX: number,
    offsetY: number,
    angle: number
  ): Phaser.GameObjects.Container {
    const graphics = scene.add.graphics();
    const radius = 7;

    graphics.fillStyle(0xffffff, 1);
    graphics.beginPath();
    graphics.moveTo(-radius, radius * 0.7);
    graphics.lineTo(radius, radius * 0.7);
    graphics.lineTo(0, -radius);
    graphics.closePath();
    graphics.fillPath();

    const container = scene.add.container(0, 0, [graphics]);
    container.setAngle(angle);
    container.setAlpha(0);
    container.setScale(1);
    container.setDepth(15);

    // Small enough that furniture next to the pet can still be picked.
    const hitArea = new Phaser.Geom.Circle(0, 0, 11);
    container.setInteractive(hitArea, Phaser.Geom.Circle.Contains);
    container.setInteractive({ useHandCursor: true });

    (container as any).offsetX = offsetX;
    (container as any).offsetY = offsetY;

    container.on('pointerover', () => {
      this.onArrowHoverStart(scene);
      scene.tweens.killTweensOf(container);
      scene.tweens.add({
        targets: container,
        scale: 1.35,
        alpha: 0.95,
        duration: 120,
        ease: 'Back.Out'
      });
    });
    container.on('pointerout', () => {
      this.onArrowHoverEnd();
      scene.tweens.killTweensOf(container);
      scene.tweens.add({
        targets: container,
        scale: 1,
        alpha: 0.45,
        duration: 120,
        ease: 'Cubic.Out'
      });
    });
    container.on('pointerdown', () => this.moveStep(direction, true));

    return container;
  }

  private onArrowHoverStart(scene: Phaser.Scene): void {
    if (this.isHomeViewMode || this.bedtime?.isBusy) {
      return;
    }

    this.arrowHoverSources += 1;
    this.setupArrows(scene);
    this.resetArrowAutoHide();
  }

  private onArrowHoverEnd(): void {
    const scene = this.scene as any;
    if (scene && scene._isTouchingPet && !this.isDraggingDecor) {
      const dx = scene.input.activePointer.x - scene._petTouchStartX;
      const dy = scene.input.activePointer.y - scene._petTouchStartY;
      const distance = Math.sqrt(dx * dx + dy * dy);

      if (distance > 30) {
        let direction = '';
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);

        if (angle > -45 && angle <= 45) direction = 'right';
        else if (angle > 45 && angle <= 135) direction = 'down';
        else if (angle > 135 || angle <= -135) direction = 'left';
        else direction = 'up';

        if (direction) {
          this.moveStep(direction, true);
        }
      }
    }

    this.arrowHoverSources = Math.max(0, this.arrowHoverSources - 1);

    if (this.arrowHoverSources === 0) {
      this.scheduleArrowHide();
    } else {
      this.resetArrowAutoHide();
    }
  }

  private scheduleArrowHide(): void {
    this.cancelArrowHide();
    this.arrowHideTimer = setTimeout(() => {
      if (this.arrowHoverSources === 0) {
        this.hideArrows();
      }
    }, 100);
  }

  private cancelArrowHide(): void {
    if (this.arrowHideTimer) {
      clearTimeout(this.arrowHideTimer);
      this.arrowHideTimer = null;
    }
    this.clearArrowAutoHide();
  }

  private resetArrowAutoHide(): void {
    this.clearArrowAutoHide();
    this.arrowAutoHideTimer = setTimeout(() => {
      this.arrowHoverSources = 0;
      this.hideArrows();
    }, 4000);
  }

  private clearArrowAutoHide(): void {
    if (this.arrowAutoHideTimer) {
      clearTimeout(this.arrowAutoHideTimer);
      this.arrowAutoHideTimer = null;
    }
  }

  private hideArrows(): void {
    if (!this.arrowsVisible || !this.scene) return;
    this.arrowsVisible = false;
    this.arrowGroup?.getChildren().forEach((c: any) => {
      this.scene!.tweens.killTweensOf(c);
      this.scene!.tweens.add({
        targets: c,
        alpha: 0,
        scale: 0.9,
        duration: 250
      });
    });
  }

  private addDecor(item: DecorItem, placement: Placement): void {
    if (!this.decorLayer) return;
    this.decorLayer.add(item, placement, false);
    this.syncActiveLayerToFloorLayouts();
    this.decorManagerService.refreshDecorCounts(this.decorLayer.all);
    this.queuePlacementSave();
  }

  private setupDecorInput(scene: Phaser.Scene): void {
    if (this.isVisiting) {
      let pressed: { x: number; y: number } | null = null;
      scene.input.on(
        'pointerdown',
        (pointer: Phaser.Input.Pointer, over: any[]) => {
          if (over.length === 0) this.hideKickToolbox();
          pressed = { x: pointer.x, y: pointer.y };
        }
      );
      scene.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
        const tapped =
          pressed &&
          Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) < TAP_SLOP;
        pressed = null;
        if (tapped) this.wakeIfHeadTapped(pointer);
      });
      return;
    }

    scene.input.on(
      'pointerdown',
      (pointer: Phaser.Input.Pointer, over: any[]) => {
        this.decorPress = null;
        this.suppressPanUntilRelease = false;
        const editor = this.decorEditor;
        if (
          !editor ||
          !this.decorLayer ||
          this.isFloorTransitioning ||
          this.activeMinigame
        ) {
          return;
        }
        if (this.hasMultipleActiveTouchPointers(scene)) {
          this.cancelDecorMove();
          return;
        }
        if (pointer.rightButtonDown()) return;
        // Anything else interactive (toolbox, arrows, visitors) keeps its clicks.
        if (over.some(object => !object.isHoverZone)) return;

        const at = scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
        const hit = this.decorLayer.pick(at.x, at.y);
        const grabbed =
          !!hit &&
          hit === editor.selected &&
          this.decorService.isRoomLoaded();
        this.decorPress = {
          x: pointer.x,
          y: pointer.y,
          hit,
          grabbed,
          moved: false
        };
        this.isDraggingDecor = grabbed;
      }
    );

    scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const press = this.decorPress;
      if (!press || !pointer.isDown || !this.decorEditor) return;
      if (!press.moved) {
        if (
          Math.hypot(pointer.x - press.x, pointer.y - press.y) < TAP_SLOP
        ) {
          return;
        }
        press.moved = true;
        if (press.grabbed && press.hit) {
          const from = scene.cameras.main.getWorldPoint(press.x, press.y);
          this.decorEditor.startMove(press.hit, from.x, from.y);
          this.decorToolbox?.setVisible(false);
        }
      }
      if (this.decorEditor.isMoving) {
        const at = scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
        this.decorEditor.moveTo({ x: at.x, y: at.y });
      }
    });

    scene.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      this.suppressPanUntilRelease = false;
      const press = this.decorPress;
      this.decorPress = null;
      this.isDraggingDecor = false;
      if (!press || !this.decorEditor) return;

      if (this.decorEditor.isMoving) {
        this.finishDecorMove();
      } else if (!press.moved) {
        if (this.wakeIfHeadTapped(pointer)) this.deselectDecor();
        else if (press.hit && this.decorService.isRoomLoaded()) {
          this.selectDecor(press.hit);
        } else {
          this.deselectDecor();
        }
      }
    });

    scene.input.on('pointerupoutside', () => {
      this.suppressPanUntilRelease = false;
      this.cancelDecorMove();
    });
  }

  private finishDecorMove(): void {
    const dropped = this.decorEditor?.drop();
    this.updateToolboxPosition();
    if (!dropped?.entry || !dropped.resolved?.valid || !this.decorLayer) return;

    const { entry, resolved } = dropped;
    const before = entry.placement;
    const after = resolved.placement;
    if (
      before.u === after.u &&
      before.v === after.v &&
      before.rotation === after.rotation
    ) {
      return;
    }
    entry.home = undefined;
    this.decorLayer.update(entry, after);
    this.syncActiveLayerToFloorLayouts();
    this.decorEditor?.select(entry);
    this.updateToolboxPosition();
    this.saveRoomLayout();
  }

  private cancelDecorMove(): void {
    this.decorPress = null;
    this.isDraggingDecor = false;
    if (this.decorEditor?.isMoving) {
      this.decorEditor.cancel();
      this.updateToolboxPosition();
    }
  }

  private selectDecor(entry: PlacedDecor): void {
    if (!this.scene || !this.decorEditor || this.isFloorTransitioning) return;
    if (entry.stairwell) {
      // It is the ground-floor stairs seen from above; moving or turning it here would move those.
      this.showToast('Go to the ground floor to change the stairs.');
      return;
    }
    this.decorEditor.select(entry);
    this.decorToolbox ??= this.decorManagerService.setupDecorToolbox(
      this.scene,
      () => this.toggleRotation(),
      () => this.deleteSelectedDecor()
    );
    this.updateToolboxPosition();
  }

  private deselectDecor(): void {
    this.decorEditor?.select(null);
    this.decorToolbox?.setVisible(false);
  }

  private updateToolboxPosition(): void {
    const selected = this.decorEditor?.selected;
    if (!selected || !this.decorToolbox || !this.decorLayer) return;
    const { x, y } = toWorld(selected.placement);
    const height = this.decorLayer.visualOriginHeight(selected);
    this.decorToolbox.setPosition(x, y - height - 9).setVisible(true);
  }

  private deleteSelectedDecor(): void {
    const selected = this.decorEditor?.selected;
    if (!selected || !this.decorLayer) return;

    if (selected.item.id === FLOOR2_STAIRS_ID) {
      if (this.currentFloor !== 1) {
        this.showToast('Go back to the ground floor to remove the stairs.');
        return;
      }
      if (this.hasDecorAboveGroundFloor()) {
        this.showToast('Clear Floor 2 first.');
        return;
      }
    }

    this.decorEditor?.cancel();
    this.deselectDecor();
    this.decorLayer.remove(selected);
    this.syncActiveLayerToFloorLayouts();
    this.saveRoomLayout();
  }

  private toggleRotation(): void {
    const editor = this.decorEditor;
    if (!editor?.selected || editor.isDragging) return;
    if (!editor.rotate(editor.selected)) {
      this.showToast('No room to turn it here.');
      return;
    }
    this.syncActiveLayerToFloorLayouts();
    this.updateToolboxPosition();
    this.saveRoomLayout();
  }

  private petsWhoCanSleep(): BedtimePet[] {
    const pets: BedtimePet[] = [];
    if (!this.isHomeViewMode && this.dog) {
      pets.push({
        id: localStorage.getItem('userId') ?? '',
        sprite: this.dog,
        local: true
      });
    }
    this.remotePets.forEach((sprite, id) => {
      if ((this.remotePetFloors.get(id) ?? 1) === this.currentFloor) {
        pets.push({ id, sprite, local: false });
      }
    });
    return pets;
  }

  private onBedtimeMove(): void {
    if (!this.dog) return;
    this.syncPetShadow(this.dog);
    const idle = this.resolvePetAnimationKey(this.dog, 'idle') || 'idle';
    this.dog.play(idle);
    this.saveUserSettings(0);
    this.broadcastPetPosition();
  }

  private onTuckedIn(): void {
    if (this.hasExplainedBedtime) return;
    this.hasExplainedBedtime = true;
    this.showToast('Tucked in! Move or tap your pet to wake it.');
  }

  private wakeIfHeadTapped(pointer: Phaser.Input.Pointer): boolean {
    if (!this.scene || !this.bedtime) return false;
    const at = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
    if (!this.bedtime.isOnOwnHead(at.x, at.y)) return false;
    this.markLocalActivity();
    this.bedtime.wake();
    return true;
  }

  private disposeDecor(): void {
    this.bedtime?.destroy();
    this.bedtime = null;
    this.decorEditor?.reset();
    this.decorLayer?.destroy();
    this.decorLayer = null;
    this.decorEditor = null;
    this.decorToolbox = null;
    this.decorPress = null;
    this.isDraggingDecor = false;
    this.suppressPanUntilRelease = false;
    this.hideDragHint();
  }

  private resetRoomLayout(): void {
    this.layoutGeneration++;
    this.decorLoadSub?.unsubscribe();
    this.decorService.isRoomLoaded.set(false);
  }

  private loadSavedDecor(): void {
    this.resetRoomLayout();
    const targetUserId = this.roomOwnerId || localStorage.getItem('userId');
    if (!targetUserId) return;
    const numericUserId = parseInt(targetUserId, 10);

    // B3 fix: if returning to our own room while a save is still in-flight or queued,
    // render the pending local layout immediately instead of stale server data.
    if (!this.roomOwnerId && !Number.isNaN(numericUserId)) {
      const pending = this.getPendingSavedRows(numericUserId);
      if (pending) {
        void this.showRoomDecor(pending).then(shown => {
          if (!shown) return;
          this.finishRoomLoad();
        });
        return;
      }
    }

    const loadGen = this.layoutGeneration;
    const savedDecor$ = this.decorService.getSavedDecor(numericUserId).pipe(
      retry({
        delay: err => {
          console.error('Failed to load decor, retrying:', err);
          this.showToast('Unable to load the room. Retrying...');
          return timer(DECOR_RETRY_INTERVAL_MS);
        }
      })
    );

    this.decorLoadSub = savedDecor$.subscribe({
      next: instances => {
        if (this.layoutGeneration !== loadGen) return;
        const newerLocal =
          !this.roomOwnerId && !Number.isNaN(numericUserId)
            ? this.getPendingSavedRows(numericUserId)
            : null;
        void this.showRoomDecor(newerLocal ?? instances ?? []).then(shown => {
          if (!shown) return;
          this.finishRoomLoad();
        });
      }
    });
  }

  private finishRoomLoad(): void {
    this.movePetsOutOfDecor();
    this.decorService.isRoomLoaded.set(true);

    if (this.hasClearedDoormat) {
      this.hasClearedDoormat = false;
      this.queuePlacementSave();
      this.showToast(
        'Moved some furniture off the doormat so your pet can go outside.'
      );
    }

    // Without stairs there would be no way back down from Floor 2.
    if (this.currentFloor === 2 && !this.findStairsPlacement()) {
      const center = this.gameScene.getWorldCenter();
      this.dog?.setPosition(center.x, center.y + 27);
      this.applyFloor(1);
    }

    if (this.isGameLoading && this.isTutorialPending()) {
      // It was asked for while the loading screen was up.
      this.stopWaitingToReturn();
      this.isGameLoading = false;
      this.requestTutorialStart();
      return;
    }
    this.returnToPlace();
  }

  private syncActiveLayerToFloorLayouts(): void {
    const layer = this.decorLayer;
    if (!layer) return;

    const floor = this.currentFloor;
    this.floorLayouts[floor].placements = layer.all
      .filter(entry => !entry.stairwell)
      .map(entry => entry.placement);

    // If the stairwell was moved or rotated while on Floor 2, sync its coordinates back to Floor 1.
    if (floor === 2) {
      const stairwell = layer.all.find(entry => entry.stairwell);
      if (stairwell) {
        const idx = this.floorLayouts[1].placements.findIndex(
          p => p.decorId === FLOOR2_STAIRS_ID
        );
        if (idx >= 0) {
          this.floorLayouts[1].placements[idx] = stairwell.placement;
        }
      }
    }
  }

  private renderFloorIntoLayer(floor: 1 | 2): Map<string, { item: DecorItem; stairwell: boolean }> {
    const layer = this.decorLayer;
    const toLoad = new Map<string, { item: DecorItem; stairwell: boolean }>();
    if (!layer) return toLoad;

    this.decorEditor?.reset();
    this.decorToolbox?.setVisible(false);
    layer.clear();

    for (const placement of this.floorLayouts[floor].placements) {
      const item = this.decorManagerService.findItem(placement.decorId);
      if (!item) continue;
      toLoad.set(item.id, { item, stairwell: false });
      layer.add(item, placement, false);
    }

    if (floor === 2) {
      const stairsPlacement = this.floorLayouts[1].placements.find(
        p => p.decorId === FLOOR2_STAIRS_ID
      );
      const stairsItem =
        stairsPlacement && this.decorManagerService.findItem(FLOOR2_STAIRS_ID);
      if (stairsPlacement && stairsItem) {
        toLoad.set(`${stairsItem.id}:down`, {
          item: stairsItem,
          stairwell: true
        });
        layer.add(stairsItem, stairsPlacement, true);
      }
    }

    this.decorManagerService.refreshDecorCounts(layer.all);
    return toLoad;
  }

  /**
   * Draws a saved multi-floor layout, converting older rows per floor (in memory only).
   * Resolves false if something newer replaced it meanwhile.
   */
  private async showRoomDecor(
    rows: readonly DecorInstance[]
  ): Promise<boolean> {
    const layer = this.decorLayer;
    if (!layer) return false;
    const generation = ++this.layoutGeneration;

    const floor1Rows: DecorInstance[] = [];
    const floor2Rows: DecorInstance[] = [];
    let seenStairs = false;

    for (const row of rows) {
      if (row.decorId === FLOOR2_STAIRS_ID) {
        if (!seenStairs) {
          seenStairs = true;
          floor1Rows.push({ ...row, floor: 1 });
        }
      } else if (row.floor === 2) {
        floor2Rows.push(row);
      } else {
        floor1Rows.push(row);
      }
    }

    const floor1Layout = readLayout(floor1Rows);
    // Furniture placed before the doormat existed mustn't block the way outside.
    const cleared = clearDoormat(floor1Layout.placements);
    if (cleared.moved > 0) {
      floor1Layout.placements = cleared.placements;
      this.hasClearedDoormat = !this.roomOwnerId;
    }
    const stairs = floor1Layout.placements.find(
      p => p.decorId === FLOOR2_STAIRS_ID
    );
    const floor2Options: OccupancyOptions | undefined = stairs
      ? {
          // The stairwell takes up the same cells upstairs, and its entry must stay clear.
          reservedKeys: [
            ...claims(stairs),
            ...stairsWalkwayClaims(stairs, 2)
          ]
        }
      : undefined;
    const floor2Layout = readLayout(floor2Rows, floor2Options);

    this.floorLayouts = {
      1: floor1Layout,
      2: floor2Layout
    };

    const toLoad = this.renderFloorIntoLayer(this.currentFloor);

    await Promise.all(
      [...toLoad.values()].map(({ item, stairwell }) =>
        layer.load(item, stairwell)
      )
    );
    return layer === this.decorLayer && generation === this.layoutGeneration;
  }

  /** Rooms saved before the grid can leave a pet standing inside furniture. */
  private movePetsOutOfDecor(): void {
    if (this.dog && !this.isHomeViewMode) this.movePetOutOfDecor(this.dog);
    if (this.isHomeViewMode) {
      this.remotePets.forEach(pet => this.movePetOutOfDecor(pet));
    }
  }

  private movePetOutOfDecor(pet: Phaser.GameObjects.Sprite): void {
    if (!this.decorLayer || this.bedtime?.isInBed(pet)) return;
    const foot = petFoot(pet.x, pet.y);
    const free = this.decorLayer.rescueStandable(foot);
    if (free === foot) return;
    const { x, y } = petAtFoot(free);
    pet.setPosition(x, y);
    this.syncPetShadow(pet);
  }

  private queuePlacementSave(): void {
    if (this.isPlacementSaveQueued) return;
    this.isPlacementSaveQueued = true;
    queueMicrotask(() => {
      this.isPlacementSaveQueued = false;
      this.saveRoomLayout();
    });
  }

  private saveRoomLayout(): void {
    const userId = localStorage.getItem('userId');
    if (!userId || !this.decorLayer || this.isVisiting) return;
    if (!this.decorService.isRoomLoaded()) return;

    this.syncActiveLayerToFloorLayouts();
    this.decorManagerService.refreshDecorCounts(this.decorLayer.all);
    const numericUserId = parseInt(userId, 10);
    const rows = this.decorManagerService.serializeMultiFloorLayout(
      this.floorLayouts,
      numericUserId
    );

    this.isSavingRoom = true;
    this.saveRowsToQueue(numericUserId, rows);
  }

  private onLayoutSaved(userId: number, rows: DecorInstance[]): void {
    if (this.isVisiting || !this.activeRoomId) return;
    this.roomMultiplayer.syncDecorChanges(
      this.activeRoomId,
      String(userId),
      rows
    );
  }

  private isInsideFloor(x: number, y: number): boolean {
    return isOnFloor(petFoot(x, y), FLOOR_MARGIN);
  }

  private isBlockedByDecor(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number
  ): boolean {
    return !!this.decorLayer?.isBlocked(
      petFoot(fromX, fromY),
      petFoot(toX, toY)
    );
  }

  private saveUserSettings(delayMs = SETTINGS_SAVE_DELAY_MS): void {
    // Read now, as by the time this saves the scene may be showing someone else's home.
    const settings = this.currentUserSettings();
    if (!settings) return;
    this.clearPendingSettingsSave();

    // A game rebuilt later this session (e.g. the debug toggle) resumes from these.
    if (this.settings) {
      this.settings = {
        ...this.settings,
        lastPetX: settings.lastPetX,
        lastPetY: settings.lastPetY,
        lastCameraX: settings.lastCameraX,
        lastCameraY: settings.lastCameraY,
        lastFloor: settings.lastFloor,
        lastLocation: settings.lastLocation,
        lastWorldId: settings.lastWorldId,
        lastWorldX: settings.lastWorldX,
        lastWorldY: settings.lastWorldY
      };
    }

    if (delayMs <= 0) {
      this.userSettingsService.saveSettings(settings).subscribe();
      return;
    }

    this.pendingSettingsSave = settings;
    this.settingsSaveTimeout = setTimeout(() => {
      this.settingsSaveTimeout = null;
      this.pendingSettingsSave = null;
      this.userSettingsService.saveSettings(settings).subscribe();
    }, delayMs);
  }

  private clearPendingSettingsSave(): void {
    if (this.settingsSaveTimeout) clearTimeout(this.settingsSaveTimeout);
    this.settingsSaveTimeout = null;
    this.pendingSettingsSave = null;
  }

  /** The settings as they are now, or null if this isn't the player's own game or they aren't known. */
  private currentUserSettings(): UserSettings | null {
    const userId = localStorage.getItem('userId');
    if (this.roomOwnerId || !this.dog || !this.scene || !userId) return null;
    // They didn't load, so saving would replace the player's real ones with defaults.
    if (!this.settings) return null;

    const place = this.placeToReturnTo ?? this.currentPlace();
    const house = place?.kind === 'house' ? place : null;
    const outside = place?.kind === 'world' ? place : null;
    return {
      userId: parseInt(userId, 10),
      lastPetX: house?.x ?? this.dog.x,
      lastPetY: house?.y ?? this.dog.y,
      lastFloor: house?.floor ?? this.currentFloor,
      lastLocation: outside ? 'world' : 'house',
      lastWorldId:
        outside?.world.id ?? this.settings?.lastWorldId ?? HOME_WORLD.id,
      lastWorldX:
        outside?.x ?? this.worldPosition?.x ?? this.settings?.lastWorldX ?? 0,
      lastWorldY:
        outside?.y ?? this.worldPosition?.y ?? this.settings?.lastWorldY ?? 0,
      lastCameraX: this.scene.cameras.main.midPoint.x,
      lastCameraY: this.scene.cameras.main.midPoint.y,
      zoomLevel: this.currentZoom,
      isMuted: this.settings?.isMuted || false,
      musicVolume: this.settings.musicVolume ?? 0.5,
      soundVolume: this.settings.soundVolume ?? 0.5,
      musicEnabled: this.settings?.musicEnabled ?? true,
      neighborhoodPanelCollapsed: this.friendService.isCollapsed()
    };
  }

  protected syncBackgroundMusic(): void {
    const shouldPlayMusic =
      !!this.settings?.musicEnabled && !this.settings?.isMuted;
    const volume = this.settings?.musicVolume ?? 0.5;
    const trackUrl = this.isOutside ? this.currentWorld?.musicUrl : undefined;

    this.backgroundMusicService.setTrack(trackUrl);
    this.backgroundMusicService.applyPreferences(shouldPlayMusic, volume);
  }

  private applyZoom(): void {
    if (this.scene) {
      this.petMovementService.applyZoom(this.scene, this.currentZoom, () =>
        this.saveUserSettings()
      );
    }
  }

  private setupPinchZoom(scene: Phaser.Scene): void {
    scene.input.addPointer(2);

    scene.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.isTouchPointer(pointer)) {
        return;
      }

      const pointers = this.getActiveTouchPointers(scene);
      if (pointers.length >= 2) {
        this.beginPinchZoom(pointers);
      }
    });

    scene.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (!this.isTouchPointer(pointer)) {
        return;
      }

      const pointers = this.getActiveTouchPointers(scene);

      if (pointers.length < 2) {
        this.endPinchZoom();
        return;
      }

      if (!this.isPinchZooming) {
        this.beginPinchZoom(pointers);
        return;
      }

      const currentDistance = Phaser.Math.Distance.Between(
        pointers[0].x,
        pointers[0].y,
        pointers[1].x,
        pointers[1].y
      );

      if (this.pinchStartDistance <= 0) {
        return;
      }

      const scaleRatio = currentDistance / this.pinchStartDistance;
      const nextZoom = Phaser.Math.Clamp(
        this.pinchStartZoom * scaleRatio,
        this.minZoomLevel,
        this.maxZoomLevel
      );

      if (Math.abs(nextZoom - this.currentZoom) < 0.01) {
        return;
      }

      this.currentZoom = nextZoom;
      scene.cameras.main.zoom = nextZoom;
      this.markLocalActivity();
    });

    scene.input.on('pointerup', () => {
      if (!this.hasMultipleActiveTouchPointers(scene)) {
        this.endPinchZoom();
      }
    });

    scene.input.on('pointerupoutside', () => {
      if (!this.hasMultipleActiveTouchPointers(scene)) {
        this.endPinchZoom();
      }
    });
  }

  private beginPinchZoom(pointers: Phaser.Input.Pointer[]): void {
    this.isPinchZooming = true;
    this.pinchStartZoom = this.currentZoom;
    this.pinchStartDistance = Phaser.Math.Distance.Between(
      pointers[0].x,
      pointers[0].y,
      pointers[1].x,
      pointers[1].y
    );
  }

  private endPinchZoom(): void {
    if (!this.isPinchZooming) {
      return;
    }

    this.isPinchZooming = false;
    this.pinchStartDistance = 0;
    this.pinchStartZoom = this.currentZoom;
    this.saveUserSettings();
  }

  private hasMultipleActiveTouchPointers(scene: Phaser.Scene): boolean {
    return this.getActiveTouchPointers(scene).length >= 2;
  }

  private getActiveTouchPointers(scene: Phaser.Scene): Phaser.Input.Pointer[] {
    return scene.input.manager.pointers.filter(
      pointer => pointer.isDown && this.isTouchPointer(pointer)
    );
  }

  private isTouchPointer(pointer: Phaser.Input.Pointer): boolean {
    const pointerAny = pointer as any;
    return pointerAny.pointerType === 'touch' || !!pointerAny.wasTouch;
  }

  private onMoveComplete(): void {
    this.isMoving = false;
    if (this.dog) {
      setTimeout(() => {
        if (
          this.dog &&
          this.pressedArrowKeys.size === 0 &&
          !this.currentJoystickDirection
        ) {
          const idleAnim =
            this.resolvePetAnimationKey(this.dog, 'idle') || 'idle';
          this.dog.play(idleAnim);
        }
      }, 200);
    }
    this.saveUserSettings();
    this.markLocalActivity();
  }

  private broadcastPetPosition(): void {
    const userId = localStorage.getItem('userId');
    if (this.activeRoomId && userId && this.dog) {
      this.roomMultiplayer.syncPetPosition(
        this.activeRoomId,
        this.dog.x,
        this.dog.y,
        userId,
        this.currentFloor
      );
    }
  }

  private reportActivityThrottled(): void {
    if (this.isHomeViewMode) return;

    const userId = localStorage.getItem('userId');
    if (!userId) return;

    const now = Date.now();
    const throttleMs = 20000;
    if (now - this.lastActivityPingAt < throttleMs) {
      return;
    }

    this.lastActivityPingAt = now;
    void this.roomMultiplayer.reportActivity(userId).catch(err => {
      console.warn('Failed to report activity heartbeat:', err);
    });
  }

  private markLocalActivity(): void {
    this.lastLocalInteractionAt = Date.now();
    this.wakeDog();
    this.backgroundMusicService.unlockPlayback();
    if (this.localRestIcon) {
      this.localRestIcon.destroy();
      this.localRestIcon = null;
    }
    this.reportActivityThrottled();
  }

  private wakeDog(): void {
    this.isSleeping = false;

    if (!this.dog) return;

    if (this.dog.anims?.currentAnim) {
      this.dog.anims.resume();
    }
  }

  private setDogSleeping(): void {
    if (!this.dog || this.isSleeping) return;

    this.isSleeping = true;
    this.dog.anims.stop();
    this.dog.setFrame(50);
  }

  private initRoomMultiplayer(): void {
    if (!this.activeRoomId || !this.scene) return;

    this.roomSubs = this.roomMultiplayer.initializeRoom(
      this.activeRoomId,
      localStorage.getItem('userId') || '',
      this.dog,
      this.scene,
      {
        onRemotePetSpawned: (userId, sprite) => {
          this.remotePets.set(userId, sprite);
          this.remoteChatBubbles.set(userId, []);
          this.applyRemotePetVisibility(userId);
        },
        onRemotePetMoved: (userId, _x, _y, floor) => {
          this.remotePetFloors.set(userId, Number(floor) === 2 ? 2 : 1);
          this.applyRemotePetVisibility(userId);
        },
        getLocalFloor: () => this.currentFloor,
        onRemoteChatReceived: (userId, message, remotePet) => {
          // While outside, the house scene's clock is asleep, so delayed bubble fade-outs would
          // freeze and stack up until the player came back inside.
          if (this.isOutside) return;
          const bubbles = this.remoteChatBubbles.get(userId) || [];
          this.chatService.renderChatBubble(
            message,
            remotePet,
            bubbles,
            this.scene!
          );
          this.remoteChatBubbles.set(userId, bubbles);
          this.applyRemotePetVisibility(userId);
        },
        onPlayerKicked: () => {
          this.showToast('You were kicked from this room.');
          setTimeout(() => this.returnHome(), 1500);
        },
        onRemotePetLeft: (userId, username) => {
          if (userId !== this.currentlyKickingUserId) {
            this.showToast(`${username} has left your space`);
          }
          this.removeRemotePet(userId);
        },
        onRemoteStatusChanged: (userId, isOnline) => {
          this.updateRemoteRestIcon(userId, isOnline);
        },
        onVisitorJoined: username => {
          this.showToast(`${username} has joined your space`);
        },
        onDecorUpdated: instances => {
          if (this.roomOwnerId) {
            this.decorLoadSub?.unsubscribe();
            if (!instances.some(i => i.decorId === FLOOR2_STAIRS_ID)) {
              // Placing the stairs again can pick a different room.
              this.floor2RoomKey = null;
              this.returnToGroundFloor();
            }
            void this.showRoomDecor(instances).then(shown => {
              if (shown) this.decorService.isRoomLoaded.set(true);
            });
          }
        },
        onFloor2RoomUpdated: roomKey => {
          if (!this.roomOwnerId) return;
          const validKey = this.parseRoomKey(roomKey);
          this.floor2RoomKey = validKey;
          if (this.currentFloor === 2 && validKey && this.scene) {
            void this.gameScene
              .ensureRoomTexture(this.scene, validKey)
              .then(() => {
                if (this.scene && this.currentFloor === 2) {
                  this.gameScene.setRoomTexture(this.scene, validKey);
                }
              })
              .catch(err =>
                console.warn('Failed to update Floor 2 room texture:', err)
              );
          }
        }
      }
    );
  }

  private async spawnRoomOwnerSnapshotPet(): Promise<void> {
    if (!this.scene || !this.roomOwnerId) {
      return;
    }

    const ownerId = this.roomOwnerId;
    if (this.remotePets.has(ownerId)) {
      return;
    }

    const center = this.gameScene.getWorldCenter();
    let petX = center.x + 24;
    let petY = center.y + 20;
    let ownerFloor: 1 | 2 = 1;

    const roomOwnerNumericId = parseInt(ownerId, 10);
    const isOwnRoom = localStorage.getItem('userId') === ownerId;
    if (isOwnRoom && !Number.isNaN(roomOwnerNumericId)) {
      try {
        const settings = await this.userSettingsService
          .getSettings(roomOwnerNumericId)
          .toPromise();

        if (settings) {
          petX = settings.lastPetX ?? petX;
          petY = settings.lastPetY ?? petY;
          ownerFloor = settings.lastFloor === 2 ? 2 : 1;
        }
      } catch {
        // Room owner settings are optional for snapshot view.
      }
    }

    if (
      !this.scene ||
      this.roomOwnerId !== ownerId ||
      this.remotePets.has(ownerId) ||
      (!this.isHomeViewMode && this.remotePetFloors.has(ownerId))
    ) {
      return;
    }

    if (this.isHomeViewMode && ownerFloor === 2) {
      if (this.floor2RoomKey && this.scene) {
        try {
          await this.gameScene.ensureRoomTexture(
            this.scene,
            this.floor2RoomKey
          );
          if (this.scene && this.roomOwnerId === ownerId) {
            this.applyFloor(2);
          }
        } catch {
          ownerFloor = 1;
        }
      } else {
        ownerFloor = 1;
      }
    }

    this.remotePetFloors.set(ownerId, ownerFloor);

    this.roomMultiplayer.spawnRemotePetSnapshot(
      this.scene,
      ownerId,
      petX,
      petY,
      {
        onRemotePetSpawned: (userId, sprite) => {
          this.remotePets.set(userId, sprite);
          this.remoteChatBubbles.set(userId, []);
          this.applyRemotePetVisibility(userId);
          if (this.decorService.isRoomLoaded()) this.movePetOutOfDecor(sprite);
        },
        onRemoteStatusChanged: (userId, isOnline) => {
          this.updateRemoteRestIcon(userId, isOnline);
        }
      }
    );

    this.startSnapshotRoaming(ownerId);
  }

  private startSnapshotRoaming(ownerId: string): void {
    if (!this.scene || !this.isHomeViewMode) {
      return;
    }

    this.stopSnapshotRoaming();
    const existingRestIcon = this.remoteRestIcons.get(ownerId);
    if (existingRestIcon) {
      existingRestIcon.destroy();
      this.remoteRestIcons.delete(ownerId);
    }

    this.scheduleNextSnapshotRoam(ownerId, Phaser.Math.Between(400, 900));
  }

  private scheduleNextSnapshotRoam(ownerId: string, delayMs: number): void {
    if (!this.scene || !this.isHomeViewMode) {
      return;
    }

    this.snapshotRoamTimer = this.scene.time.delayedCall(delayMs, () => {
      this.tryMoveSnapshotPet(ownerId);
      this.scheduleNextSnapshotRoam(ownerId, Phaser.Math.Between(1050, 1700));
    });
  }

  private stopSnapshotRoaming(): void {
    if (this.snapshotRoamTimer) {
      this.snapshotRoamTimer.remove(false);
      this.snapshotRoamTimer = null;
    }

    if (this.snapshotRoamTween) {
      this.snapshotRoamTween.stop();
      this.snapshotRoamTween = null;
    }
  }

  private tryMoveSnapshotPet(ownerId: string): void {
    if (!this.scene || !this.isHomeViewMode) {
      return;
    }

    const pet = this.remotePets.get(ownerId);
    if (!pet || !pet.active) {
      return;
    }

    if (this.snapshotRoamTween?.isPlaying() || this.bedtime?.isInBed(pet)) {
      return;
    }

    const stepDistance = Phaser.Math.Between(10, 17);
    const directions = this.getShuffledRoamDirections();

    for (const direction of directions) {
      const targetX = pet.x + direction.dx * stepDistance;
      const targetY = pet.y + direction.dy * stepDistance;

      if (!this.canSnapshotPetMoveTo(ownerId, pet, targetX, targetY)) {
        continue;
      }

      const movementAnim = this.resolvePetAnimationKey(
        pet,
        direction.animSuffix
      );
      if (
        movementAnim &&
        (!pet.anims.isPlaying || pet.anims.currentAnim?.key !== movementAnim)
      ) {
        pet.play(movementAnim, true);
      }

      const existingRestIcon = this.remoteRestIcons.get(ownerId);
      if (existingRestIcon) {
        existingRestIcon.destroy();
        this.remoteRestIcons.delete(ownerId);
      }

      this.snapshotRoamTween = this.scene.tweens.add({
        targets: pet,
        x: targetX,
        y: targetY,
        duration: Phaser.Math.Between(340, 540),
        ease: 'Sine.easeInOut',
        onComplete: () => {
          const idleAnim = this.resolvePetAnimationKey(pet, 'idle');
          if (
            idleAnim &&
            (!pet.anims.isPlaying || pet.anims.currentAnim?.key !== idleAnim)
          ) {
            pet.play(idleAnim, true);
          }
          this.snapshotRoamTween = null;
        }
      });

      return;
    }
  }

  private canSnapshotPetMoveTo(
    ownerId: string,
    pet: Phaser.GameObjects.Sprite,
    x: number,
    y: number
  ): boolean {
    if (!this.scene) {
      return false;
    }

    if (!this.isInsideFloor(x, y)) {
      return false;
    }

    if (this.isBlockedByDecor(pet.x, pet.y, x, y)) {
      return false;
    }

    const localPetDistance = this.dog
      ? Phaser.Math.Distance.Between(x, y, this.dog.x, this.dog.y)
      : Number.POSITIVE_INFINITY;
    if (localPetDistance < 8) {
      return false;
    }

    for (const [remoteUserId, remotePet] of this.remotePets.entries()) {
      if (remoteUserId === ownerId || !remotePet.active) {
        continue;
      }

      if (Phaser.Math.Distance.Between(x, y, remotePet.x, remotePet.y) < 8) {
        return false;
      }
    }

    return true;
  }

  private getShuffledRoamDirections(): Array<{
    dx: number;
    dy: number;
    animSuffix: string;
  }> {
    const base = [
      { dx: 0, dy: -1, animSuffix: 'walk_up' },
      { dx: 1, dy: -1, animSuffix: 'walk_up_right' },
      { dx: 1, dy: 0, animSuffix: 'walk_right' },
      { dx: 1, dy: 1, animSuffix: 'walk_down_right' },
      { dx: 0, dy: 1, animSuffix: 'walk_down' },
      { dx: -1, dy: 1, animSuffix: 'walk_down_left' },
      { dx: -1, dy: 0, animSuffix: 'walk_left' },
      { dx: -1, dy: -1, animSuffix: 'walk_up_left' }
    ];

    return Phaser.Utils.Array.Shuffle(base.slice());
  }

  private resolvePetAnimationKey(
    pet: Phaser.GameObjects.Sprite,
    suffix: string
  ): string | null {
    if (!this.scene) {
      return null;
    }

    const textureKey = pet.texture?.key;
    if (!textureKey) {
      return null;
    }

    const textureSpecificKey = `${textureKey}_${suffix}`;
    if (this.scene.anims.exists(textureSpecificKey)) {
      return textureSpecificKey;
    }

    if (this.scene.anims.exists(suffix)) {
      return suffix;
    }

    return null;
  }

  private update(_scene: Phaser.Scene): void {
    if (!this.dog || this.activeMinigame) return;

    if (this.bedtime && this.decorService.isRoomLoaded()) {
      this.bedtime.update();
    }
    this.updateRenderDepths();

    if (this.pressedArrowKeys.size === 0 && !this.currentJoystickDirection) {
      this.bedtime?.inputReleased();
      this.isExitBlockedUntilRelease = false;
    }

    if (!this.isMoving && !this.bedtime?.isBusy) {
      if (this.currentJoystickDirection) {
        this.moveStep(this.currentJoystickDirection);
      } else if (this.pressedArrowKeys.size > 0) {
        const hasUp = this.pressedArrowKeys.has('up');
        const hasDown = this.pressedArrowKeys.has('down');
        const hasLeft = this.pressedArrowKeys.has('left');
        const hasRight = this.pressedArrowKeys.has('right');

        if (hasUp && hasLeft) {
          this.moveStep('up-left');
        } else if (hasUp && hasRight) {
          this.moveStep('up-right');
        } else if (hasDown && hasLeft) {
          this.moveStep('down-left');
        } else if (hasDown && hasRight) {
          this.moveStep('down-right');
        } else if (hasDown) {
          this.moveStep('down');
        } else if (hasUp) {
          this.moveStep('up');
        } else if (hasRight) {
          this.moveStep('right');
        } else if (hasLeft) {
          this.moveStep('left');
        }
      }
    }

    const hz = (this as any)._hoverZone;
    if (hz) {
      hz.x = this.dog.x;
      hz.y = this.dog.y;
    }

    if (this.arrowGroup) {
      this.arrowGroup.getChildren().forEach((c: any) => {
        c.x = this.dog.x + c.offsetX;
        c.y = this.dog.y + c.offsetY;
      });
    }

    let stackY = -28;
    for (let i = this.chatBubbles.length - 1; i >= 0; i--) {
      const bubble = this.chatBubbles[i];
      bubble.x = this.dog.x;
      const targetY = this.dog.y + stackY - (bubble as any).originalHeight / 2;
      bubble.y += (targetY - bubble.y) * 0.25;
      stackY -= (bubble as any).originalHeight + 6;
    }

    this.remoteChatBubbles.forEach(bubbles => {
      const remotePet = Array.from(this.remotePets.values()).find(
        p => bubbles === this.remoteChatBubbles.get((p as any).remoteUserId)
      );
      if (!remotePet) return;

      let remoteStackY = -28;
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const bubble = bubbles[i];
        bubble.x = remotePet.x;
        const ty =
          remotePet.y + remoteStackY - (bubble as any).originalHeight / 2;
        bubble.y += (ty - bubble.y) * 0.25;
        remoteStackY -= (bubble as any).originalHeight + 6;
      }
    });

    this.remotePets.forEach(remotePet => {
      const hoverText = (remotePet as any).hoverText;
      if (hoverText) {
        hoverText.x = remotePet.x;
        hoverText.y = remotePet.y + 24;
      }
    });

    this.syncPetShadow(this.dog);
    this.remotePets.forEach(remotePet => this.syncPetShadow(remotePet));

    const restBob = this.scene ? sleepCloudBob(this.scene) : 0;
    this.remoteRestIcons.forEach((icon, userId) => {
      const remotePet = this.remotePets.get(userId);
      if (!remotePet || !icon.active) {
        return;
      }
      icon.x = remotePet.x + this.restIconOffsetX;
      icon.y = remotePet.y - this.restIconOffsetY + restBob;
    });

    this.updateKickToolboxPosition();

    if (this.isHomeViewMode) {
      if (this.localRestIcon) {
        this.localRestIcon.destroy();
        this.localRestIcon = null;
      }
    } else {
      const isLocalIdle = Date.now() - this.lastLocalInteractionAt >= 60000;
      if (isLocalIdle && this.dog) {
        if (!this.localRestIcon && this.scene) {
          this.setDogSleeping();
          this.localRestIcon = createSleepCloud(
            this.scene,
            this.dog.x + this.restIconOffsetX,
            this.dog.y - this.restIconOffsetY + restBob
          );
        }
      } else if (this.localRestIcon) {
        this.localRestIcon.destroy();
        this.localRestIcon = null;
      }

      if (this.localRestIcon && this.localRestIcon.active && this.dog) {
        this.localRestIcon.x = this.dog.x + this.restIconOffsetX;
        this.localRestIcon.y = this.dog.y - this.restIconOffsetY + restBob;
      }
    }

    // A tucked-in pet has its own cloud, by its head.
    if (this.bedtime?.isBusy) this.localRestIcon?.setVisible(false);
    else this.localRestIcon?.setVisible(true);
    this.remoteRestIcons.forEach((icon, userId) => {
      const pet = this.remotePets.get(userId);
      const onSameFloor =
        (this.remotePetFloors.get(userId) ?? 1) === this.currentFloor;
      if (pet && icon.active) icon.setVisible(onSameFloor && pet.visible);
    });

    this.updateStairsArmed();

    if (
      !this.bedtime?.isHopping &&
      !isOnFloor(petFoot(this.dog.x, this.dog.y))
    ) {
      this.dog.body?.setVelocity?.(0, 0);
      this.movePetOutOfDecor(this.dog);
    }
  }

  private syncPetShadow(pet: Phaser.GameObjects.Sprite | null): void {
    if (!pet) return;

    const shadow = (pet as any).shadow as
      | Phaser.GameObjects.Container
      | undefined;
    if (!shadow || !shadow.active) return;

    shadow.x = pet.x - 3;
    shadow.y = pet.y + 10;
  }

  private updateRenderDepths(): void {
    this.updatePetDepth(this.dog);

    this.remotePets.forEach(remotePet => {
      this.updatePetDepth(remotePet);
    });
  }

  private updatePetDepth(pet: Phaser.GameObjects.Sprite | null): void {
    if (!pet || !this.decorLayer) return;

    pet.setDepth(
      pet === this.dog && this.bedtime?.isHopping
        ? this.bedtime.depthWhileHopping()
        : this.decorLayer.depthForPet(pet.x, pet.y, petFoot(pet.x, pet.y))
    );

    const shadow = (pet as any).shadow as
      | Phaser.GameObjects.Container
      | undefined;
    if (shadow && shadow.active) {
      shadow.setDepth(pet.depth - SHADOW_DEPTH_GAP);
    }
  }
}
