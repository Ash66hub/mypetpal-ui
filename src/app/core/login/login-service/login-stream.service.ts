import { Injectable } from '@angular/core';
import { LoginService } from './login.service';
import { User } from '../../../shared/user/user';
import { BehaviorSubject, Subject } from 'rxjs';
import { SocialAuthService } from './social-auth.service';
import { BackgroundMusicService } from '../../audio/background-music.service';

@Injectable({
  providedIn: 'root'
})
export class LoginStreamService {
  public currentUserStream = new BehaviorSubject<User>({});
  private readonly authSessionKey = 'authSessionActive';
  private refreshInFlight?: Promise<string>;
  public readonly loggedOut$ = new Subject<void>();

  constructor(
    private loginService: LoginService,
    private socialAuthService: SocialAuthService,
    private backgroundMusicService: BackgroundMusicService
  ) {}

  public async loginUser(user: User): Promise<void> {
    try {
      const response = await this.loginService.authenticateUser(user);

      if (response) {
        this.storeTokensInlocalStorage(
          response.token,
          response.refreshToken,
          response.userId,
          response.id
        );
        localStorage.setItem('authProvider', 'local');
        localStorage.setItem('hasLocalPassword', 'true');
        await this.getCurrentUser(response.id ?? response.userId);

        await new Promise(resolve => setTimeout(resolve, 50));
      }
    } catch (error) {
      console.error('LoginStreamService: Login failed', error);
      throw error;
    }
  }

  public async signUpUser(user: User): Promise<User> {
    return this.loginService.createNewUser(user);
  }

  public async loginWithGoogle(accessToken: string): Promise<void> {
    const response = await this.loginService.googleSignIn(accessToken);

    if (response) {
      this.storeTokensInlocalStorage(
        response.token,
        response.refreshToken,
        response.userId,
        response.id
      );
      localStorage.setItem('authProvider', 'google');
      await this.getCurrentUser(response.id ?? response.userId);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  private storeTokensInlocalStorage(
    token: string,
    refreshToken: string,
    userId: string,
    id?: string
  ): void {
    localStorage.setItem('token', token);
    localStorage.setItem('refreshToken', refreshToken);
    localStorage.setItem('userId', userId);
    if (id) {
      localStorage.setItem('id', id);
    }
    localStorage.setItem(this.authSessionKey, 'true');

    const expiresIn = 60 * 60 * 1000;
    const expirationTime = Date.now() + expiresIn;
    localStorage.setItem('tokenExpiration', expirationTime.toString());
  }

  public getToken(): string | null {
    return localStorage.getItem('token');
  }

  public getRefreshToken(): string | null {
    return localStorage.getItem('refreshToken');
  }

  public isTokenExpired(): boolean {
    const expirationTime = localStorage.getItem('tokenExpiration');
    if (expirationTime) {
      const expTime = parseInt(expirationTime, 10);
      return Date.now() > expTime - 300000; // 5-min buffer before actual expiry
    }
    return false; // No expiration stored means no token — not "expired"
  }

  public async getFreshToken(): Promise<string> {
    const token = this.getToken();
    return token && !this.isTokenExpired() ? token : this.refreshAccessToken();
  }

  /** Changing the password revokes the current tokens and returns new ones. */
  public replaceTokens(token?: string, refreshToken?: string): void {
    const userId = localStorage.getItem('userId');
    if (token && refreshToken && userId) {
      this.storeTokensInlocalStorage(token, refreshToken, userId);
    }
  }

  public hasAuthenticatedSession(): boolean {
    return localStorage.getItem(this.authSessionKey) === 'true';
  }

  /**
   * The API's refresh tokens are single-use, so only one refresh may run at a
   * time: the promise covers this tab, the lock covers the other tabs.
   * @param rejectedToken a token the API refused, to replace even if unexpired
   */
  public refreshAccessToken(rejectedToken?: string): Promise<string> {
    this.refreshInFlight ??= this.renewWithLock(rejectedToken).finally(
      () => (this.refreshInFlight = undefined)
    );

    return this.refreshInFlight;
  }

  private async renewWithLock(rejectedToken?: string): Promise<string> {
    // Web Locks is unavailable over plain http, e.g. testing on a LAN address
    if (!navigator.locks) {
      return this.renewAccessToken(rejectedToken);
    }

    return await navigator.locks.request('mypetpal-token-refresh', () =>
      this.renewAccessToken(rejectedToken)
    );
  }

  private async renewAccessToken(rejectedToken?: string): Promise<string> {
    // Another tab may have refreshed while this one waited for the lock
    const token = this.getToken();
    if (token && token !== rejectedToken && !this.isTokenExpired()) {
      return token;
    }

    const userId = localStorage.getItem('userId');
    const refreshToken = this.getRefreshToken();
    if (!userId || !refreshToken) {
      throw new Error('No session to refresh');
    }

    const response = await this.loginService.getToken(userId, refreshToken);

    // Don't restore a session that was logged out or replaced in the meantime
    if (this.getRefreshToken() !== refreshToken) {
      throw new Error('Session changed during refresh');
    }

    this.storeTokensInlocalStorage(
      response.token,
      response.refreshToken,
      userId
    );
    return response.token;
  }

  public async getCurrentUser(userId: string) {
    try {
      const user = await this.resolveAndFetchCurrentUser(userId);
      const resolvedUserId = (user as any)?.userId ?? userId;
      this.currentUserStream.next({
        ...(user || {}),
        userId: resolvedUserId
      });

      const userIdValue = (user as any)?.id ?? (user as any)?.Id;
      if (userIdValue) {
        localStorage.setItem('id', userIdValue);
      }

      const authProvider =
        (user as any)?.authProvider ?? (user as any)?.AuthProvider;
      if (authProvider) {
        localStorage.setItem(
          'authProvider',
          String(authProvider).toLowerCase()
        );
      }

      const hasLocalPassword =
        (user as any)?.hasLocalPassword ?? (user as any)?.HasLocalPassword;
      if (typeof hasLocalPassword === 'boolean') {
        localStorage.setItem(
          'hasLocalPassword',
          hasLocalPassword ? 'true' : 'false'
        );
      }
    } catch (error) {
      this.currentUserStream.next({ userId });
      console.error('LoginStreamService: Failed to fetch current user', error);
    }
  }

  private async resolveAndFetchCurrentUser(userIdOrId: string) {
    return this.loginService.getUser(userIdOrId);
  }

  public logout() {
    // Ensure Supabase OAuth session is cleared to prevent silent re-login.
    void this.socialAuthService.signOut().catch(error => {
      console.warn('Supabase sign-out failed:', error);
    });

    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('userId');
    localStorage.removeItem('id');
    localStorage.removeItem('authProvider');
    localStorage.removeItem('hasLocalPassword');
    localStorage.removeItem('tokenExpiration');
    localStorage.removeItem(this.authSessionKey);
    this.backgroundMusicService.applyPreferences(false, 0);
    this.backgroundMusicService.setTrack(undefined);
    this.currentUserStream.next({});
    this.loggedOut$.next();
  }
}
