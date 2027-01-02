import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { LoginComponent } from '../core/login/login.component';

import { SharedModule } from '../shared/shared.module';
import { LoginService } from '../core/login/login-service/login.service';
import { GameComponent } from './game/game.component';
import { TopBarComponent } from '../core/top-bar/top-bar.component';
import { PetComponent } from './feature/pet/pet.component';
import { PetCreationComponent } from './feature/pet/pet-creation/pet-creation.component';
import { SocialPanelComponent } from './feature/social-panel/social-panel.component';
import { ProfileComponent } from './feature/profile/profile.component';
import { DecorPanelComponent } from './feature/decor-panel/decor-panel.component';
import { LevelBarComponent } from './feature/level-bar/level-bar.component';
import { GameHudComponent } from './game/components/game-hud/game-hud.component';
import { GameToastComponent } from './game/components/game-toast/game-toast.component';
import { StoryDialogueComponent } from './game/components/story-dialogue/story-dialogue.component';
import { WorldExitCardComponent } from './game/components/world-exit-card/world-exit-card.component';
import { GameTutorialOverlayComponent } from './game/components/game-tutorial-overlay/game-tutorial-overlay.component';
import { GameChatControlsComponent } from './game/components/game-chat-controls/game-chat-controls.component';
import { GameSidePanelsComponent } from './game/components/game-side-panels/game-side-panels.component';
import { AvoidTheJunkComponent } from './game/minigames/avoid-the-junk/avoid-the-junk.component';
import { CrabRaceComponent } from './game/minigames/crab-race/crab-race.component';
import { SandcastleStackComponent } from './game/minigames/sandcastle-stack/sandcastle-stack.component';


import { RoomPickerComponent } from './feature/pet/room-picker/room-picker.component';

@NgModule({
  declarations: [
    LoginComponent,
    GameComponent,
    TopBarComponent,
    PetComponent,
    PetCreationComponent,
    LevelBarComponent
  ],
  imports: [
    CommonModule,
    SharedModule,
    SocialPanelComponent,
    ProfileComponent,
    DecorPanelComponent,
    GameHudComponent,
    GameTutorialOverlayComponent,
    StoryDialogueComponent,
    GameToastComponent,
    WorldExitCardComponent,
    GameChatControlsComponent,
    GameSidePanelsComponent,
    AvoidTheJunkComponent,
    CrabRaceComponent,
    SandcastleStackComponent,
    RoomPickerComponent

  ],
  exports: [TopBarComponent],
  schemas: [],
  providers: [LoginService]
})
export class MypetpalModule {}
