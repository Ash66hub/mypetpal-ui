import { Component, effect, OnInit, signal } from '@angular/core';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router
} from '@angular/router';
import { LoginStreamService } from './core/login/login-service/login-stream.service';
import { filter, finalize, first, takeUntil } from 'rxjs/operators';
import { timer } from 'rxjs';
import { HealthService } from './core/health/health.service';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { ServerInfoDialogComponent } from './shared/dialogs/server-info-dialog.component';
import { PetStreamService } from './mypetpal/feature/pet/pet-service/pet-stream.service';
import { SnackbarService } from './shared/snackbar/snackbar.service';
import { PwaInstallService } from './core/pwa/pwa-install.service';
import { InstallAppDialogComponent } from './shared/dialogs/install-app-dialog.component';

// Requests sent during a cold start can still fail shortly after it's over
const LATE_FAILURE_WINDOW_MS = 30000;

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  standalone: false
})
export class AppComponent implements OnInit {
  isLoggedIn = false;
  isServerDown = false;
  isHealthChecking = true;
  isNavigating = false;
  private serverInfoDialog?: MatDialogRef<ServerInfoDialogComponent>;
  private readonly isLoginPage = signal(false);
  private hasShownInstallDialog = false;

  constructor(
    private router: Router,
    private loginStream: LoginStreamService,
    private healthService: HealthService,
    private dialog: MatDialog,
    private petStream: PetStreamService,
    private swUpdate: SwUpdate,
    private snackbar: SnackbarService,
    private pwaInstall: PwaInstallService
  ) {
    // Proactively check localStorage so the header doesn't flicker on load
    const token = localStorage.getItem('token');
    const userId = localStorage.getItem('userId');
    const refreshToken = localStorage.getItem('refreshToken');
    this.isLoggedIn = !!(token && userId && refreshToken);

    // Offer to install the app each time someone comes to log in, but not to players who are still
    // logged in. They can install it from their profile.
    effect(() => {
      if (!this.isLoginPage()) {
        this.hasShownInstallDialog = false;
      } else if (
        !this.hasShownInstallDialog &&
        this.pwaInstall.shouldShowInstallOption()
      ) {
        this.hasShownInstallDialog = true;
        this.dialog.open(InstallAppDialogComponent, {
          width: '380px',
          maxWidth: 'calc(100vw - 32px)',
          panelClass: 'custom-dialog-panel',
          ariaLabel: 'Install MyPetPal'
        });
      }
    });
  }

  openServerInfo(): void {
    this.serverInfoDialog = this.dialog.open(ServerInfoDialogComponent, {
      width: '420px',
      maxWidth: 'calc(100vw - 32px)',
      panelClass: 'custom-dialog-panel',
      ariaLabel: 'Why the wait?'
    });
  }

  private onServerReady(): void {
    this.isServerDown = false;
    this.serverInfoDialog?.close();

    // These pages don't retry a failed load. Only reload if one did fail, as a
    // slow health check alone would otherwise reload a working game in a loop.
    this.petStream.loadFailed$
      .pipe(
        first(failed => failed),
        takeUntil(timer(LATE_FAILURE_WINDOW_MS))
      )
      .subscribe(() => {
        if (/^\/($|game|profile)/.test(location.pathname)) {
          location.reload();
        }
      });
  }

  ngOnInit(): void {
    if (this.swUpdate.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(
          filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY')
        )
        .subscribe(() => {
          this.snackbar.openSnackbarWithAction(
            'A new version of MyPetPal is ready!',
            'Reload',
            0,
            () => {
              void this.swUpdate
                .activateUpdate()
                .then(() => location.reload());
            }
          );
        });
    }

    this.healthService
      .checkServerHealth()
      .pipe(finalize(() => (this.isHealthChecking = false)))
      .subscribe(isHealthy => {
        this.isServerDown = !isHealthy;
        if (!isHealthy) {
          this.healthService
            .waitUntilHealthy()
            .subscribe(() => this.onServerReady());
        }
      });

    // Track route transitions so the spinner shows immediately while guards run.
    this.router.events.subscribe(event => {
      if (event instanceof NavigationStart) {
        this.isNavigating = true;
      } else if (event instanceof NavigationEnd) {
        this.isNavigating = false;
        this.isLoginPage.set(/^\/login\b/.test(event.urlAfterRedirects));
      } else if (
        event instanceof NavigationCancel ||
        event instanceof NavigationError
      ) {
        this.isNavigating = false;
      }
    });

    // Subscribing to logged in user stream
    this.loginStream.currentUserStream.subscribe((user: any) => {
      this.isLoggedIn = !!(user && user.userId);
    });

    // If starting out, and no tokens, ensure at login
    // The AuthGuard handles the /game -> /login transition, 
    // but app-root should stay silent on redirects if already set.
  }
}
