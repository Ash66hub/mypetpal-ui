import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { environment } from '../../../environments/environment';
import { GameProgress } from '../../mypetpal/game/progress/game-progress';
import { LoginStreamService } from '../login/login-service/login-stream.service';
import { ProgressService } from './progress.service';

const urlFor = (userId: number) =>
  `${environment.apiUrl}api/Progress/${userId}`;
const WOOD = `${urlFor(7)}/bag/wood`;
const MEADOW = `${urlFor(7)}/stories/meadow`;
const flushPromises = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
const settle = () => new Promise(resolve => setTimeout(resolve));
const meadow = (step: string, wood = 0): GameProgress => ({
  stories: { meadow: step },
  bag: { wood }
});

describe('ProgressService', () => {
  let service: ProgressService;
  let http: HttpTestingController;
  let loggedOut$: Subject<void>;

  beforeEach(async () => {
    loggedOut$ = new Subject();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: LoginStreamService, useValue: { loggedOut$ } }
      ]
    });
    service = TestBed.inject(ProgressService);
    http = TestBed.inject(HttpTestingController);
    const loaded = service.load(7);
    http.expectOne(urlFor(7)).flush(meadow('RingReturned', 2));
    await loaded;
  });

  afterEach(() => http.verify());

  it('loads the saved progress', () => {
    expect(service.isReady()).toBeTrue();
    expect(service.progress()).toEqual(meadow('RingReturned', 2));
  });

  it('shows changes at once, and sends them one at a time, in order', async () => {
    service.collect('wood');
    service.advance('meadow', 'HasMap');
    expect(service.progress().bag).toEqual({ wood: 3, 'borrowed-map': 1 });

    http.expectNone(MEADOW);
    http.expectOne(WOOD).flush(meadow('RingReturned', 3));
    await settle();
    expect(service.progress().stories).toEqual({ meadow: 'HasMap' });
    const request = http.expectOne(MEADOW);
    expect(request.request.body).toEqual({ stepId: 'HasMap' });
    request.flush(meadow('HasMap', 3));
  });

  it('keeps changes that did not get through, to send again', async () => {
    service.collect('wood');
    const first = http.expectOne(WOOD);
    first.error(new ProgressEvent('error'));
    await settle();
    expect(service.progress().bag.wood).toBe(3);
    service.collect('wood');
    const again = http.expectOne(WOOD);
    expect(again.request.body.requestId).toBe(first.request.body.requestId);
    again.flush(meadow('RingReturned', 3));
    await settle();
    const second = http.expectOne(WOOD);
    expect(second.request.body.requestId).not.toBe(
      first.request.body.requestId
    );
    second.flush(meadow('RingReturned', 4));
    await settle();
    expect(service.progress().bag.wood).toBe(4);
  });

  it('goes back to what is saved if a change is refused', async () => {
    service.advance('meadow', 'HasMap');
    http
      .expectOne(MEADOW)
      .flush('No.', { status: 409, statusText: 'Conflict' });
    await settle();
    http.expectOne(urlFor(7)).flush(meadow('NeedsTreat', 1));
    await settle();
    expect(service.progress()).toEqual(meadow('NeedsTreat', 1));
  });

  it('shows a confirmed step only once the API agrees', async () => {
    const built = service.advanceConfirmed('meadow', 'HasMap');
    expect(service.progress().stories).toEqual({ meadow: 'RingReturned' });
    http.expectOne(MEADOW).flush(meadow('HasMap'));
    await built;
    expect(service.progress().stories).toEqual({ meadow: 'HasMap' });
  });

  it("passes on the API's reason for refusing a confirmed step", async () => {
    const built = service.advanceConfirmed('meadow', 'HasMap');
    http
      .expectOne(MEADOW)
      .flush('You need 10 wood.', { status: 409, statusText: 'Conflict' });
    await expectAsync(built).toBeRejectedWithError('You need 10 wood.');
  });

  it('starts the latest story again, after saving what was waiting', async () => {
    service.collect('wood');
    const reset = service.resetLatestStory('meadow');
    http.expectOne(WOOD).flush(meadow('RingReturned', 3));
    await settle();
    const request = http.expectOne(
      `${urlFor(7)}/stories/latest?expected=meadow`
    );
    expect(request.request.method).toBe('DELETE');
    request.flush({ stories: {}, bag: {} });
    await reset;
    expect(service.progress()).toEqual({ stories: {}, bag: {} });
  });

  it('jumps to a step in developer mode, showing what the API says it did', async () => {
    const jump = service.jumpTo('beach', 'MetPepper');
    const request = http.expectOne(`${urlFor(7)}/debug/jump`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({
      storyId: 'beach',
      stepId: 'MetPepper'
    });
    const jumped = {
      stories: { meadow: 'Crossed', beach: 'MetPepper' },
      bag: { boat: 1 }
    };
    request.flush(jumped);
    await jump;
    expect(service.progress()).toEqual(jumped);
  });

  it('does not leave anyone waiting, or build later, if there is no connection', async () => {
    const built = service.advanceConfirmed('meadow', 'HasMap');
    http.expectOne(MEADOW).error(new ProgressEvent('error'));
    await expectAsync(built).toBeRejected();
    service.collect('wood');
    http.expectOne(WOOD).flush(meadow('RingReturned', 3));
  });

  it('sends nothing while logged out, and the rest on coming back', async () => {
    jasmine.clock().install();
    try {
      service.collect('wood');
      loggedOut$.next();
      http.expectOne(WOOD).error(new ProgressEvent('error'));
      await flushPromises();
      jasmine.clock().tick(120_000);
      http.expectNone(WOOD);

      void service.load(7);
      http.expectOne(urlFor(7)).flush(meadow('RingReturned', 2));
      await flushPromises();
      http.expectOne(WOOD).flush(meadow('RingReturned', 3));
      await flushPromises();
      expect(service.progress().bag.wood).toBe(3);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('keeps trying to load until it works', async () => {
    jasmine.clock().install();
    try {
      void service.load(8);
      http.expectOne(urlFor(8)).error(new ProgressEvent('error'));
      await flushPromises();
      expect(service.isReady()).toBeFalse();
      jasmine.clock().tick(2_000);
      http.expectOne(urlFor(8)).flush(meadow('HasMap', 1));
      await flushPromises();
      expect(service.isReady()).toBeTrue();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it("starts afresh for another player, ignoring the first one's reply", async () => {
    service.collect('wood');
    const loaded = service.load(8);
    expect(service.isReady()).toBeFalse();
    http.expectOne(WOOD).flush(meadow('RingReturned', 3));
    http.expectOne(urlFor(8)).flush({ stories: {}, bag: {} });
    await loaded;
    expect(service.progress()).toEqual({ stories: {}, bag: {} });
  });
});
