import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

export type LeftPanelId =
  | 'decor'
  | 'leaderboard'
  | 'minigames'
  | 'bag'
  | 'neighborhood';

interface PanelTab {
  id: LeftPanelId;
  icon: string;
  title: string;
  colorType: 'decor' | 'leaderboard' | 'minigames' | 'bag' | 'social';
}

@Component({
  selector: 'app-left-panel-tabs',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './left-panel-tabs.component.html',
  styleUrls: ['./left-panel-tabs.component.scss']
})
export class LeftPanelTabsComponent {
  @Input() activePanel: LeftPanelId | null = null;
  @Input() showSocial = true;
  @Input() isOutside = false;
  @Output() tabClick = new EventEmitter<LeftPanelId>();

  public tabs: PanelTab[] = [
    { id: 'decor', icon: '🔨', title: 'Decorate', colorType: 'decor' },
    { id: 'leaderboard', icon: '🏆', title: 'Leaderboard', colorType: 'leaderboard' },
    { id: 'minigames', icon: '🕹️', title: 'Mini Games', colorType: 'minigames' },
    { id: 'bag', icon: '🎒', title: 'Bag', colorType: 'bag' }
  ];

  public get visibleTabs(): PanelTab[] {
    return this.isOutside
      ? this.tabs.filter(tab => tab.id !== 'decor')
      : this.tabs;
  }

  public onTabClick(id: LeftPanelId, event: MouseEvent): void {
    // A clicked tab would keep the focus, and get a ring around it once the pet is walked with the
    // arrow keys. Pressing it with the keyboard counts as a click too, but with no click count.
    if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
    this.tabClick.emit(id);
  }
}
