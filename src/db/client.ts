import { createClient, isAuthRetryableFetchError, RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { toast } from 'sonner';
import type { Database } from '@/db/types';
import { resolveRuntimeUrl } from '@/config';

// Configuration
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  throw new Error('Missing Supabase environment variables. Please check your .env.local file.');
}

// ─── Session rejetée par l'API ────────────────────────────────────────────────
// Si le jeton de session enregistré dans le navigateur n'est plus accepté (jeton
// déjà renouvelé par un autre onglet, révoqué…), supabase-js continue de l'envoyer
// avec CHAQUE requête, même publique : l'API répond 401 partout, l'accueil reste
// en chargement et l'admin renvoie sur /unauthorized (constaté le 24/12/2026).
// Ici : sur un 401 de /rest/v1/ envoyé avec un jeton de session (pas la clé anon),
// on tente un renouvellement ; s'il échoue, on efface la session de ce navigateur
// (SIGNED_OUT → RequireAdmin renvoie vers la connexion), on prévient, et les
// lectures sont rejouées en visiteur pour que la page publique s'affiche.

const ANON_BEARER = `Bearer ${SUPABASE_KEY}`;
/** Récupération en cours, partagée par les requêtes rejetées en même temps. */
let recovering: Promise<string | null> | null = null;
/** Jeton obtenu par la dernière récupération : s'il est rejeté à son tour, inutile de renouveler encore. */
let lastRecoveredToken: string | null = null;

/** Renvoie le jeton avec lequel rejouer la requête, ou null pour la rejouer en visiteur. */
async function recoverRejectedSession(rejectedToken: string): Promise<string | null> {
  if (rejectedToken !== lastRecoveredToken) {
    const { data, error } = await db.auth.refreshSession();
    const fresh = data.session?.access_token;
    if (!error && fresh && fresh !== rejectedToken) {
      lastRecoveredToken = fresh;
      return fresh;
    }
    // Hors ligne / serveur indisponible : ce n'est pas la session qui est en cause, on la garde.
    if (error && isAuthRetryableFetchError(error)) throw error;
  }
  lastRecoveredToken = null;
  await db.auth.signOut({ scope: 'local' }).catch(() => undefined);
  toast.warning('Votre session a expiré', {
    id: 'session-expired',
    description: "Reconnectez-vous pour accéder à l'espace admin.",
    duration: 10000,
  });
  return null;
}

const sessionAwareFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (response.status !== 401) return response;

  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.includes('/rest/v1/')) return response;
  const headers = new Headers(init?.headers);
  const auth = headers.get('Authorization');
  if (!auth?.startsWith('Bearer ') || auth === ANON_BEARER) return response;

  let retryToken: string | null;
  try {
    recovering ??= recoverRejectedSession(auth.slice('Bearer '.length)).finally(() => {
      recovering = null;
    });
    retryToken = await recovering;
  } catch {
    return response;
  }

  // Une écriture ne se rejoue pas en visiteur : elle échouerait de toute façon (RLS),
  // l'erreur d'origine remonte et le message « session expirée » explique pourquoi.
  const method = (init?.method ?? 'GET').toUpperCase();
  if (retryToken === null && method !== 'GET' && method !== 'HEAD') return response;

  headers.set('Authorization', retryToken ? `Bearer ${retryToken}` : ANON_BEARER);
  return fetch(input, { ...init, headers });
};

// Create the Supabase client
export const db = createClient<Database>(resolveRuntimeUrl(SUPABASE_URL), SUPABASE_KEY, {
  global: { fetch: sessionAwareFetch },
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  },
  realtime: {
    params: {
      eventsPerSecond: 10
    }
  },
  db: {
    schema: 'public'
  }
});

// Types
export type RetryError = Error & {
  attempt?: number;
  maxAttempts?: number;
};

// Simple retry utility with better error handling
export const withRetry = async <T>(
  operation: () => Promise<T>,
  maxAttempts: number = 3
): Promise<T> => {
  let lastError: RetryError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error as RetryError;
      lastError.attempt = attempt;
      lastError.maxAttempts = maxAttempts;

      if (attempt === maxAttempts) {
        throw lastError;
      }

      // Exponential backoff with jitter
      const delay = Math.min(1000 * Math.pow(2, attempt - 1) + Math.random() * 1000, 10000);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  throw lastError || new Error('Max retry attempts reached');
};

// Real-time subscription helper with better typing
export type RealtimePayload<T> = {
  new: T | null;
  old: T | null;
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
};

export const subscribeToChanges = <T>(
  table: string,
  callback: (payload: RealtimePayload<T>) => void,
  filter?: string
): (() => void) => {
  const channel = db.channel(`${table}_changes`);
  
  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: table,
        filter: filter
      },
      (payload: RealtimePostgresChangesPayload<T>) => {
        const typedPayload: RealtimePayload<T> = {
          new: payload.new as T | null,
          old: payload.old as T | null,
          eventType: payload.eventType
        };
        callback(typedPayload);
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        console.log(`Subscribed to ${table} changes`);
      } else if (status === 'CHANNEL_ERROR') {
        console.error(`Error subscribing to ${table} changes`);
      }
    });

  return () => {
    channel.unsubscribe();
    console.log(`Unsubscribed from ${table} changes`);
  };
};

export default db; 