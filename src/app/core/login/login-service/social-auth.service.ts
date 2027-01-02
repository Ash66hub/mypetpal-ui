import { Injectable } from '@angular/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class SocialAuthService {
  private readonly supabase: SupabaseClient | null;

  constructor() {
    if (environment.supabaseUrl && environment.supabaseAnonKey) {
      this.supabase = createClient(
        environment.supabaseUrl,
        environment.supabaseAnonKey
      );
      return;
    }

    this.supabase = null;
  }

  public async signInWithGoogle(redirectTo: string): Promise<void> {
    if (!this.supabase) {
      throw new Error(
        'Supabase auth is not configured in environment settings.'
      );
    }

    const { error } = await this.supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo }
    });

    if (error) {
      throw error;
    }
  }

  public getOAuthErrorFromUrl(): string | null {
    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const error = query.get('error') || hash.get('error');
    if (!error) {
      return null;
    }

    const description =
      query.get('error_description') || hash.get('error_description');
    return description || error;
  }

  public async getGoogleAccessTokenFromSession(): Promise<string | null> {
    if (!this.supabase) {
      throw new Error(
        'Supabase auth is not configured in environment settings.'
      );
    }

    const oauthError = this.getOAuthErrorFromUrl();
    if (oauthError) {
      throw new Error(oauthError);
    }

    // Subscribe before calling getSession() so we cannot miss an auth event
    // fired while the OAuth callback (?code= / #access_token=) is exchanging.
    return new Promise<string | null>((resolve, reject) => {
      let settled = false;
      const finish = (token: string | null, err?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        subscription.unsubscribe();
        if (err !== undefined) {
          reject(err);
        } else {
          resolve(token);
        }
      };

      const timeout = window.setTimeout(() => finish(null), 6000);
      const {
        data: { subscription }
      } = this.supabase!.auth.onAuthStateChange((_event, session) => {
        if (session?.access_token) {
          finish(session.access_token);
        }
      });

      this.supabase!.auth.getSession()
        .then(({ data, error }) => {
          if (error) {
            finish(null, error);
          } else if (data.session?.access_token) {
            finish(data.session.access_token);
          }
        })
        .catch(err => finish(null, err));
    });
  }

  public async signOut(): Promise<void> {
    if (!this.supabase) {
      return;
    }

    const { error } = await this.supabase.auth.signOut();
    if (error) {
      throw error;
    }
  }
}
