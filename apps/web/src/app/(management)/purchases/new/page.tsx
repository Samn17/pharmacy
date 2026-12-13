'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui/primitives';

export default function NewPurchasePage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [lines, setLines] = useState([{ medicineId: '', orderedQty: 10, unitPurchaseCost: '25.00' }]);

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/suppliers'),
  });

  const medsQuery = useQuery({
    queryKey: ['medicines', 'select'],
    queryFn: () => apiFetch<{ items: { id: string; name: string; sku: string }[] }>('/medicines?limit=100'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supplierId || suppliersQuery.data?.[0]?.id,
          invoiceRef,
          items: lines.filter((l) => l.medicineId),
        }),
      }),
    onSuccess: () => {
      toast.success('Purchase order created');
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      router.push('/purchases');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="max-w-3xl space-y-5">
      <div className="glass-card rounded-2xl p-5 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">New Purchase Order</h1>
          <p className="text-xs text-slate-500">
            Create a supplier purchase order. Stock increases only when goods are received.
          </p>
        </div>
        <Link href="/purchases">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="h-4 w-4" /> Purchase History
          </Button>
        </Link>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMutation.mutate();
        }}
        className="glass-card rounded-2xl p-6 space-y-4"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label>Supplier *</Label>
            <select
              required
              value={supplierId || suppliersQuery.data?.[0]?.id || ''}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"
            >
              {(suppliersQuery.data ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Supplier Invoice Ref</Label>
            <Input
              placeholder="SUP-INV-001"
              value={invoiceRef}
              onChange={(e) => setInvoiceRef(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label>Order Items</Label>
          <div className="grid grid-cols-12 gap-2 text-xs font-semibold text-slate-600 px-0.5">
            <span className="col-span-6">Medicine *</span>
            <span className="col-span-3">Order Quantity *</span>
            <span className="col-span-3">Unit Cost (Rs.) *</span>
          </div>
          {lines.map((line, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <select
                required
                value={line.medicineId}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) => (i === idx ? { ...l, medicineId: e.target.value } : l)),
                  )
                }
                className="col-span-6 h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-xs"
              >
                <option value="">Select medicine...</option>
                {(medsQuery.data?.items ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.sku})
                  </option>
                ))}
              </select>
              <Input
                type="number"
                min={1}
                value={line.orderedQty}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) =>
                      i === idx ? { ...l, orderedQty: Number(e.target.value) || 1 } : l,
                    ),
                  )
                }
                className="col-span-3"
              />
              <Input
                value={line.unitPurchaseCost}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((l, i) => (i === idx ? { ...l, unitPurchaseCost: e.target.value } : l)),
                  )
                }
                className="col-span-3"
              />
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setLines((p) => [...p, { medicineId: '', orderedQty: 10, unitPurchaseCost: '25.00' }])
            }
            className="gap-1"
          >
            <Plus className="h-3.5 w-3.5" /> Add Line
          </Button>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="submit" disabled={createMutation.isPending} className="gap-1.5">
            <Save className="h-4 w-4" />
            {createMutation.isPending ? 'Creating...' : 'Create Purchase Order'}
          </Button>
        </div>
      </form>
    </div>
  );
}
