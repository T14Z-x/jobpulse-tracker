import { createClient, SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL_KEY = 'jt_supabase_url';
const SUPABASE_ANON_KEY = 'jt_supabase_anon_key';

const DEFAULT_PUBLIC_SUPABASE_URL = 'https://rzsqxucxlvfbvponfstb.supabase.co';
const DEFAULT_PUBLIC_SUPABASE_KEY = 'sb_publishable_Sz-padag0EiuItHYS7wyoA_Qje7_27f';

let cachedClient: SupabaseClient | null = null;
let lastUsedConfig: { url: string; anonKey: string } | null = null;

function sanitizeValue(raw?: string | null): string {
  return (raw || '')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .replace(/\/+$/, '');
}

export function getStoredSupabaseConfig(): { url: string; anonKey: string } {
  const envUrl = sanitizeValue(process.env.NEXT_PUBLIC_SUPABASE_URL) || DEFAULT_PUBLIC_SUPABASE_URL;
  const envKey =
    sanitizeValue(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    sanitizeValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    sanitizeValue(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    DEFAULT_PUBLIC_SUPABASE_KEY;

  if (typeof window === 'undefined') {
    return {
      url: envUrl,
      anonKey: envKey,
    };
  }

  const storedUrl = sanitizeValue(localStorage.getItem(SUPABASE_URL_KEY));
  const storedKey = sanitizeValue(localStorage.getItem(SUPABASE_ANON_KEY));

  return {
    url: storedUrl || envUrl,
    anonKey: storedKey || envKey,
  };
}

export function saveStoredSupabaseConfig(url: string, anonKey: string) {
  if (typeof window === 'undefined') return;
  const cleanUrl = sanitizeValue(url);
  const cleanKey = sanitizeValue(anonKey);

  if (cleanUrl) {
    localStorage.setItem(SUPABASE_URL_KEY, cleanUrl);
  } else {
    localStorage.removeItem(SUPABASE_URL_KEY);
  }

  if (cleanKey) {
    localStorage.setItem(SUPABASE_ANON_KEY, cleanKey);
  } else {
    localStorage.removeItem(SUPABASE_ANON_KEY);
  }

  cachedClient = null;
  lastUsedConfig = null;
}

/**
 * Custom fetch that tries direct Supabase connection first and seamlessly
 * falls back to same-origin `/api/supabase-proxy/...` if the user's ISP/network
 * blocks `*.supabase.co` DNS or if we need clean paused-database diagnostics.
 */
function createResilientFetch(supabaseOrigin: string): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      return await fetch(input, init);
    } catch (directErr) {
      if (typeof window === 'undefined') {
        throw directErr;
      }

      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;

      if (!rawUrl.startsWith(supabaseOrigin)) {
        throw directErr;
      }

      const relativePath = rawUrl.slice(supabaseOrigin.length).replace(/^\/+/, '');
      const proxyUrl = `/api/supabase-proxy/${relativePath}`;

      const mergedHeaders = new Headers(
        input instanceof Request ? input.headers : undefined
      );
      if (init?.headers) {
        const extra = new Headers(init.headers);
        extra.forEach((v, k) => mergedHeaders.set(k, v));
      }
      mergedHeaders.set('x-supabase-origin', supabaseOrigin);

      return await fetch(proxyUrl, {
        ...init,
        method: init?.method || (input instanceof Request ? input.method : 'GET'),
        headers: mergedHeaders,
      });
    }
  };
}

export function getSupabaseClient(): SupabaseClient | null {
  const { url, anonKey } = getStoredSupabaseConfig();

  if (!url || !anonKey) {
    return null;
  }

  if (
    cachedClient &&
    lastUsedConfig?.url === url &&
    lastUsedConfig?.anonKey === anonKey
  ) {
    return cachedClient;
  }

  try {
    const parsedOrigin = new URL(url).origin;
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
      global: {
        fetch: createResilientFetch(parsedOrigin),
      },
    });
    lastUsedConfig = { url, anonKey };
    return cachedClient;
  } catch (err) {
    console.error('Failed to initialize Supabase client:', err);
    return null;
  }
}

export async function testSupabaseConnection(
  url: string,
  anonKey: string
): Promise<{ success: boolean; message: string }> {
  try {
    const cleanUrl = sanitizeValue(url);
    const cleanKey = sanitizeValue(anonKey);

    if (!cleanUrl.startsWith('https://')) {
      return { success: false, message: 'URL must start with https://' };
    }
    const parsedOrigin = new URL(cleanUrl).origin;
    const client = createClient(cleanUrl, cleanKey, {
      global: {
        fetch: createResilientFetch(parsedOrigin),
      },
    });

    const { error } = await client.from('jobs').select('id').limit(1);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205') {
        return {
          success: true,
          message:
            'Connected to Supabase! (Note: The `jobs` table does not exist yet. Run the SQL schema to create it.)',
        };
      }
      if (error.message?.toLowerCase().includes('paused')) {
        return {
          success: false,
          message:
            'Your Supabase project is currently paused due to inactivity. Open Supabase Dashboard → Restore project.',
        };
      }
      return { success: false, message: `Supabase Error: ${error.message}` };
    }
    return { success: true, message: 'Successfully connected to Supabase database!' };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return { success: false, message: `Connection failed: ${errorMsg}` };
  }
}
