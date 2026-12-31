import { Subject } from 'rxjs';
import { LayoutSaver } from './layout-saver';

describe('LayoutSaver', () => {
  let requests: Array<{ rows: any[]; done: Subject<void> }>;
  let sentRevisions: number[];
  let saved: jasmine.Spy;
  let failed: jasmine.Spy;
  let idle: jasmine.Spy;
  let saver: LayoutSaver;
  const layout = (n: number) => [
    { userId: 1, decorId: 'p1', x: n, y: 0, rotation: 'v2:SE' }
  ];

  beforeEach(() => {
    jasmine.clock().install();
    requests = [];
    sentRevisions = [];
    saved = jasmine.createSpy('saved');
    failed = jasmine.createSpy('failed');
    idle = jasmine.createSpy('idle');
    saver = new LayoutSaver(
      ({ rows, revision }) => {
        sentRevisions.push(revision!);
        const done = new Subject<void>();
        requests.push({ rows, done });
        return done;
      },
      saved,
      failed,
      idle,
      { timeoutMs: 2000, maxRetries: 1, retryDelayMs: 200 }
    );
  });

  afterEach(() => {
    jasmine.clock().uninstall();
  });

  it('sends one at a time, then only the newest', () => {
    for (const n of [1, 2, 3, 4]) saver.save(1, layout(n));
    expect(requests.length).toBe(1);
    requests[0].done.complete();
    expect(requests.length).toBe(2);
    expect(requests[1].rows).toEqual(layout(4));
    requests[1].done.complete();
    expect(idle).toHaveBeenCalledTimes(1);
    expect(saver.isBusy).toBeFalse();
  });

  it('carries on immediately with the newer layout after a failure', () => {
    saver.save(1, layout(1));
    saver.save(1, layout(2));
    requests[0].done.error(new Error('offline'));
    expect(requests.length).toBe(2);
    expect(requests[1].rows).toEqual(layout(2));
  });

  it('times out a hung request, retries once, and then settles to idle instead of hanging forever (B2)', () => {
    saver.save(1, layout(3));
    expect(requests.length).toBe(1);
    expect(saver.isBusy).toBeTrue();

    // First request never answers -> times out at 2000ms and schedules retry at +200ms
    jasmine.clock().tick(2000);
    expect(requests.length).toBe(1);
    jasmine.clock().tick(200);
    expect(requests.length).toBe(2);
    expect(requests[1].rows).toEqual(layout(3));

    // If retry succeeds, layout is saved!
    requests[1].done.complete();
    expect(saved).toHaveBeenCalledTimes(1);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(saver.isBusy).toBeFalse();
    expect(saver.latestPending(1)).toBeNull();
  });

  it('reports failure and exits busy state if both attempt and retry hang (B2)', () => {
    saver.save(1, layout(5));
    jasmine.clock().tick(2200); // timeout + retry delay
    expect(requests.length).toBe(2);
    jasmine.clock().tick(2000); // second timeout
    expect(failed).toHaveBeenCalledTimes(1);
    expect(idle).toHaveBeenCalledTimes(1);
    expect(saver.isBusy).toBeFalse();
    // Keeps unsaved layout available until next save succeeds
    expect(saver.latestPending(1)).toEqual(layout(5));
  });

  it('retries with the same revision, so the server still ranks it correctly', () => {
    saver.save(1, layout(3));
    jasmine.clock().tick(2200);
    expect(sentRevisions.length).toBe(2);
    expect(sentRevisions[1]).toBe(sentRevisions[0]);
  });

  it('numbers every save so the server can drop a stale one', () => {
    saver.save(1, layout(1));
    saver.save(1, layout(2));
    saver.save(1, layout(3));
    requests[0].done.complete();
    expect(sentRevisions.length).toBe(2);
    expect(sentRevisions[1]).toBeGreaterThan(sentRevisions[0]);
    expect(sentRevisions.every(n => Number.isFinite(n))).toBeTrue();
  });

  it('treats a 409 as "a newer layout is already saved": no retry, no error', () => {
    saver.save(1, layout(1));
    requests[0].done.error({ status: 409 });
    jasmine.clock().tick(5000);
    expect(requests.length).toBe(1);
    expect(failed).not.toHaveBeenCalled();
    expect(saver.isBusy).toBeFalse();
    expect(saver.latestPending(1)).toBeNull();
  });

  it('does not treat other errors as superseded', () => {
    saver.save(1, layout(1));
    requests[0].done.error({ status: 500 });
    jasmine.clock().tick(300);
    expect(requests.length).toBe(2);
  });

  it('exposes the newest pending layout and flushes it on unload during a slow save (B2 & B3)', () => {
    saver.save(1, layout(1));
    saver.save(1, layout(2));
    saver.save(1, layout(3));

    // While request #1 is slow in-flight, latestPending returns #3 (not #1 or null)
    expect(saver.latestPending(1)).toEqual(layout(3));
    expect(saver.latestPending(999)).toBeNull();

    const flushed: any[] = [];
    expect(saver.flushPending(p => flushed.push(p.rows))).toBeTrue();
    expect(flushed).toEqual([layout(3)]);
  });
});
