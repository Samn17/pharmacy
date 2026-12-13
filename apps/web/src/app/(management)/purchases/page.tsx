'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Truck, Plus, PackageCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';

interface PurchaseItemRow {
  id: string;
  medicineId: string;
  orderedQty: number;
  receivedQty: number;
  unitPurchaseCost: string;
  lineTotal: string;
  medicine: { id: string; name: string; sku: string };
}

interface PurchaseRow {
  id: string;
  purchaseNumber: string;
  invoiceRef: string | null;
  purchaseDate: string;
  status: string;
  totalAmount: string;
  supplier: { id: string; name: string };
  items: PurchaseItemRow[];
}

export default function PurchasesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canCreate = hasPermission(PERMISSIONS.PURCHASES_MANAGE);
  const canReceive = hasPermission(PERMISSIONS.INVENTORY_RECEIVE);

  const [showCreate, setShowCreate] = useState(false);
  const [supplierId, setSupplierId] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [poLines, setPoLines] = useState<{ medicineId: string; orderedQty: number; unitPurchaseCost: string }[]>([
    { medicineId: '', orderedQty: 10, unitPurchaseCost: '25.00' },
  ]);

  const [receivingPo, setReceivingPo] = useState<PurchaseRow | null>(null);
  const [receiveLines, setReceiveLines] = useState<
    Record<string, { receiveQty: number; batchNumber: string; rackNo: string; expiryDate: string; sellingPrice: string }>
  >({});

  const purchasesQuery = useQuery({
    queryKey: ['purchases'],
    queryFn: () => apiFetch<PurchaseRow[]>('/purchases'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/suppliers'),
    enabled: showCreate,
  });

  const medsQuery = useQuery({
    queryKey: ['medicines', 'select'],
    queryFn: () => apiFetch<{ items: { id: string; name: string; sku: string }[] }>('/medicines?limit=100'),
    enabled: showCreate,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: supplierId || suppliersQuery.data?.[0]?.id,
          invoiceRef,
          items: poLines.filter((l) => l.medicineId),
        }),
      }),
    onSuccess: () => {
      toast.success('Purchase order created');
      setShowCreate(false);
      setInvoiceRef('');
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const receiveMutation = useMutation({
    mutationFn: () => {
      if (!receivingPo) throw new Error('No purchase selected');
      const items = Object.entries(receiveLines)
        .filter(([, v]) => v.receiveQty > 0 && v.batchNumber.trim() && v.expiryDate)
        .map(([purchaseItemId, v]) => ({ purchaseItemId, ...v }));
      return apiFetch(`/purchases/${receivingPo.id}/receive`, {
        method: 'POST',
        body: JSON.stringify({ items }),
      });
    },
    onSuccess: (res: unknown) => {
      const r = res as { receiptNo: string };
      toast.success(`Goods received (${r.receiptNo})`);
      setReceivingPo(null);
      queryClient.invalidateQueries({ queryKey: ['purchases'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openReceiveModal = (po: PurchaseRow) => {
    const init: Record<
      string,
      { receiveQty: number; batchNumber: string; rackNo: string; expiryDate: string; sellingPrice: string }
    > = {};
    const stamp = Date.now().toString().slice(-5);
    po.items.forEach((item, idx) => {
      const remaining = Math.max(0, item.orderedQty - item.receivedQty);
      if (remaining > 0) {
        init[item.id] = {
          receiveQty: remaining,
          batchNumber: `BT${stamp}-${idx + 1}`,
          rackNo: 'R1-S1',
          expiryDate: '2028-06-30',
          sellingPrice: (Number(item.unitPurchaseCost) * 1.2).toFixed(2),
        };
      }
    });
    setReceiveLines(init);
    setReceivingPo(po);
  };

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Purchases &amp; Goods Receiving</h1>
          <p className="text-xs text-slate-500">
            Create supplier purchase orders and receive batches with expiry dates into inventory.
          </p>
        </div>
        {canCreate && (
          <Button onClick={() => setShowCreate(true)} className="gap-1.5">
            <Plus className="h-4 w-4" /> New Purchase Order
          </Button>
        )}
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {purchasesQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (purchasesQuery.data?.length ?? 0) === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Truck className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No purchase orders recorded yet</p>
            <p className="text-xs text-slate-500">
              Create a purchase order, then click Receive Goods to add stock batches.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Purchase #</th>
                  <th className="px-5 py-3.5">Supplier</th>
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Total</th>
                  {canReceive && <th className="px-5 py-3.5 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchasesQuery.data!.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                      {p.purchaseNumber}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">{p.supplier.name}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {new Date(p.purchaseDate).toLocaleDateString('en-PK')}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge
                        variant={
                          p.status === 'RECEIVED'
                            ? 'mint'
                            : p.status === 'PARTIAL_RECEIVED'
                              ? 'warning'
                              : 'outline'
                        }
                      >
                        {p.status}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-slate-900">
                      Rs. {p.totalAmount}
                    </td>
                    {canReceive && (
                      <td className="px-5 py-3.5 text-right">
                        {p.status !== 'RECEIVED' && p.status !== 'CANCELLED' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openReceiveModal(p)}
                            className="gap-1.5"
                          >
                            <PackageCheck className="h-3.5 w-3.5" /> Receive Goods
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Purchase Order Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">New Purchase Order</h2>
              <button type="button" onClick={() => setShowCreate(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-4"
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
                    {(suppliersQuery.data ?? []).length === 0 ? (
                      <option value="">Add a supplier first</option>
                    ) : (
                      suppliersQuery.data!.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))
                    )}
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
                {poLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      required
                      value={line.medicineId}
                      onChange={(e) =>
                        setPoLines((prev) =>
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
                      placeholder="Qty"
                      value={line.orderedQty}
                      onChange={(e) =>
                        setPoLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, orderedQty: Number(e.target.value) || 1 } : l,
                          ),
                        )
                      }
                      className="col-span-3"
                    />
                    <Input
                      placeholder="Cost PKR"
                      value={line.unitPurchaseCost}
                      onChange={(e) =>
                        setPoLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, unitPurchaseCost: e.target.value } : l,
                          ),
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
                    setPoLines((p) => [
                      ...p,
                      { medicineId: '', orderedQty: 10, unitPurchaseCost: '25.00' },
                    ])
                  }
                >
                  + Add Line
                </Button>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {createMutation.isPending ? 'Creating...' : 'Create Purchase Order'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Goods Receiving Modal */}
      {receivingPo && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Receive Goods — {receivingPo.purchaseNumber}
              </h2>
              <button type="button" onClick={() => setReceivingPo(null)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                receiveMutation.mutate();
              }}
              className="space-y-4"
            >
              {receivingPo.items.map((item) => {
                const line = receiveLines[item.id];
                if (!line) return null;
                const remaining = item.orderedQty - item.receivedQty;
                return (
                  <div
                    key={item.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-3"
                  >
                    <div className="flex justify-between text-xs font-bold text-slate-900">
                      <span>{item.medicine.name}</span>
                      <span className="text-emerald-700">Remaining: {remaining}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      <div>
                        <Label>Receive Qty</Label>
                        <Input
                          type="number"
                          min={0}
                          max={remaining}
                          value={line.receiveQty}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [item.id]: { ...line, receiveQty: Number(e.target.value) || 0 },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Batch No</Label>
                        <Input
                          value={line.batchNumber}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [item.id]: { ...line, batchNumber: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Rack No</Label>
                        <Input
                          value={line.rackNo}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [item.id]: { ...line, rackNo: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Expiry Date</Label>
                        <Input
                          type="date"
                          value={line.expiryDate}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [item.id]: { ...line, expiryDate: e.target.value },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <Label>Sell Price</Label>
                        <Input
                          value={line.sellingPrice}
                          onChange={(e) =>
                            setReceiveLines((prev) => ({
                              ...prev,
                              [item.id]: { ...line, sellingPrice: e.target.value },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setReceivingPo(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={receiveMutation.isPending}>
                  {receiveMutation.isPending ? 'Receiving...' : 'Confirm Goods Receipt'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
