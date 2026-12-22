import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import * as signalR from '@microsoft/signalr';
import { Subject, firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildHub, startHub } from '../authentication/hub-auth';
import { LoginStreamService } from '../login/login-service/login-stream.service';

export interface LeveledUpEvent {
  userId: string;
  newLevel: number;
  totalExperience: number;
}

export interface ExperienceUpdatedEvent {
  userId: string;
  totalExperience: number;
}

@Injectable({
  providedIn: 'root'
})
export class GameRealtimeService {
  private gameHubUrl = environment.apiUrl + 'gameHub';
  private apiUrl = environment.apiUrl;
  private hubConnection?: signalR.HubConnection;
  private handlersRegistered = false;
  private currentUserId: string | null = null;
  private connectPromise: Promise<void> | null = null;

  public leveledUpEvents = new Subject<LeveledUpEvent>();
  public experienceUpdatedEvents = new Subject<ExperienceUpdatedEvent>();

  constructor(
    private http: HttpClient,
    private loginStreamService: LoginStreamService
  ) {
    this.loginStreamService.loggedOut$.subscribe(() => this.closeHub());
  }

  // A connection belongs to the account that opened it
  private closeHub(): void {
    void this.hubConnection?.stop();
    this.hubConnection = undefined;
    this.handlersRegistered = false;
    this.connectPromise = null;
    this.currentUserId = null;
  }

  public initHub(userId: string) {
    if (this.currentUserId && this.currentUserId !== userId) this.closeHub();
    this.currentUserId = userId;

    if (!this.hubConnection) {
      const hub = buildHub(this.gameHubUrl, this.loginStreamService);
      this.hubConnection = hub;

      hub.onreconnected(() => {
        if (this.currentUserId) {
          hub
            .invoke('JoinPlayerGroup', this.currentUserId)
            .catch(err =>
              console.error('Failed to rejoin game player group:', err)
            );
        }
      });
    }

    if (!this.handlersRegistered) {
      this.hubConnection.on(
        'LeveledUp',
        (userId: string, newLevel: number, totalExperience: number) => {
          this.leveledUpEvents.next({ userId, newLevel, totalExperience });
        }
      );

      this.hubConnection.on(
        'ExperienceUpdated',
        (userId: string, totalExperience: number) => {
          this.experienceUpdatedEvents.next({ userId, totalExperience });
        }
      );

      this.handlersRegistered = true;
    }

    void this.ensureConnected();
  }

  public async updateLastActive(userId: string): Promise<void> {
    const connected = await this.ensureConnected();

    if (
      connected &&
      this.hubConnection?.state === signalR.HubConnectionState.Connected
    ) {
      try {
        await this.hubConnection.invoke('UpdateLastActive', userId);
        return;
      } catch (err) {
        console.warn(
          'SignalR activity update failed, falling back to HTTP.',
          err
        );
      }
    }

    await firstValueFrom(
      this.http.post<void>(`${this.apiUrl}Users/activity?userId=${userId}`, {})
    );
  }

  private async ensureConnected(): Promise<boolean> {
    if (!this.hubConnection) return false;

    if (this.getHubState() === signalR.HubConnectionState.Connected) {
      return true;
    }

    if (this.getHubState() === signalR.HubConnectionState.Disconnected) {
      if (!this.connectPromise) {
        const hub = this.hubConnection;
        this.connectPromise = startHub(hub, this.loginStreamService)
          .then(async () => {
            if (this.currentUserId) {
              await hub.invoke('JoinPlayerGroup', this.currentUserId);
            }
          })
          .catch(err => {
            console.error('GameHub connection failed:', err);
            throw err;
          })
          .finally(() => {
            this.connectPromise = null;
          });
      }

      try {
        await this.connectPromise;
      } catch {
        return false;
      }

      return this.getHubState() === signalR.HubConnectionState.Connected;
    }

    const started = Date.now();
    const timeoutMs = 2000;
    while (Date.now() - started < timeoutMs) {
      if (this.getHubState() === signalR.HubConnectionState.Connected) {
        return true;
      }
      if (this.getHubState() === signalR.HubConnectionState.Disconnected) {
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }

    return this.getHubState() === signalR.HubConnectionState.Connected;
  }

  private getHubState(): signalR.HubConnectionState {
    return (this.hubConnection?.state ??
      signalR.HubConnectionState.Disconnected) as signalR.HubConnectionState;
  }
}
