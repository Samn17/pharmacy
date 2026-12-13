'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getAccessToken } from '@/lib/api';

export default function RootRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    const token = getAccessToken();
    router.replace(token ? '/dashboard' : '/login');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="glass-card rounded-2xl px-6 py-4 text-sm font-medium text-emerald-900">
        Loading Medical Store Management System...
      </div>
    </div>
  );
}
