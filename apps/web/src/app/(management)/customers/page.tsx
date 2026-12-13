'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  _count: { sales: number };
}

export default function CustomersPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(PERMISSIONS.CUSTOMERS_MANAGE);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', address: '' });

  const customersQuery = useQuery({
    queryKey: ['customers'],
    queryFn: () => apiFetch<CustomerRow[]>('/customers'),
  });

  const createMutation = useMutation({
    mutationFn: () => apiFetch('/customers', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast.success('Customer saved');
      setShowAdd(false);
      setForm({ name: '', phone: '', address: '' });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Customers</h1>
          <p className="text-xs text-slate-500">Optional customer records for repeat prescriptions &amp; invoices.</p>
        </div>
        {canManage && (
          <Button onClick={() => setShowAdd(true)} className="gap-1.5">
            <Plus className="h-4 w-4" /> Add Customer
          </Button>
        )}
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {customersQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (customersQuery.data?.length ?? 0) === 0 ? (
          <div className="p-12 text-center space-y-2">
            <UserCheck className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No customers registered yet</p>
            <p className="text-xs text-slate-500">Walk-in POS sales remain supported without registration.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Customer Name</th>
                  <th className="px-5 py-3.5">Phone</th>
                  <th className="px-5 py-3.5">Address</th>
                  <th className="px-5 py-3.5 text-right">Invoices</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customersQuery.data!.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-bold text-slate-900">{c.name}</td>
                    <td className="px-5 py-3.5 text-slate-700">{c.phone || '—'}</td>
                    <td className="px-5 py-3.5 text-slate-500 text-xs">{c.address || '—'}</td>
                    <td className="px-5 py-3.5 text-right">
                      <Badge variant="mint">{c._count.sales}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Add Customer</h2>
              <button type="button" onClick={() => setShowAdd(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="space-y-1">
                <Label>Full Name *</Label>
                <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label>Address</Label>
                <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  Save Customer
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
