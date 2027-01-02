import { Component } from '@angular/core';
import { PhaserMinigame, PhaserMinigameSetup } from '../phaser-minigame';
import { CrabRaceScene } from './crab-race-scene';

/** Dune's Crab Race, in its own little Phaser game over the world. */
@Component({
  selector: 'app-crab-race',
  standalone: true,
  templateUrl: './crab-race.component.html',
  styleUrls: ['./crab-race.component.scss']
})
export class CrabRaceComponent extends PhaserMinigame {
  protected readonly setup: PhaserMinigameSetup = {
    id: 'crab-race',
    sceneKey: 'CrabRaceScene',
    scene: CrabRaceScene,
    containerId: 'crab-race-container',
    background: '#0f172a'
  };
}
