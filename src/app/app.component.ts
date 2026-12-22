import { Component, OnInit } from '@angular/core';
import { Router, NavigationEnd } from '@angular/router';
import { LoginStreamService } from './core/login/login-service/login-stream.service';
import { filter, finalize } from 'rxjs/operators';
import { HealthService } from './core/health/health.service';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ServerInfoDialogComponent } from './shared/dialogs/server-info-dialog.component';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  standalone: false
})
export class AppComponent implements OnInit {
  isLoggedIn = false;
  isLoginPage = true;
  isServerDown = false;
  isHealthChecking = true;
  private serverInfoDialog?: MatDialogRef<ServerInfoDialogComponent>;
  private hasSessionFromPageLoad: boolean;

  constructor(
    private router: Router,
    private loginStream: LoginStreamService,
    private healthService: HealthService,
    private dialog: MatDialog
  ) {
    // Proactively check localStorage so the header doesn't flicker on load
    const token = localStorage.getItem('token');
    const userId = localStorage.getItem('userId');
    const refreshToken = localStorage.getItem('refreshToken');
    this.isLoggedIn = !!(token && userId && refreshToken);
    this.hasSessionFromPageLoad = this.isLoggedIn;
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

    // The game and pet guards don't retry what failed while the server was down.
    // Other pages are left alone so that typed input isn't lost.
    const needsFreshData = /^\/($|game|petCreation)/.test(location.pathname);
    if (this.hasSessionFromPageLoad && needsFreshData) {
      location.reload();
    }
  }

  ngOnInit(): void {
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

    // Check if we are on the login page
    this.router.events.pipe(
      filter(event => event instanceof NavigationEnd)
    ).subscribe((event: any) => {
      this.isLoginPage = event.urlAfterRedirects === '/login' || event.url === '/login';
      if (this.isLoginPage) {
        // Anyone signing in from here fetches fresh data, so needs no reload
        this.hasSessionFromPageLoad = false;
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
