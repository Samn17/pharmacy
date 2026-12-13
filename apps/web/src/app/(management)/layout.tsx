'use client';

import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers';
import { ManagementShell } from '@/components/shell/ManagementShell';

export default function ManagementLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { user, isLoading } = useAuth();

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace('/login');
    }
  }, [user, isLoading, router]);

  if (isLoading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="glass-card rounded-2xl px-6 py-4 text-sm font-medium text-emerald-900">
          Verifying session...
        </div>
      </div>
    );
  }

  return <ManagementShell>{children}</ManagementShell>;
}
