import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginStreamService } from '../login/login-service/login-stream.service';

export interface UserSettings {
  userId: number;
  lastPetX: number;
  lastPetY: number;
  lastFloor: number;
  /** Whether the pet was last inside its house or out in the overworld. */
  lastLocation?: 'house' | 'world';
  /** Which overworld it was last in. */
  lastWorldId?: string;
  /** The pet's last overworld position (WorldScene sprite px). */
  lastWorldX?: number;
  lastWorldY?: number;
  lastCameraX: number;
  lastCameraY: number;
  zoomLevel: number;
  isMuted: boolean;
  musicVolume: number;
  soundVolume: number;
  musicEnabled: boolean;
  neighborhoodPanelCollapsed: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class UserSettingsService {
  private apiUrl = `${environment.apiUrl}api/UserSettings`;

  constructor(
    private http: HttpClient,
    private loginStreamService: LoginStreamService
  ) {}

  getSettings(userId: number): Observable<UserSettings> {
    return this.http.get<UserSettings>(`${this.apiUrl}/${userId}`);
  }

  saveSettings(settings: UserSettings): Observable<void> {
    return this.http.post<void>(this.apiUrl, settings);
  }

  /** Saves in a way that carries on after the page has closed or reloaded. */
  saveSettingsOnUnload(settings: UserSettings): void {
    const token = this.loginStreamService.getToken();
    if (!token) return;
    void fetch(this.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(settings),
      keepalive: true
    }).catch(() => {
      // The page is going away, so there's nobody to tell
    });
  }
}
