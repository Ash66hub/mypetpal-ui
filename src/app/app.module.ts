import {
  inject,
  isDevMode,
  NgModule,
  provideAppInitializer
} from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { provideServiceWorker } from '@angular/service-worker';
import { AppComponent } from './app.component';
import { BrowserModule } from '@angular/platform-browser';
import { AuthenticationModule } from './core/authentication/authentication.module';
import { AppRoutingModule } from './core/app-routing/app-routing.module';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { MypetpalModule } from './mypetpal/mypetpal.module';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { httpInterceptor } from './core/authentication/http-intercept.interceptor';
import { ToastrModule } from 'ngx-toastr';
import { SnackbarToastComponent } from './shared/snackbar/snackbar-toast.component';
import { SharedModule } from './shared/shared.module';
import { registerAppIcons } from './shared/icons/app-icons';

@NgModule({
  declarations: [AppComponent],
  imports: [
    BrowserModule,
    AuthenticationModule,
    AppRoutingModule,
    MypetpalModule,
    SharedModule,
    SnackbarToastComponent,
    ToastrModule.forRoot({
      positionClass: 'toast-top-right',
      newestOnTop: true,
      maxOpened: 3,
      autoDismiss: true,
      toastClass: 'ngx-toastr app-snackbar-toast-container'
    })
  ],
  bootstrap: [AppComponent],
  providers: [
    provideAnimationsAsync(),
    provideHttpClient(withInterceptors([httpInterceptor])),
    provideAppInitializer(() => {
      registerAppIcons(inject(MatIconRegistry), inject(DomSanitizer));
    }),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000'
    })
  ]
})
export class AppModule {}
