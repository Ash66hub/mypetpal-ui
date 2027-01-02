import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
  inject
} from '@angular/core';
import { BackgroundMusicService } from '../../../../core/audio/background-music.service';
import { TextRun, parseLine } from '../../story/dialogue-text';

const TICK_MS = 22;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Text as the characters a reader sees, so that an emoji is never typed out in pieces. */
function graphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

/** What a character is saying, typed out a letter at a time. */
@Component({
  selector: 'app-story-dialogue',
  standalone: true,
  templateUrl: './story-dialogue.component.html',
  styleUrls: ['./story-dialogue.component.scss']
})
export class StoryDialogueComponent
  implements OnChanges, AfterViewInit, OnDestroy
{
  @ViewChild('box') private box?: ElementRef<HTMLElement>;
  @Input({ required: true }) speaker = '';
  @Input({ required: true }) line = '';
  @Input() isLast = false;
  /** The player has read the line and wants to go on. */
  @Output() next = new EventEmitter<void>();

  private readonly audio = inject(BackgroundMusicService);
  public runs: TextRun[] = [];
  public shown = 0;
  private length = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  get isTyping(): boolean {
    return this.shown < this.length;
  }

  get plainText(): string {
    return this.runs.map(run => run.text).join('');
  }

  ngOnChanges(): void {
    this.stopTyping();
    this.runs = parseLine(this.line);
    this.length = graphemes(this.plainText).length;
    this.audio.playDialogueChime();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.shown = this.length;
      return;
    }
    this.shown = 0;
    this.timer = setInterval(() => {
      this.shown++;
      if (!this.isTyping) this.stopTyping();
    }, TICK_MS);
  }

  ngAfterViewInit(): void {
    // Otherwise Space and Enter would go to whichever button was clicked last, like the bag's tab.
    this.box?.nativeElement.focus({ preventScroll: true });
  }

  ngOnDestroy(): void {
    this.stopTyping();
  }

  /** The part of a run that's been typed so far, and the part that's still to come. */
  public split(index: number): [string, string] {
    const before = this.runs
      .slice(0, index)
      .reduce((sum, run) => sum + graphemes(run.text).length, 0);
    const letters = graphemes(this.runs[index].text);
    const typed = Math.max(0, this.shown - before);
    return [letters.slice(0, typed).join(''), letters.slice(typed).join('')];
  }

  /** Shows the rest of the line at once, or goes on if it's all there. */
  public advance(): void {
    if (this.isTyping) {
      this.stopTyping();
      this.shown = this.length;
      return;
    }
    this.next.emit();
  }

  @HostListener('window:keydown', ['$event'])
  public onKeydown(event: KeyboardEvent): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.('input, textarea, button')) return;
    event.preventDefault();
    // Holding the key down shouldn't race through the conversation.
    if (!event.repeat) this.advance();
  }

  private stopTyping(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
