import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting
} from '@angular/common/http/testing';
import { DecorService } from './decor.service';

describe('DecorService saving', () => {
  let service: DecorService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(DecorService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends the revision header only when given one', () => {
    service.saveDecor(1, []).subscribe();
    const plain = http.expectOne(req => req.url.includes('decor?userId=1'));
    expect(plain.request.headers.has('X-Layout-Revision')).toBeFalse();
    plain.flush(null);

    service.saveDecor(1, [], 42).subscribe();
    const numbered = http.expectOne(req => req.url.includes('decor?userId=1'));
    expect(numbered.request.headers.get('X-Layout-Revision')).toBe('42');
    numbered.flush(null);
  });

  describe('flushing on unload', () => {
    let fetchSpy: jasmine.Spy;

    beforeEach(() => {
      fetchSpy = spyOn(window, 'fetch').and.returnValue(
        Promise.resolve(new Response(null, { status: 200 }))
      );
    });

    const row = (n: number) => ({
      userId: 1,
      decorId: 'f11',
      x: n,
      y: n,
      rotation: 'v2:SE'
    });

    it('sends the token and revision, and survives the page closing', () => {
      service.flushDecorKeepalive(1, [row(1)], 'tok', 7);
      const [, init] = fetchSpy.calls.mostRecent().args;
      expect(init.keepalive).toBeTrue();
      expect(init.headers['Authorization']).toBe('Bearer tok');
      expect(init.headers['X-Layout-Revision']).toBe('7');
    });

    it('still sends a room too big for keepalive, just without it', () => {
      const big = Array.from({ length: 1200 }, (_, n) => row(n));
      service.flushDecorKeepalive(1, big, 'tok', 7);
      const [, init] = fetchSpy.calls.mostRecent().args;
      expect(init.body.length).toBeGreaterThan(60_000);
      expect(init.keepalive).toBeFalse();
    });
  });
});
