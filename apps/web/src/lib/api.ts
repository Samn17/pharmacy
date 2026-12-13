import { isSupabaseConfigured } from '@/lib/supabase';
import { supabaseApiFetch } from '@/lib/supabase-api';

const API_BASE = process.env.NEXT_PUBLIC_API_V1_URL || 'http://localhost:4000/api/v1';

const ACCESS_KEY = 'msms_access_token';
const REFRESH_KEY = 'msms_refresh_token';

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function setTokens(accessToken: string | null, refreshToken: string | null) {
  if (typeof window === 'undefined') return;
  if (accessToken) localStorage.setItem(ACCESS_KEY, accessToken);
  else localStorage.removeItem(ACCESS_KEY);

  if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  else localStorage.removeItem(REFRESH_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  if (isSupabaseConfigured) {
    return supabaseApiFetch<T>(path, options);
  }

  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    let message = 'Request failed';
    try {
      const errData = await res.json();
      if (errData?.message) {
        message = Array.isArray(errData.message) ? errData.message[0] : errData.message;
      }
    } catch {
      // ignore non-json
    }
    throw new ApiError(message, res.status);
  }

  return res.json() as Promise<T>;
}
