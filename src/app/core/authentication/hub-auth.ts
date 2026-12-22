import * as signalR from '@microsoft/signalr';
import { LoginStreamService } from '../login/login-service/login-stream.service';

export const buildHub = (
  url: string,
  session: LoginStreamService
): signalR.HubConnection =>
  new signalR.HubConnectionBuilder()
    .withUrl(url, {
      withCredentials: true,
      accessTokenFactory: () => session.getFreshToken()
    })
    .withAutomaticReconnect()
    .build();

// SignalR doesn't retry a rejected negotiate, so renew the token and try once more
export const startHub = async (
  hub: signalR.HubConnection,
  session: LoginStreamService
): Promise<void> => {
  const token = session.getToken();

  try {
    await hub.start();
  } catch (error) {
    if (!token || !/\b401\b/.test(String(error))) throw error;

    await session.refreshAccessToken(token);
    await hub.start();
  }
};
