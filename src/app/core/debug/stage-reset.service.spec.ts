import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import {
  GameProgress,
  NEW_PROGRESS
} from '../../mypetpal/game/progress/game-progress';
import { SnackbarService } from '../../shared/snackbar/snackbar.service';
import { ProgressService } from '../progress/progress.service';
import { StageResetService } from './stage-reset.service';

describe('StageResetService', () => {
  let progress: ReturnType<typeof signal<GameProgress>>;
  let resetLatestStory: jasmine.Spy;
  let jumpTo: jasmine.Spy;
  let open: jasmine.Spy;
  let snackbar: jasmine.Spy;
  let service: StageResetService;

  const answer = (isConfirmed: boolean) =>
    open.and.returnValue({ afterClosed: () => of(isConfirmed) });

  beforeEach(() => {
    localStorage.setItem('userId', '7');
    progress = signal<GameProgress>({ stories: { meadow: 'HasMap' }, bag: {} });
    resetLatestStory = jasmine.createSpy('resetLatestStory').and.resolveTo();
    jumpTo = jasmine.createSpy('jumpTo').and.resolveTo();
    open = jasmine.createSpy('open');
    snackbar = jasmine.createSpy('snackbar');
    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialog, useValue: { open } },
        {
          provide: ProgressService,
          useValue: {
            load: async () => {},
            progress,
            resetLatestStory,
            jumpTo
          }
        },
        {
          provide: SnackbarService,
          useValue: { openSnackbarWithAction: snackbar }
        }
      ]
    });
    service = TestBed.inject(StageResetService);
  });

  afterEach(() => localStorage.removeItem('userId'));

  it('names the stage, and resets it if the answer is yes', async () => {
    answer(true);
    expect(await service.offer()).toBe('meadow');
    expect(open.calls.mostRecent().args[1].data.message).toContain(
      'Stage 1: The Meadow'
    );
    expect(resetLatestStory).toHaveBeenCalledOnceWith('meadow');
  });

  it('changes nothing if the answer is no', async () => {
    answer(false);
    expect(await service.offer()).toBeNull();
    expect(resetLatestStory).not.toHaveBeenCalled();
  });

  it('does not ask if no stage has been started', async () => {
    progress.set(NEW_PROGRESS);
    expect(await service.offer()).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('says so if it did not work', async () => {
    answer(true);
    resetLatestStory.and.rejectWith(new Error('Try again.'));
    expect(await service.offer()).toBeNull();
    expect(snackbar).toHaveBeenCalledOnceWith('Try again.');
  });

  it('jumps to a step, and says so if that did not work', async () => {
    expect(await service.jump('beach', 'MetPepper')).toBeTrue();
    expect(jumpTo).toHaveBeenCalledOnceWith('beach', 'MetPepper');
    jumpTo.and.rejectWith(new Error('Try again.'));
    expect(await service.jump('beach', 'MetPepper')).toBeFalse();
    expect(snackbar).toHaveBeenCalledOnceWith('Try again.');
  });
});
