import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import * as Phaser from 'phaser';
import { FLOOR2_STAIRS_ID } from '../../core/decor/decor.service';
import { HOUSE_EXIT, doormatArrival } from './grid/house-exit';
import { petAtFoot } from './grid/room-projection';
import { RoomLayoutSaverService } from './services/layout-saver';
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

    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialog, useValue: dialog },
        { provide: RoomLayoutSaverService, useValue: saverService }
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
    beforeEach(() => jasmine.clock().install());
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
        "You can't go outside while another pet is in the house."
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
        "You can't go outside while another pet is in the house."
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
