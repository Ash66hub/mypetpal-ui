import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import * as Phaser from 'phaser';
import { FLOOR2_STAIRS_ID } from '../../core/decor/decor.service';
import { HOUSE_EXIT, doormatArrival } from './grid/house-exit';
import { petAtFoot } from './grid/room-projection';
import { RoomLayoutSaverService } from './services/layout-saver';
import { ProgressService } from '../../core/progress/progress.service';
import { NEW_PROGRESS } from './progress/game-progress';
import { WORLD_EVENTS, WORLD_SCENE_KEY } from './world/world-scene';
import { HOME_WORLD } from './worlds/world-registry';
import { GameComponentCore } from './game.component.base';

const { FADE_OUT_COMPLETE, FADE_IN_COMPLETE } = Phaser.Cameras.Scene2D.Events;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('GameComponentCore Floor 2, saver and editing guards', () => {
  const stairsItem: any = {
    id: FLOOR2_STAIRS_ID,
    name: 'Floor 2',
    category: 'furniture',
    imagePath: 'assets/decor/v2/furniture/stairs_SE.png',
    levelRequired: 15
  };

  let game: any;
  let dialog: any;
  let closed$: Subject<string | undefined>;
  let petService: any;
  let decorService: any;
  let decorManager: any;
  let gameScene: any;
  let roomMultiplayer: any;
  let settingsService: any;
  let saverService: any;
  let progressService: any;
  let cameraEvents: Record<string, () => void>;

  const fire = (event: string) => {
    const handler = cameraEvents[event];
    delete cameraEvents[event];
    handler();
  };

  beforeEach(() => {
    closed$ = new Subject();
    dialog = {
      open: jasmine
        .createSpy('open')
        .and.callFake(() => ({ afterClosed: () => closed$ }))
    };
    saverService = {
      isBusy: false,
      save: jasmine.createSpy('save'),
      latestPending: jasmine.createSpy('latestPending').and.returnValue(null),
      subscribe: () => () => {}
    };

    progressService = {
      progress: () => NEW_PROGRESS,
      isReady: () => true,
      advance: jasmine.createSpy('advance')
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialog, useValue: dialog },
        { provide: RoomLayoutSaverService, useValue: saverService },
        { provide: ProgressService, useValue: progressService }
      ]
    });

    petService = { setFloor2Room: jasmine.createSpy('setFloor2Room') };
    decorService = {
      currentFloor: { set() {} },
      isRoomLoaded: { set: jasmine.createSpy('setRoomLoaded') },
      getSavedDecor: jasmine.createSpy('getSavedDecor')
    };
    decorManager = {
      findItem: (id: string) =>
        id === FLOOR2_STAIRS_ID
          ? stairsItem
          : {
              id,
              name: id,
              category: 'furniture',
              imagePath: 'assets/decor/v2/furniture/chair_SE.png',
              levelRequired: 1
            },
      setupDecorToolbox: () => ({ setVisible() {}, setPosition() {} }),
      refreshDecorCounts: () => {},
      serializeMultiFloorLayout: () => []
    };
    gameScene = {
      ensureRoomTexture: jasmine
        .createSpy('ensureRoomTexture')
        .and.returnValue(Promise.resolve()),
      setRoomTexture: jasmine.createSpy('setRoomTexture'),
      getWorldCenter: () => ({ x: 1000, y: 1000 })
    };
    roomMultiplayer = {
      initializeRoom: jasmine.createSpy('initializeRoom').and.returnValue([]),
      syncPetPosition: () => {},
      syncDecorChanges: () => {}
    };
    settingsService = {
      saveSettings: jasmine
        .createSpy('saveSettings')
        .and.returnValue({ subscribe() {} })
    };

    game = TestBed.runInInjectionContext(
      () =>
        new GameComponentCore(
          { currentPetStream: { next() {} } } as any,
          petService,
          {} as any,
          {} as any,
          decorService,
          settingsService,
          {} as any,
          {} as any,
          {} as any,
          decorManager,
          roomMultiplayer,
          gameScene,
          { getStepCount: () => 0 } as any,
          {} as any,
          { isCollapsed: () => false } as any,
          { run: (fn: () => void) => fn() } as any
        )
    );

    cameraEvents = {};
    const camera = {
      once: (event: string, handler: () => void) => {
        cameraEvents[event] = handler;
      },
      fadeOut() {},
      fadeIn() {},
      centerOn() {},
      midPoint: { x: 1000, y: 1000 }
    };
    game.scene = {
      cameras: { main: camera },
      input: { setDraggable() {} },
      tweens: { killTweensOf() {} }
    };
    game.dog = {
      x: 1010,
      y: 1020,
      displayHeight: 28,
      setPosition(x: number, y: number) {
        this.x = x;
        this.y = y;
      },
      play: jasmine.createSpy('play')
    };
    game.floorLayouts = {
      1: {
        placements: [
          { decorId: FLOOR2_STAIRS_ID, rotation: 'SE', u: 13.5, v: 13 }
        ],
        unknown: []
      },
      2: { placements: [], unknown: [] }
    };
    game.isInsideFloor = () => true;
    game.currentPet = { petId: 7 };
    game.floor2RoomKey = 'room3';
    game.selectedRoomKey = 'room1';
    game.addDecor = jasmine.createSpy('addDecor');
    localStorage.setItem('userId', '1');
  });

  it('keeps a second stairs drop out while the first is being saved', async () => {
    const save = deferred<any>();
    petService.setFloor2Room.and.returnValue(save.promise);

    game.promptFloor2Room(stairsItem, 1000, 1000);
    closed$.next('room2');
    game.promptFloor2Room(stairsItem, 1100, 1000);

    expect(dialog.open).toHaveBeenCalledTimes(1);

    save.resolve({});
    await flush();
    expect(game.addDecor).toHaveBeenCalledTimes(1);
  });

  it('updates visitor Floor 2 room texture live on Floor2RoomUpdated', async () => {
    game.roomOwnerId = '9';
    game.activeRoomId = '9';
    game.currentFloor = 2;
    game.initRoomMultiplayer();
    const onFloor2RoomUpdated =
      roomMultiplayer.initializeRoom.calls.mostRecent().args[4]
        .onFloor2RoomUpdated;

    onFloor2RoomUpdated('room2');
    await flush();

    expect(game.floor2RoomKey).toBe('room2');
    expect(gameScene.ensureRoomTexture).toHaveBeenCalledWith(
      game.scene,
      'room2'
    );
    expect(gameScene.setRoomTexture).toHaveBeenCalledWith(game.scene, 'room2');
  });

  it('comes back down when stairs are removed during fade in', async () => {
    game.roomOwnerId = '9';
    game.activeRoomId = '9';
    game.initRoomMultiplayer();
    const onDecorUpdated =
      roomMultiplayer.initializeRoom.calls.mostRecent().args[4].onDecorUpdated;

    await game.changeFloor(2);
    fire(FADE_OUT_COMPLETE);
    expect(game.currentFloor).toBe(2);

    game.floorLayouts[1].placements = [];
    onDecorUpdated([]);
    fire(FADE_IN_COMPLETE);
    await flush();
    fire(FADE_OUT_COMPLETE);

    expect(game.currentFloor).toBe(1);
  });

  describe('the delayed settings save', () => {
    beforeEach(() => {
      game.settings = {};
      jasmine.clock().install();
    });
    afterEach(() => jasmine.clock().uninstall());

    it('saves where the pet was, even if the scene has since changed', () => {
      game.currentFloor = 2;
      game.saveUserSettings();

      game.currentFloor = 1;
      game.dog = null;
      game.scene = null;
      game.roomOwnerId = '9';
      jasmine.clock().tick(5000);

      expect(settingsService.saveSettings).toHaveBeenCalledTimes(1);
      const saved = settingsService.saveSettings.calls.mostRecent().args[0];
      expect(saved.lastFloor).toBe(2);
      expect(saved.lastPetX).toBe(1010);
      expect(saved.lastPetY).toBe(1020);
    });

    it('flushes a pending settings save on destroy', () => {
      game.currentFloor = 2;
      game.saveUserSettings();
      game.playerLevelService = { stopRealtimeLevelTracking() {} };
      game.roomSubs = [];

      game.ngOnDestroy();

      expect(settingsService.saveSettings).toHaveBeenCalledTimes(1);
      expect(
        settingsService.saveSettings.calls.mostRecent().args[0].lastFloor
      ).toBe(2);
    });
  });

  it('shows Floor 2 in viewMode when the owner saved upstairs', async () => {
    game.isHomeViewMode = true;
    game.roomOwnerId = '9';
    game.floor2RoomKey = 'room2';
    settingsService.getSettings = () => ({
      toPromise: () =>
        Promise.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 2 })
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy(
      'spawnRemotePetSnapshot'
    );
    game.startSnapshotRoaming = () => {};

    await game.spawnRoomOwnerSnapshotPet();

    expect(game.currentFloor).toBe(2);
    expect(game.remotePetFloors.get('9')).toBe(2);
    expect(gameScene.ensureRoomTexture).toHaveBeenCalledWith(
      game.scene,
      'room2'
    );
    expect(gameScene.setRoomTexture).toHaveBeenCalledWith(game.scene, 'room2');
  });

  it('falls back to Floor 1 in viewMode when owner has no Floor 2 room key', async () => {
    game.isHomeViewMode = true;
    game.roomOwnerId = '9';
    game.floor2RoomKey = null;
    settingsService.getSettings = () => ({
      toPromise: () =>
        Promise.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 2 })
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy(
      'spawnRemotePetSnapshot'
    );
    game.startSnapshotRoaming = () => {};

    await game.spawnRoomOwnerSnapshotPet();

    expect(game.currentFloor).toBe(1);
    expect(game.remotePetFloors.get('9')).toBe(1);
  });

  it('hides remote pet when they move to Floor 2 while viewer is on Floor 1', () => {
    game.roomOwnerId = '9';
    game.activeRoomId = '9';
    game.currentFloor = 1;
    game.initRoomMultiplayer();
    const callbacks = roomMultiplayer.initializeRoom.calls.mostRecent().args[4];
    const remoteSprite = {
      setVisible: jasmine.createSpy('setVisible'),
      shadow: { setVisible: jasmine.createSpy('shadowSetVisible') },
      hoverText: {
        setVisible: jasmine.createSpy('hoverSetVisible'),
        setAlpha: jasmine.createSpy('hoverSetAlpha')
      }
    };

    callbacks.onRemotePetSpawned('9', remoteSprite);
    expect(remoteSprite.setVisible).toHaveBeenCalledWith(true);

    callbacks.onRemotePetMoved('9', 1000, 1000, 2);
    expect(game.remotePetFloors.get('9')).toBe(2);
    expect(remoteSprite.setVisible).toHaveBeenCalledWith(false);
    expect(remoteSprite.shadow.setVisible).toHaveBeenCalledWith(false);
    expect(remoteSprite.hoverText.setVisible).toHaveBeenCalledWith(false);
    expect(remoteSprite.hoverText.setAlpha).toHaveBeenCalledWith(0);
  });

  it('does not overwrite live remote floor state with stale snapshot settings during visit', async () => {
    const settingsDeferred = deferred<any>();
    game.isHomeViewMode = false;
    game.roomOwnerId = '9';
    settingsService.getSettings = () => ({
      toPromise: () => settingsDeferred.promise
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy(
      'spawnRemotePetSnapshot'
    );

    const snapshotPromise = game.spawnRoomOwnerSnapshotPet();
    game.remotePetFloors.set('9', 2);
    settingsDeferred.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 1 });
    await snapshotPromise;

    expect(game.remotePetFloors.get('9')).toBe(2);
    expect(roomMultiplayer.spawnRemotePetSnapshot).not.toHaveBeenCalled();
  });

  it('renders pending local layout instead of fetching stale server data when returning during a slow save (B3)', async () => {
    const pendingRows = [
      { userId: 1, decorId: 'f11', x: 1000, y: 1000, rotation: 'v2:SE', floor: 1 }
    ];
    saverService.latestPending.and.returnValue(pendingRows);
    const showSpy = spyOn<any>(game, 'showRoomDecor').and.returnValue(
      Promise.resolve(true)
    );
    spyOn<any>(game, 'finishRoomLoad');

    game.loadSavedDecor();
    await flush();

    expect(decorService.getSavedDecor).not.toHaveBeenCalled();
    expect(showSpy).toHaveBeenCalledWith(pendingRows);
  });

  it('will not select the stairwell upstairs, since moving it would move the real stairs', () => {
    const select = jasmine.createSpy('select');
    const toast = spyOn(game, 'showToast');
    game.decorEditor = { select };

    game.selectDecor({ stairwell: true, item: stairsItem, placement: {} });

    expect(select).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(
      'Go to the ground floor to change the stairs.'
    );

    game.selectDecor({ item: { id: 'f11' }, placement: { decorId: 'f11' } });
    expect(select).toHaveBeenCalledTimes(1);
  });

  it('blocks R rotation and movement behind an open minigame (M5)', () => {
    const rotateSpy = jasmine.createSpy('rotate');
    game.decorEditor = {
      isDragging: false,
      isMoving: false,
      selected: { item: { id: 'f5' }, placement: { decorId: 'f5', rotation: 'SE', u: 12, v: 12 } },
      rotate: rotateSpy
    };
    game.onMinigameOpened('avoid-the-junk');

    game.onDecorKey(new KeyboardEvent('keydown', { key: 'r' }));
    expect(rotateSpy).not.toHaveBeenCalled();

    const startX = game.dog.x;
    game.moveStep('right');
    expect(game.dog.x).toBe(startX);
  });

  it('restores the toolbox and suppresses camera panning until mouse release when Esc cancels a decor move (L1b)', () => {
    const toolbox = {
      setPosition: jasmine.createSpy('setPosition').and.callFake(() => toolbox),
      setVisible: jasmine.createSpy('setVisible')
    };
    const selected = {
      item: { id: 'f11' },
      placement: { decorId: 'f11', rotation: 'SE', u: 10.5, v: 10.5 }
    };
    game.decorToolbox = toolbox;
    game.decorLayer = { visualOriginHeight: () => 20 };
    game.decorEditor = {
      isDragging: true,
      isMoving: true,
      selected,
      cancel: jasmine.createSpy('cancel').and.callFake(() => {
        game.decorEditor.isDragging = false;
        game.decorEditor.isMoving = false;
      })
    };

    game.onDecorKey(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(game.decorEditor.cancel).toHaveBeenCalled();
    expect(game.suppressPanUntilRelease).toBeTrue();
    expect(toolbox.setVisible).toHaveBeenCalledWith(true);

    game.onGlobalPointerRelease();
    expect(game.suppressPanUntilRelease).toBeFalse();
  });

  describe('open-world multiplayer exit, decor, and chat guards', () => {
    let startWorldSpy: jasmine.Spy;
    let sleepHouseSpy: jasmine.Spy;
    let worldPet: any;
    let mockWorldScene: any;
    let chatServiceSpy: any;

    beforeEach(() => {
      startWorldSpy = jasmine.createSpy('start');
      sleepHouseSpy = jasmine.createSpy('sleep');
      worldPet = { x: 200, y: 300 };
      mockWorldScene = {
        events: { on() {} },
        input: { keyboard: { enabled: true } },
        chatBubbles: [],
        getPet: () => worldPet,
        getPetPosition: () => null,
        setJoystick() {}
      };
      game.game = {
        scene: {
          scenes: [game.scene, mockWorldScene],
          getScene: (key: string) =>
            key === 'WorldScene' ? mockWorldScene : game.scene,
          sleep: sleepHouseSpy,
          start: startWorldSpy,
          stop: jasmine.createSpy('stop'),
          wake: jasmine.createSpy('wake')
        }
      };
      chatServiceSpy = {
        renderChatBubble: jasmine.createSpy('renderChatBubble')
      };
      game.chatService = chatServiceSpy;
      roomMultiplayer.sendChatMessage = jasmine.createSpy('sendChatMessage');
      roomMultiplayer.syncPetPosition = jasmine.createSpy('syncPetPosition');
      roomMultiplayer.reportActivity = () => Promise.resolve();
      game.backgroundMusicService = { unlockPlayback() {}, applyPreferences() {} };
      game.scene.anims = { exists: () => false };
      game.activeRoomId = '1';
      game.currentFloor = 1;
    });

    const stepOutFromDoormat = (immediate = false) => {
      const arrival = doormatArrival();
      const pos = petAtFoot({ u: arrival.u, v: HOUSE_EXIT.v - 0.1 });
      game.dog.setPosition(pos.x, pos.y);
      game.moveStep('down-left', immediate);
    };

    it('blocks leaving the house with a toast when another pet is in the house, and allows leaving once alone', () => {
      const toastSpy = spyOn(game, 'showToast');
      game.remotePets.set('2', { x: 1000, y: 1000 } as any);

      stepOutFromDoormat();

      expect(toastSpy).toHaveBeenCalledTimes(1);
      expect(toastSpy).toHaveBeenCalledWith(
        'Meadow unavailable while hosting.'
      );
      expect(game.isOutside).toBeFalse();
      expect(game.isWorldTransitioning).toBeFalse();
      expect(startWorldSpy).not.toHaveBeenCalled();

      // Holding the key does not spam the toast every frame.
      stepOutFromDoormat();
      expect(toastSpy).toHaveBeenCalledTimes(1);

      // Releasing input re-arms the toast if still hosting.
      game.pressedArrowKeys.clear();
      game.currentJoystickDirection = null;
      game.isExitBlockedUntilRelease = false;
      stepOutFromDoormat();
      expect(toastSpy).toHaveBeenCalledTimes(2);

      // Once the guest leaves, walking out over the doormat transitions outside.
      game.remotePets.clear();
      stepOutFromDoormat();
      expect(game.isWorldTransitioning).toBeTrue();
      fire(FADE_OUT_COMPLETE);
      expect(game.isOutside).toBeTrue();
      expect(sleepHouseSpy).toHaveBeenCalledWith('GameScene');
      expect(startWorldSpy).toHaveBeenCalled();
    });

    it('says how much EXP a mini-game gave, and owns up if it was not saved', async () => {
      game.game.scene.resume = () => {};
      const toastSpy = spyOn(game, 'showToast');
      game.handleMinigameClosed({ exp: Promise.resolve(14) });
      await flush();
      expect(toastSpy).toHaveBeenCalledOnceWith('You earned 14 EXP!', '⭐');

      toastSpy.calls.reset();
      game.handleMinigameClosed({ exp: Promise.resolve(0) });
      await flush();
      expect(toastSpy).not.toHaveBeenCalled();

      game.handleMinigameClosed({ exp: Promise.reject(new Error('offline')) });
      await flush();
      expect(toastSpy.calls.mostRecent().args[0]).toContain('Could not save');
    });

    describe('going back to where the pet was', () => {
      const elsewhere = { ...HOME_WORLD, id: 'elsewhere' };
      const place = { kind: 'world', world: elsewhere, x: 320, y: 480 };
      const lastSaved = () =>
        settingsService.saveSettings.calls.mostRecent().args[0];

      beforeEach(() => {
        game.settings = {};
        localStorage.setItem('id', 'u1');
        localStorage.removeItem('firstTimeTutorialPendingFor');
        decorService.isRoomLoaded = Object.assign(() => true, { set() {} });
        game.movePetsOutOfDecor = () => {};
        game.applyTutorialStepFocus = () => {};
        game.updateCameraFollow = () => {};
        game.gameTutorialService.getHiddenSpotStyles = () => ({});
        mockWorldScene.getPetPosition = () => ({ x: 200, y: 300 });
        mockWorldScene.freeze = () => {};
        mockWorldScene.sys = { isActive: () => true };
        mockWorldScene.fadeOutThen = (_ms: number, done: () => void) => done();
      });

      afterEach(() => {
        localStorage.removeItem('id');
        localStorage.removeItem('firstTimeTutorialPendingFor');
        localStorage.removeItem('firstTimeTutorialCompleted:u1');
      });

      it('knows where that was from the saved settings', () => {
        game.settings = {
          lastLocation: 'world',
          lastWorldId: HOME_WORLD.id,
          lastWorldX: 320,
          lastWorldY: 480
        };
        expect(game.savedPlaceOutside()).toEqual({
          kind: 'world',
          world: HOME_WORLD,
          x: 320,
          y: 480
        });
        game.settings.lastWorldId = 'a-world-that-was-removed';
        expect(game.savedPlaceOutside().world).toBe(HOME_WORLD);
        game.settings.lastLocation = 'house';
        expect(game.savedPlaceOutside()).toBeNull();
      });

      it('goes straight there once the house has loaded', () => {
        game.isGameLoading = true;
        game.placeToReturnTo = place;
        game.finishRoomLoad();

        const data = startWorldSpy.calls.mostRecent().args[1];
        expect(data.world).toBe(elsewhere);
        expect(data.spawn).toEqual(jasmine.objectContaining({ x: 320, y: 480 }));
        expect(game.isOutside).toBeTrue();
        expect(game.placeToReturnTo).toBeNull();
      });

      it('still saves that place while home is only showing for a moment', () => {
        game.placeToReturnTo = place;
        game.saveUserSettings(0);
        expect(lastSaved()).toEqual(
          jasmine.objectContaining({
            lastLocation: 'world',
            lastWorldId: 'elsewhere',
            lastWorldX: 320,
            lastWorldY: 480
          })
        );
      });

      it('stays in if another pet is visiting', () => {
        spyOn(game, 'showToast');
        game.isGameLoading = true;
        game.placeToReturnTo = place;
        game.remotePets.set('2', { x: 1000, y: 1000 } as any);
        game.finishRoomLoad();

        expect(game.isOutside).toBeFalse();
        expect(game.isGameLoading).toBeFalse();
        expect(game.placeToReturnTo).toBeNull();
      });

      it('comes home for the tutorial, then goes back', () => {
        game.isGameLoading = false;
        game.isOutside = true;
        game.currentWorld = elsewhere;
        game.onReplayTutorialRequested();
        expect(game.isOutside).toBeFalse();
        expect(game.showTutorial).toBeTrue();
        fire(FADE_IN_COMPLETE);

        game.completeTutorial();
        fire(FADE_OUT_COMPLETE);
        const data = startWorldSpy.calls.mostRecent().args[1];
        expect(data.world).toBe(elsewhere);
        expect(data.spawn).toEqual(jasmine.objectContaining({ x: 200, y: 300 }));
      });

      it('goes back upstairs if the tutorial was started there', () => {
        game.isGameLoading = false;
        const applyFloor = spyOn(game, 'applyFloor').and.callFake(
          (floor: 1 | 2) => (game.currentFloor = floor)
        );
        game.currentFloor = 2;
        game.onReplayTutorialRequested();
        game.applyFloor(1);
        game.completeTutorial();
        expect(applyFloor.calls.mostRecent().args).toEqual([2]);
        expect(startWorldSpy).not.toHaveBeenCalled();
      });

      it('waits for a mini-game to close before going', () => {
        game.game.scene.resume = () => {};
        game.isGameLoading = false;
        game.placeToReturnTo = place;
        game.activeMinigame = 'avoid-the-junk';
        game.finishRoomLoad();
        expect(game.placeToReturnTo).toBe(place);

        game.handleMinigameClosed({ exp: Promise.resolve(0) });
        fire(FADE_OUT_COMPLETE);
        expect(startWorldSpy.calls.mostRecent().args[1].world).toBe(elsewhere);
      });

      it('starts a tutorial asked for during a cutscene once that is over', () => {
        const toast = spyOn(game, 'showToast');
        const handlers: Record<string, () => void> = {};
        mockWorldScene.events = {
          on: (event: string, handler: () => void) =>
            (handlers[event] = handler)
        };
        game.bindWorldSceneEvents();
        game.isGameLoading = false;
        game.isOutside = true;
        mockWorldScene.isInCutscene = true;
        game.onReplayTutorialRequested();
        expect(toast).toHaveBeenCalled();
        expect(game.isOutside).toBeTrue();

        mockWorldScene.isInCutscene = false;
        handlers[WORLD_EVENTS.Ready]();
        expect(game.showTutorial).toBeTrue();
        expect(game.placeToReturnTo?.kind).toBe('world');
      });

      it('keeps a volume of 0, and leaves settings alone if they never loaded', () => {
        game.settings = { musicVolume: 0, soundVolume: 0 };
        game.saveUserSettings(0);
        expect(lastSaved().musicVolume).toBe(0);
        expect(lastSaved().soundVolume).toBe(0);

        settingsService.saveSettings.calls.reset();
        game.settings = null;
        game.saveUserSettings(0);
        expect(settingsService.saveSettings).not.toHaveBeenCalled();
      });

      it('remembers where the pet is in the house for a rebuilt game', () => {
        game.dog.x = 1234;
        game.dog.y = 987;
        game.saveUserSettings(0);
        expect(game.settings.lastPetX).toBe(1234);
        expect(game.settings.lastPetY).toBe(987);
      });

      it('leaves a later stage that was reset, but stays put otherwise', () => {
        const later = { ...elsewhere, story: { id: 'later' } };
        game.isOutside = true;
        game.currentWorld = later;
        game.leaveResetWorld('another');
        expect(game.placeToReturnTo).toBeNull();

        game.leaveResetWorld('later');
        game.saveUserSettings(0);
        expect(lastSaved().lastWorldId).toBe(HOME_WORLD.id);

        game.placeToReturnTo = null;
        game.currentWorld = HOME_WORLD;
        game.leaveResetWorld(HOME_WORLD.story!.id);
        expect(game.placeToReturnTo).toBeNull();
      });

      it('saves the latest position as the page closes', () => {
        settingsService.saveSettingsOnUnload = jasmine.createSpy('onUnload');
        game.isOutside = true;
        game.saveBeforeLeaving();
        expect(
          settingsService.saveSettingsOnUnload.calls.mostRecent().args[0]
        ).toEqual(
          jasmine.objectContaining({
            lastLocation: 'world',
            lastWorldX: 200,
            lastWorldY: 300
          })
        );
      });
    });

    describe("at a world's exit", () => {
      const card = { icon: '', title: '', message: '', action: '' };

      beforeEach(() => {
        mockWorldScene.freeze = jasmine.createSpy('freeze');
        mockWorldScene.fadeOutThen = (_ms: number, done: () => void) => done();
        mockWorldScene.returnFromExit = jasmine.createSpy('returnFromExit');
        game.isOutside = true;
      });

      it('goes on to the world it leads to', () => {
        game.story.enter({
          ...HOME_WORLD,
          id: 'elsewhere',
          exit: { leadsTo: HOME_WORLD.id, card }
        });
        game.story.reachExit();
        game.leaveExit();

        expect(game.story.exitCard()).toBeNull();
        const [key, data] = startWorldSpy.calls.mostRecent().args;
        expect(key).toBe(WORLD_SCENE_KEY);
        expect(data.world).toBe(HOME_WORLD);
        expect(game.isWorldTransitioning).toBeFalse();
      });

      it('comes back if it leads nowhere yet', () => {
        game.story.enter({ ...HOME_WORLD, exit: { card } });
        game.story.reachExit();
        game.leaveExit();

        expect(mockWorldScene.returnFromExit).toHaveBeenCalled();
        expect(startWorldSpy).not.toHaveBeenCalled();
      });
    });

    it('aborts leaving mid-fade if another pet joins the house before fade-out completes', () => {
      const toastSpy = spyOn(game, 'showToast');
      const fadeInSpy = spyOn(game.scene.cameras.main, 'fadeIn');

      stepOutFromDoormat();
      expect(game.isWorldTransitioning).toBeTrue();

      game.remotePets.set('3', { x: 1005, y: 1005 } as any);
      fire(FADE_OUT_COMPLETE);

      expect(game.isOutside).toBeFalse();
      expect(game.isWorldTransitioning).toBeFalse();
      expect(fadeInSpy).toHaveBeenCalled();
      expect(startWorldSpy).not.toHaveBeenCalled();
      expect(toastSpy).toHaveBeenCalledWith(
        'Meadow unavailable while hosting.'
      );
    });

    it('ignores decor drag, drop, and keyboard shortcuts while outside or transitioning', () => {
      const startNewSpy = jasmine.createSpy('startNew');
      const dropSpy = jasmine.createSpy('drop');
      const rotateSpy = jasmine.createSpy('rotateDrag');
      game.decorService.isRoomLoaded = () => true;
      game.decorLayer = { all: [] };
      game.decorEditor = {
        isDragging: true,
        isMoving: false,
        selected: null,
        startNew: startNewSpy,
        moveTo: () => true,
        drop: dropSpy,
        rotateDrag: rotateSpy,
        cancel: jasmine.createSpy('cancel')
      };
      game.isOutside = true;

      const dragEvent = new CustomEvent('decor-drag-move', {
        detail: { item: { id: 'f11', name: 'Chair', category: 'furniture' }, clientX: 200, clientY: 200 }
      });
      const dropEvent = new CustomEvent('decor-touch-drop', {
        detail: { item: { id: 'f11', name: 'Chair', category: 'furniture' }, clientX: 200, clientY: 200 }
      });

      game.onDecorDragMove(dragEvent);
      game.onTouchDrop(dropEvent);
      game.onDecorKey(new KeyboardEvent('keydown', { key: 'r' }));

      expect(startNewSpy).not.toHaveBeenCalled();
      expect(dropSpy).not.toHaveBeenCalled();
      expect(rotateSpy).not.toHaveBeenCalled();
      expect(game.addDecor).not.toHaveBeenCalled();
    });

    it('keeps chat local while outside and skips spawning frozen bubbles on the sleeping house scene', () => {
      game.initRoomMultiplayer();
      const callbacks =
        roomMultiplayer.initializeRoom.calls.mostRecent().args[4];
      game.isOutside = true;

      game.talk('Hello meadow!');

      expect(roomMultiplayer.sendChatMessage).not.toHaveBeenCalled();
      expect(chatServiceSpy.renderChatBubble).toHaveBeenCalledWith(
        'Hello meadow!',
        worldPet,
        mockWorldScene.chatBubbles,
        mockWorldScene
      );

      chatServiceSpy.renderChatBubble.calls.reset();
      callbacks.onRemoteChatReceived('2', 'Hey from inside!', { x: 1000, y: 1000 });
      expect(chatServiceSpy.renderChatBubble).not.toHaveBeenCalled();
    });
  });
});
