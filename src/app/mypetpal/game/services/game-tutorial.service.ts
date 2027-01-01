import { Injectable } from '@angular/core';

export interface TutorialStep {
  target: 'welcome' | 'pet' | 'decor' | 'friends' | 'meadow';
  title: string;
  messageDesktop: string;
  messageMobile: string;
}

@Injectable({
  providedIn: 'root'
})
export class GameTutorialService {
  private readonly tutorialSteps: readonly TutorialStep[] = [
    {
      target: 'welcome',
      title: 'Welcome Home!',
      messageDesktop:
        "Congratulations! You've just unlocked your very own pet home. Take a look around and start making it yours - one pixel at a time!",
      messageMobile:
        "Congratulations! You've just unlocked your very own pet home. Take a look around and start making it yours - one pixel at a time!"
    },
    {
      target: 'pet',
      title: 'Move Your Pet',
      messageDesktop:
        'Use the direction controls around your pet, or use your keyboard arrow keys to move. Use the camera toggle at the bottom right to lock/unlock the view to your pet!',
      messageMobile:
        'Use the joystick on the bottom left to guide your pet around your space. Swipe to move the room and pinch to zoom. You can also toggle the camera lock button at the bottom right to lock/unlock the view to your pet!'
    },
    {
      target: 'decor',
      title: 'Customize Your Space',
      messageDesktop:
        'This is the Decor panel. Drag building assets onto the floor to customize your pet paradise and divide your space into rooms.',
      messageMobile:
        'This is the Decor panel. Drag and drop building assets onto the floor to customize your pet paradise and divide your space into rooms.'
    },
    {
      target: 'friends',
      title: 'Meet Pet Pals',
      messageDesktop:
        'Use the Neighborhood panel to add pet pals, visit their spaces, or invite them over to hang out in your space.',
      messageMobile:
        'Use the Neighborhood panel to add pet pals, visit their spaces, or invite them over to hang out in your space.'
    },
    {
      target: 'meadow',
      title: 'Explore the Meadow',
      messageDesktop:
        'Walk onto the front doormat whenever you want to head outside into the meadow! Stroll along the road, rustle through the tall grass, and say hi to neighborhood characters - then step back through the front door or tap the home button to return indoors.',
      messageMobile:
        'Guide your pet onto the front doormat whenever you want to head outside into the meadow! Stroll along the road, rustle through the tall grass, and say hi to neighborhood characters - then step back through the front door or tap the home button to return indoors.'
    }
  ];

  public getStepCount(): number {
    return this.tutorialSteps.length;
  }

  public getStep(index: number): TutorialStep | null {
    return this.tutorialSteps[index] ?? null;
  }

  public isLastStep(index: number): boolean {
    return index >= this.tutorialSteps.length - 1;
  }

  public getStepMessage(step: TutorialStep, isMobileViewport: boolean): string {
    return isMobileViewport ? step.messageMobile : step.messageDesktop;
  }

  public getHiddenSpotStyles(): Record<string, Record<string, string>> {
    return {
      welcome: { display: 'none' },
      pet: { display: 'none' },
      decor: { display: 'none' },
      friends: { display: 'none' },
      meadow: { display: 'none' }
    };
  }

  public getPetSpotStyle(
    wrapper: HTMLElement | null,
    target: HTMLElement | null
  ): Record<string, string> {
    if (!wrapper || !target) {
      return { display: 'none' };
    }

    const wrapperRect = wrapper.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();

    const width = targetRect.width * 0.4;
    const height = targetRect.height * 0.38;
    const left =
      targetRect.left - wrapperRect.left + (targetRect.width - width) / 2;
    const top =
      targetRect.top - wrapperRect.top + (targetRect.height - height) / 2 - 4;

    const clamped = this.clampRectToWrapper(wrapperRect, {
      left,
      top,
      width: Math.max(72, width),
      height: Math.max(72, height)
    });

    return {
      left: `${clamped.left}px`,
      top: `${clamped.top}px`,
      width: `${clamped.width}px`,
      height: `${clamped.height}px`
    };
  }

  public getClientRectSpotStyle(
    wrapper: HTMLElement | null,
    clientRect: {
      left: number;
      top: number;
      width: number;
      height: number;
    } | null,
    padding = 12
  ): Record<string, string> {
    if (!wrapper || !clientRect) {
      return { display: 'none' };
    }

    const wrapperRect = wrapper.getBoundingClientRect();
    const left = clientRect.left - wrapperRect.left - padding;
    const top = clientRect.top - wrapperRect.top - padding;
    const width = clientRect.width + padding * 2;
    const height = clientRect.height + padding * 2;

    const clamped = this.clampRectToWrapper(wrapperRect, {
      left,
      top,
      width: Math.max(48, width),
      height: Math.max(48, height)
    });

    return {
      left: `${clamped.left}px`,
      top: `${clamped.top}px`,
      width: `${clamped.width}px`,
      height: `${clamped.height}px`
    };
  }

  public getElementSpotStyle(
    wrapper: HTMLElement | null,
    target: HTMLElement | null,
    padding: number
  ): Record<string, string> {
    if (!wrapper || !target) {
      return { display: 'none' };
    }

    const wrapperRect = wrapper.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();

    const inset = Math.max(2, Math.floor(padding / 2));
    const left = targetRect.left - wrapperRect.left - inset;
    const top = targetRect.top - wrapperRect.top - inset;
    const width = targetRect.width + inset * 2;
    const height = targetRect.height + inset * 2;

    const clamped = this.clampRectToWrapper(wrapperRect, {
      left,
      top,
      width: Math.max(24, width),
      height: Math.max(24, height)
    });

    return {
      left: `${clamped.left}px`,
      top: `${clamped.top}px`,
      width: `${clamped.width}px`,
      height: `${clamped.height}px`
    };
  }

  private clampRectToWrapper(
    wrapperRect: DOMRect,
    rect: { left: number; top: number; width: number; height: number }
  ): { left: number; top: number; width: number; height: number } {
    const maxWidth = Math.max(24, wrapperRect.width);
    const maxHeight = Math.max(24, wrapperRect.height);

    const width = Math.min(rect.width, maxWidth);
    const height = Math.min(rect.height, maxHeight);

    const left = Math.min(Math.max(0, rect.left), Math.max(0, maxWidth - width));
    const top = Math.min(Math.max(0, rect.top), Math.max(0, maxHeight - height));

    return { left, top, width, height };
  }
}
