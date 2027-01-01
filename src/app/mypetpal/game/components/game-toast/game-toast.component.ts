import { Component, Input } from '@angular/core';

/** A short message over the game. It's on its own so that nothing in the game can cover it. */
@Component({
  selector: 'app-game-toast',
  standalone: true,
  template: `
    @if (message) {
      <div class="toast" role="status" [class.good-news]="icon !== '⚠️'">
        <span class="icon" aria-hidden="true">{{ icon }}</span>
        {{ message }}
      </div>
    }
  `,
  styleUrls: ['./game-toast.component.scss']
})
export class GameToastComponent {
  @Input() message: string | null = null;
  @Input() icon = '⚠️';
}
