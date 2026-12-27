import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import * as Phaser from 'phaser';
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

describe('GameComponentCore Floor 2', () => {
  const stairsItem: any = { id: 'f105', name: 'Floor 2' };
  const stairs: any = { x: 1000, y: 1000 };

  let game: any;
  let dialog: any;
  let closed$: Subject<string | undefined>;
  let petService: any;
  let decorManager: any;
  let gameScene: any;
  let roomMultiplayer: any;
  let settingsService: any;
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
    TestBed.configureTestingModule({
      providers: [{ provide: MatDialog, useValue: dialog }]
    });

    petService = { setFloor2Room: jasmine.createSpy('setFloor2Room') };
    decorManager = {
      findStairs: jasmine.createSpy('findStairs').and.returnValue(stairs),
      selectDecor: jasmine.createSpy('selectDecor'),
      setupDecorToolbox: () => ({ setVisible() {}, setPosition() {} }),
      getStairsArrival: () => ({ x: 1000, y: 1000 }),
      applyFloorVisibility: () => {},
      refreshDecorCounts: () => {},
      clearAllDecor: () => {},
      restoreDecorSnapshot: () => {}
    };
    gameScene = {
      ensureRoomTexture: jasmine
        .createSpy('ensureRoomTexture')
        .and.returnValue(Promise.resolve()),
      setRoomTexture: jasmine.createSpy('setRoomTexture')
    };
    roomMultiplayer = {
      initializeRoom: jasmine.createSpy('initializeRoom').and.returnValue([]),
      syncPetPosition: () => {}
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
          {
            currentFloor: { set() {} },
            isRoomLoaded: { set() {} }
          } as any,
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
    game.decorSprites = { getChildren: () => [] };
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
      roomMultiplayer.initializeRoom.calls.mostRecent().args[4].onFloor2RoomUpdated;

    onFloor2RoomUpdated('room2');
    await flush();

    expect(game.floor2RoomKey).toBe('room2');
    expect(gameScene.ensureRoomTexture).toHaveBeenCalledWith(game.scene, 'room2');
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

    decorManager.findStairs.and.returnValue(null);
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
      expect(settingsService.saveSettings.calls.mostRecent().args[0].lastFloor).toBe(2);
    });
  });

  it('shows Floor 2 in viewMode when the owner saved upstairs', async () => {
    game.isHomeViewMode = true;
    game.roomOwnerId = '9';
    game.floor2RoomKey = 'room2';
    game.gameScene.getWorldCenter = () => ({ x: 1000, y: 1000 });
    settingsService.getSettings = () => ({
      toPromise: () => Promise.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 2 })
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy('spawnRemotePetSnapshot');
    game.startSnapshotRoaming = () => {};

    await game.spawnRoomOwnerSnapshotPet();

    expect(game.currentFloor).toBe(2);
    expect(game.remotePetFloors.get('9')).toBe(2);
    expect(gameScene.ensureRoomTexture).toHaveBeenCalledWith(game.scene, 'room2');
    expect(gameScene.setRoomTexture).toHaveBeenCalledWith(game.scene, 'room2');
  });

  it('falls back to Floor 1 in viewMode when owner has no Floor 2 room key', async () => {
    game.isHomeViewMode = true;
    game.roomOwnerId = '9';
    game.floor2RoomKey = null;
    game.gameScene.getWorldCenter = () => ({ x: 1000, y: 1000 });
    settingsService.getSettings = () => ({
      toPromise: () => Promise.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 2 })
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy('spawnRemotePetSnapshot');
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
    game.gameScene.getWorldCenter = () => ({ x: 1000, y: 1000 });
    settingsService.getSettings = () => ({
      toPromise: () => settingsDeferred.promise
    });
    roomMultiplayer.spawnRemotePetSnapshot = jasmine.createSpy('spawnRemotePetSnapshot');

    const snapshotPromise = game.spawnRoomOwnerSnapshotPet();
    game.remotePetFloors.set('9', 2);
    settingsDeferred.resolve({ lastPetX: 1015, lastPetY: 1025, lastFloor: 1 });
    await snapshotPromise;

    expect(game.remotePetFloors.get('9')).toBe(2);
    expect(roomMultiplayer.spawnRemotePetSnapshot).not.toHaveBeenCalled();
  });

  it('skips setDraggable for non-interactive decor sprites when deselecting', () => {
    const setDraggable = jasmine.createSpy('setDraggable');
    game.scene.input.setDraggable = setDraggable;
    const interactiveSprite = { input: { draggable: true } };
    const visitorSprite = { input: null };
    game.decorSprites = { getChildren: () => [interactiveSprite, visitorSprite] };

    game.deselectDecor();

    expect(setDraggable).toHaveBeenCalledTimes(1);
    expect(setDraggable).toHaveBeenCalledWith(interactiveSprite, false);
  });
});
