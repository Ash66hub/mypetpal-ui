import { Injectable } from '@angular/core';
import { HttpBackend, HttpClient } from '@angular/common/http';
import { Observable, of, timer } from 'rxjs';
import { catchError, exhaustMap, first, map, timeout } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

const RETRY_INTERVAL_MS = 5000;

@Injectable({
  providedIn: 'root'
})
export class HealthService {
  private readonly rawHttp: HttpClient;
  private readonly healthUrl = `${environment.apiUrl}health`;

  constructor(httpBackend: HttpBackend) {
    // Bypass interceptors for health checks so auth refresh logic does not interfere.
    this.rawHttp = new HttpClient(httpBackend);
  }

  public checkServerHealth(): Observable<boolean> {
    return this.rawHttp.get(this.healthUrl, { responseType: 'text' }).pipe(
      timeout({ first: 4000 }),
      map(() => true),
      catchError(() => of(false))
    );
  }

  /** Emits once, when a down server starts responding. */
  public waitUntilHealthy(): Observable<boolean> {
    return timer(RETRY_INTERVAL_MS, RETRY_INTERVAL_MS).pipe(
      exhaustMap(() => this.checkServerHealth()),
      first(isHealthy => isHealthy)
    );
  }
}
