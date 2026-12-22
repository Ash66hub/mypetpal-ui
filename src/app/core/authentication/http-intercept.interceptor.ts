import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, from, throwError } from 'rxjs';
import { switchMap, catchError } from 'rxjs/operators';
import { LoginStreamService } from '../login/login-service/login-stream.service';

// The refresh endpoint answers 400 or 401 for a bad session. Anything else
// (offline, cold start, 5xx) says nothing about whether the session is valid.
const isSessionRejected = (error: unknown): boolean =>
  error instanceof HttpErrorResponse &&
  (error.status === 400 || error.status === 401);

export const httpInterceptor: HttpInterceptorFn = (req, next) => {
  const loginStreamService = inject(LoginStreamService);
  const router = inject(Router);

  // Skip token injection only for truly anonymous endpoints.
  const lowerUrl = req.url.toLowerCase();
  const isAnonymousEndpoint =
    lowerUrl.endsWith('/authentication') ||
    lowerUrl.endsWith('/authentication/refreshtoken') ||
    lowerUrl.endsWith('/authentication/forgot-password/request') ||
    lowerUrl.endsWith('/authentication/forgot-password/reset') ||
    lowerUrl.endsWith('/authentication/google-signin') ||
    lowerUrl.endsWith('/users/signup');

  if (isAnonymousEndpoint) {
    return next(req);
  }

  let token = loginStreamService.getToken();

  if (!token || loginStreamService.isTokenExpired()) {
    const userId = localStorage.getItem('userId');
    const refreshToken = loginStreamService.getRefreshToken();

    if (refreshToken && userId) {
      return from(loginStreamService.refreshAccessToken()).pipe(
        // Must stay above switchMap, so it only sees errors from the refresh
        catchError(error => {
          if (isSessionRejected(error)) {
            loginStreamService.logout();
            router.navigate(['/login']);
            return EMPTY;
          }

          return throwError(() => error);
        }),
        switchMap(newToken =>
          next(
            req.clone({
              setHeaders: { Authorization: `Bearer ${newToken}` }
            })
          )
        )
      );
    } else {
      // No refresh token available — redirect to login
      loginStreamService.logout();
      router.navigate(['/login']);
      return from([]);
    }
  }

  const clonedReq = req.clone({
    setHeaders: {
      Authorization: `Bearer ${token}`
    }
  });

  return next(clonedReq);
};
