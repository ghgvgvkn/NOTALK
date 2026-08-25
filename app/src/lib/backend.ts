// One place decides which backend the app talks to.
//
// No Supabase credentials yet → MockBackend, and the whole app still runs
// end to end. Add the two values to app.json → SupabaseBackend, and not a
// single screen changes, because both satisfy the same NoTalkBackend contract.

import Constants from 'expo-constants';
import { MockBackend } from '@engine/api/mock.ts';
import { SupabaseBackend } from '@engine/api/supabase.ts';
import type { NoTalkBackend } from '@engine/api/backend.ts';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string; supabaseAnonKey?: string; googleMapsKey?: string;
};

export const config = {
  supabaseUrl: extra.supabaseUrl ?? '',
  supabaseAnonKey: extra.supabaseAnonKey ?? '',
  googleMapsKey: extra.googleMapsKey ?? '',
};

export const isLive = Boolean(config.supabaseUrl && config.supabaseAnonKey);

let instance: NoTalkBackend | null = null;

export function backend(): NoTalkBackend {
  if (instance) return instance;
  if (isLive) {
    // Imported lazily so the mock path never pulls in the client.
    const { createClient } = require('@supabase/supabase-js');
    require('react-native-url-polyfill/auto');
    const AsyncStorage = require('@react-native-async-storage/async-storage').default;
    const client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
      auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    });
    instance = new SupabaseBackend(client);
  } else {
    instance = new MockBackend();
  }
  return instance;
}

/** Shown in Settings so it is never a mystery which data the app is on. */
export const backendLabel = isLive ? 'Live · Supabase' : 'Demo data · not connected';
