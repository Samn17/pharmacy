'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { apiFetch, getRefreshToken, setTokens } from '@/lib/api';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

export interface StaffUser {
  id: string;
  username: string;
  fullName: string;
  email: string;
  pendingEmail?: string | null;
  phone: string | null;
  roleCode: string;
  roleName: string;
  permissions: string[];
}

interface AuthContextValue {
  user: StaffUser | null;
  isLoading: boolean;
  hasPermission: (permission: string) => boolean;
  setSession: (accessToken: string, refreshToken: string, user: StaffUser) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function AuthProviderInner({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase.auth.getSession().then(() => setAuthReady(true));
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    });
    return () => {
      listener.subscription.unsubscribe();
    };
  }, [queryClient]);

  const { data: user = null, isLoading } = useQuery<StaffUser | null>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        return await apiFetch<StaffUser>('/auth/me');
      } catch {
        setTokens(null, null);
        return null;
      }
    },
    enabled: authReady,
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  const setSession = (accessToken: string, refreshToken: string, staff: StaffUser) => {
    setTokens(accessToken, refreshToken);
    queryClient.setQueryData(['auth', 'me'], staff);
  };

  const logout = async () => {
    const rt = getRefreshToken();
    try {
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: rt }),
      });
    } catch {
      // ignore
    }
    setTokens(null, null);
    queryClient.clear();
    toast.success('Signed out');
  };

  const hasPermission = (permission: string) => {
    if (!user) return false;
    return user.permissions.includes(permission);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading: !authReady || isLoading,
        hasPermission,
        setSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within Providers');
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProviderInner>
        {children}
        <Toaster position="top-right" richColors closeButton />
      </AuthProviderInner>
    </QueryClientProvider>
  );
}
