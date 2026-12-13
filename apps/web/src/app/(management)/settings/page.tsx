'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button, Input, Label, Skeleton, Textarea } from '@/components/ui/primitives';

interface StoreSettingData {
  storeName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  currency: string;
  timezone: string;
  nearExpiryAlertDays: number;
  receiptFooter: string | null;
}

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    storeName: '',
    phone: '',
    email: '',
    address: '',
    nearExpiryAlertDays: 90,
    receiptFooter: '',
  });

  const storeQuery = useQuery({
    queryKey: ['store', 'profile'],
    queryFn: () => apiFetch<StoreSettingData>('/settings/store'),
  });

  useEffect(() => {
    if (storeQuery.data) {
      setForm({
        storeName: storeQuery.data.storeName || '',
        phone: storeQuery.data.phone || '',
        email: storeQuery.data.email || '',
        address: storeQuery.data.address || '',
        nearExpiryAlertDays: storeQuery.data.nearExpiryAlertDays || 90,
        receiptFooter: storeQuery.data.receiptFooter || '',
      });
    }
  }, [storeQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/settings/store', {
        method: 'PATCH',
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      toast.success('Store settings saved');
      queryClient.invalidateQueries({ queryKey: ['store', 'profile'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  if (storeQuery.isLoading) {
    return <Skeleton className="h-96 w-full rounded-2xl" />;
  }

  return (
    <div className="max-w-3xl space-y-5">
      <div className="glass-card rounded-2xl p-5">
        <h1 className="text-lg font-bold text-slate-900">Store &amp; Receipt Settings</h1>
        <p className="text-xs text-slate-500">
          Configure your store profile, expiry warning window, and printed receipt footer.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="glass-card rounded-2xl p-6 space-y-4"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Store Name</Label>
            <Input
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Near-Expiry Alert Window (Days)</Label>
            <Input
              type="number"
              min={7}
              max={365}
              value={form.nearExpiryAlertDays}
              onChange={(e) =>
                setForm({ ...form, nearExpiryAlertDays: Number(e.target.value) || 90 })
              }
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Store Address</Label>
            <Input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Receipt Footer Note</Label>
            <Textarea
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saveMutation.isPending} className="gap-1.5">
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
          </Button>
        </div>
      </form>
    </div>
  );
}
