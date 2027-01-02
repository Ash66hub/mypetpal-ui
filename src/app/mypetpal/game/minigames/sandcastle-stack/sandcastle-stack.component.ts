import { Component } from '@angular/core';
import { PhaserMinigame, PhaserMinigameSetup } from '../phaser-minigame';
import { SandcastleStackScene } from './sandcastle-stack-scene';

/** Marina's Sandcastle Stack, in its own little Phaser game over the world. */
@Component({
  selector: 'app-sandcastle-stack',
  standalone: true,
  templateUrl: './sandcastle-stack.component.html',
  styleUrls: ['./sandcastle-stack.component.scss']
})
export class SandcastleStackComponent extends PhaserMinigame {
  protected readonly setup: PhaserMinigameSetup = {
    id: 'sandcastle-stack',
    sceneKey: 'SandcastleStackScene',
    scene: SandcastleStackScene,
    containerId: 'sandcastle-stack-container',
    background: '#8fd3f0'
  };
}
