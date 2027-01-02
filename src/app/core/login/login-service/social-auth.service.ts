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

  public async getGoogleAccessTokenFromSession(): Promise<string | null> {
    if (!this.supabase) {
      return null;
    }

    const { data, error } = await this.supabase.auth.getSession();
    if (error) {
      throw error;
    }

    if (data.session?.access_token) {
      return data.session.access_token;
    }

    // In supabase-js v2, OAuth callback exchange (?code= / #access_token=) can
    // finish asynchronously right after component init. Wait briefly for it.
    return new Promise<string | null>(resolve => {
      let settled = false;
      const finish = (token: string | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        subscription.unsubscribe();
        resolve(token);
      };

      const timeout = window.setTimeout(() => finish(null), 6000);
      const {
        data: { subscription }
      } = this.supabase!.auth.onAuthStateChange((_event, session) => {
        if (session?.access_token) {
          finish(session.access_token);
        }
      });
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
