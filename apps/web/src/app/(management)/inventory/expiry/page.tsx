'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Skeleton } from '@/components/ui/primitives';

interface BatchGroup {
  medicineId: string;
  sku: string;
  name: string;
  batches: {
    id: string;
    batchNumber: string;
    rackNo: string | null;
    expiryDate: string;
    qtyAvailable: number;
    computedStatus: 'ACTIVE' | 'NEAR_EXPIRY' | 'EXPIRED' | 'DEPLETED';
  }[];
}

export default function ExpiryManagementPage() {
  const [filter, setFilter] = useState<'near_expiry' | 'expired' | 'all'>('near_expiry');

  const query = useQuery({
    queryKey: ['inventory', 'expiry', filter],
    queryFn: () =>
      apiFetch<{ items: BatchGroup[] }>(`/inventory/batches?expiryFilter=${filter}&limit=50`),
  });

  const rows = (query.data?.items ?? []).flatMap((g) =>
    g.batches.map((b) => ({ ...b, medicineName: g.name, sku: g.sku })),
  );

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Expiry Management</h1>
          <p className="text-xs text-slate-500">
            Monitor expiring-soon and expired batches. Expired batches are automatically blocked at POS.
          </p>
        </div>
        <div className="flex gap-2">
          {(
            [
              ['near_expiry', 'Expiring Soon'],
              ['expired', 'Expired (Blocked)'],
              ['all', 'All Batches'],
            ] as const
          ).map(([val, label]) => (
            <Button
              key={val}
              size="sm"
              variant={filter === val ? 'default' : 'outline'}
              onClick={() => setFilter(val)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {query.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <CalendarClock className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No batches in this category</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Medicine</th>
                  <th className="px-5 py-3.5">Batch No</th>
                  <th className="px-5 py-3.5">Rack</th>
                  <th className="px-5 py-3.5">Expiry Date</th>
                  <th className="px-5 py-3.5 text-right">Qty Available</th>
                  <th className="px-5 py-3.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-bold text-slate-900">{r.medicineName}</td>
                    <td className="px-5 py-3.5 font-mono text-xs">{r.batchNumber}</td>
                    <td className="px-5 py-3.5 text-slate-600">{r.rackNo || '—'}</td>
                    <td className="px-5 py-3.5 text-slate-800">
                      {new Date(r.expiryDate).toLocaleDateString('en-PK')}
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold">{r.qtyAvailable}</td>
                    <td className="px-5 py-3.5">
                      {r.computedStatus === 'EXPIRED' ? (
                        <Badge variant="danger">Expired (Blocked)</Badge>
                      ) : r.computedStatus === 'NEAR_EXPIRY' ? (
                        <Badge variant="warning">Expiring Soon</Badge>
                      ) : (
                        <Badge variant="mint">Safe / Active</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
