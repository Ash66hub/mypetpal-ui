import {
  ApplicationConfig,
  inject,
  provideAppInitializer,
  provideZoneChangeDetection
} from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideToastr } from 'ngx-toastr';

import { routes } from './core/app-routing/app.routes';
import { registerAppIcons } from './shared/icons/app-icons';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideAnimations(),
    provideAppInitializer(() => {
      registerAppIcons(inject(MatIconRegistry), inject(DomSanitizer));
    }),
    provideToastr({
      positionClass: 'toast-top-right',
      newestOnTop: true,
      maxOpened: 3,
      autoDismiss: true,
      toastClass: 'ngx-toastr app-snackbar-toast-container'
    })
  ]
};
