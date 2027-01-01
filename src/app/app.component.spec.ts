import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd } from '@angular/router';
import { EMPTY, Subject, of } from 'rxjs';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  let open: jasmine.Spy;
  let events: Subject<NavigationEnd>;
  let canInstall: ReturnType<typeof signal<boolean>>;

  const goTo = (url: string) => {
    events.next(new NavigationEnd(1, url, url));
    TestBed.tick();
  };

  beforeEach(() => {
    open = jasmine.createSpy('open');
    events = new Subject();
    canInstall = signal(true);
    const app = TestBed.runInInjectionContext(
      () =>
        new AppComponent(
          { events } as any,
          { currentUserStream: EMPTY } as any,
          { checkServerHealth: () => of(true) } as any,
          { open } as any,
          {} as any,
          { isEnabled: false } as any,
          {} as any,
          { shouldShowInstallOption: canInstall } as any
        )
    );
    app.ngOnInit();
    TestBed.tick();
  });

  it('does not offer to install the app to a player who is still logged in', () => {
    goTo('/game');
    goTo('/profile');
    expect(open).not.toHaveBeenCalled();
  });

  it('offers once each time someone comes to log in', () => {
    goTo('/login');
    canInstall.set(false);
    TestBed.tick();
    canInstall.set(true);
    TestBed.tick();
    expect(open).toHaveBeenCalledTimes(1);

    goTo('/game');
    expect(open).toHaveBeenCalledTimes(1);
    goTo('/login');
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('offers as soon as the browser allows it, if that is later', () => {
    canInstall.set(false);
    goTo('/login');
    expect(open).not.toHaveBeenCalled();
    canInstall.set(true);
    TestBed.tick();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
