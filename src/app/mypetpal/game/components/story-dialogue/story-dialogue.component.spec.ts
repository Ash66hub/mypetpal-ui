import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StoryDialogueComponent } from './story-dialogue.component';

describe('StoryDialogueComponent', () => {
  let fixture: ComponentFixture<StoryDialogueComponent>;
  let next: jasmine.Spy;

  const press = (key: string, repeat = false) =>
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent('keydown', { key, repeat, bubbles: true })
    );

  beforeEach(() => {
    fixture = TestBed.createComponent(StoryDialogueComponent);
    next = jasmine.createSpy('next');
    fixture.componentInstance.next.subscribe(next);
    document.body.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('speaker', 'Bramble');
    fixture.componentRef.setInput('line', '*Sniff*... a **Special Treat**?!');
  });

  afterEach(() => fixture.destroy());

  it('shows the whole line on the first press, and goes on with the second', () => {
    fixture.detectChanges();
    fixture.componentInstance.shown = 0;
    press(' ');
    expect(fixture.componentInstance.isTyping).toBeFalse();
    expect(next).not.toHaveBeenCalled();
    press('Enter', true);
    expect(next).not.toHaveBeenCalled();
    press('Enter');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('types an emoji out in one go', () => {
    fixture.componentRef.setInput('line', 'Hi ☀️😭!');
    fixture.detectChanges();
    const typed = [3, 4, 5, 6].map(shown => {
      fixture.componentInstance.shown = shown;
      return fixture.componentInstance.split(0)[0];
    });
    expect(typed).toEqual(['Hi ', 'Hi ☀️', 'Hi ☀️😭', 'Hi ☀️😭!']);
  });

  it('takes the keyboard from a button that was clicked before', () => {
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    fixture.detectChanges();
    expect(document.activeElement).not.toBe(button);
    press(' ');
    press(' ');
    expect(next).toHaveBeenCalled();
    button.remove();
  });
});
