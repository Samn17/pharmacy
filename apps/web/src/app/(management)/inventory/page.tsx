'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  PERMISSIONS,
  receiveBatchSchema,
  ReceiveBatchInput,
  stockAdjustmentSchema,
  StockAdjustmentInput,
} from '@pharmacy/shared';
import {
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  SlidersHorizontal,
  History,
  Boxes,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';

interface BatchItem {
  id: string;
  batchNumber: string;
  rackNo: string | null;
  createdAt: string;
  expiryDate: string;
  purchaseCost: string;
  sellingPrice: string;
  qtyReceived: number;
  qtySold: number;
  qtyAvailable: number;
  supplier: { id: string; name: string } | null;
  computedStatus: 'ACTIVE' | 'NEAR_EXPIRY' | 'EXPIRED' | 'DEPLETED';
}

interface MedicineBatchGroup {
  medicineId: string;
  sku: string;
  name: string;
  genericName: string | null;
  categoryName: string;
  totalAvailable: number;
  batches: BatchItem[];
}

interface MovementRow {
  id: string;
  type: string;
  quantityDelta: number;
  reason: string | null;
  createdAt: string;
  medicine: { sku: string; name: string };
  batch: { batchNumber: string } | null;
  actorUser: { username: string; fullName: string };
}

export default function InventoryPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canReceive = hasPermission(PERMISSIONS.INVENTORY_RECEIVE);
  const canAdjust = hasPermission(PERMISSIONS.INVENTORY_ADJUST);

  const [tab, setTab] = useState<'batches' | 'movements'>('batches');
  const [search, setSearch] = useState('');
  const [expiryFilter, setExpiryFilter] = useState('all');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showReceive, setShowReceive] = useState(false);
  const [adjustBatch, setAdjustBatch] = useState<{ id: string; label: string } | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['inventory', 'batches', search, expiryFilter],
    queryFn: () => {
      const p = new URLSearchParams();
      if (search.trim()) p.set('search', search.trim());
      if (expiryFilter !== 'all') p.set('expiryFilter', expiryFilter);
      return apiFetch<{ items: MedicineBatchGroup[] }>(`/inventory/batches?${p.toString()}`);
    },
    enabled: tab === 'batches',
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements'],
    queryFn: () => apiFetch<{ items: MovementRow[] }>('/inventory/movements?limit=40'),
    enabled: tab === 'movements',
  });

  const medicinesSelectQuery = useQuery({
    queryKey: ['medicines', 'select'],
    queryFn: () => apiFetch<{ items: { id: string; name: string; sku: string }[] }>('/medicines?limit=100'),
    enabled: showReceive,
  });

  const receiveForm = useForm<ReceiveBatchInput>({
    resolver: zodResolver(receiveBatchSchema),
    defaultValues: { qtyReceived: 10 },
  });

  const adjustForm = useForm<StockAdjustmentInput>({
    resolver: zodResolver(stockAdjustmentSchema),
    defaultValues: { type: 'ADJUSTMENT_OUT', quantity: 1 },
  });

  const receiveMutation = useMutation({
    mutationFn: (data: ReceiveBatchInput) =>
      apiFetch('/inventory/batches/receive', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      toast.success('Batch received into stock');
      setShowReceive(false);
      receiveForm.reset();
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const adjustMutation = useMutation({
    mutationFn: (data: StockAdjustmentInput) =>
      apiFetch('/inventory/adjustments', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      toast.success('Stock adjustment recorded');
      setAdjustBatch(null);
      adjustForm.reset();
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const toggleExpand = (id: string) =>
    setExpanded((prev) => ({ ...prev, [id]: prev[id] === undefined ? false : !prev[id] }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stock Management"
        subtitle="Batch-level quantities, rack locations, adjustments, and immutable stock ledger"
        icon={Boxes}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={tab === 'batches' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTab('batches')}
              className="gap-1.5"
            >
              <Boxes className="h-4 w-4" /> Batch Management
            </Button>
            <Button
              variant={tab === 'movements' ? 'default' : 'outline'}
              size="sm"
              onClick={() => setTab('movements')}
              className="gap-1.5"
            >
              <History className="h-4 w-4" /> Stock Ledger
            </Button>
            {canReceive && (
              <Button size="sm" onClick={() => setShowReceive(true)} className="gap-1.5">
                <Plus className="h-4 w-4" /> Receive Batch
              </Button>
            )}
          </div>
        }
      />

      {tab === 'batches' ? (
        <div className="space-y-4">
          {/* Filter Bar (matching Reference Image 1) */}
          <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search medicine, SKU, or batch number..."
                className="pl-9 h-10"
              />
            </div>

            <select
              value={expiryFilter}
              onChange={(e) => setExpiryFilter(e.target.value)}
              className="h-10 rounded-xl border border-emerald-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">All Expiry Statuses</option>
              <option value="active">Active Batches</option>
              <option value="near_expiry">Near Expiry (≤90 days)</option>
              <option value="expired">Expired (Blocked)</option>
            </select>
          </div>

          {/* Expandable Medicine Batch Cards (matching Reference Image 1) */}
          {batchesQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-32 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : (batchesQuery.data?.items.length ?? 0) === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center text-sm text-slate-500">
              No batches match your current filter.
            </div>
          ) : (
            <div className="space-y-3">
              {batchesQuery.data!.items.map((group, idx) => {
                const isOpen = expanded[group.medicineId] ?? idx === 0;
                return (
                  <div key={group.medicineId} className="glass-card rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleExpand(group.medicineId)}
                      className="w-full px-5 py-4 flex flex-wrap items-center justify-between gap-3 hover:bg-emerald-50/40 transition-colors text-left"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-bold text-slate-900 text-base">{group.name}</span>
                        <Badge variant="outline" className="font-mono text-[11px]">
                          SKU: #{group.sku}
                        </Badge>
                      </div>

                      <div className="flex items-center gap-3">
                        <Badge variant="warning">
                          Stocks Available : {group.totalAvailable}
                        </Badge>
                        {isOpen ? (
                          <ChevronUp className="h-4 w-4 text-slate-500" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-500" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div className="border-t border-emerald-100 overflow-x-auto">
                        {group.batches.length === 0 ? (
                          <p className="p-4 text-xs text-slate-500">No batches recorded yet.</p>
                        ) : (
                          <table className="w-full text-xs text-left">
                            <thead className="bg-emerald-50/70 text-slate-600 uppercase">
                              <tr>
                                <th className="px-4 py-3">Batch No</th>
                                <th className="px-4 py-3">Rack No</th>
                                <th className="px-4 py-3">Received Date</th>
                                <th className="px-4 py-3">Expiry Date</th>
                                <th className="px-4 py-3 text-right">Qty Received</th>
                                <th className="px-4 py-3 text-right">Qty Sold</th>
                                <th className="px-4 py-3 text-right">Qty Available</th>
                                <th className="px-4 py-3 text-right">Sell Price</th>
                                <th className="px-4 py-3">Status</th>
                                {canAdjust && <th className="px-4 py-3 text-right">Adjust</th>}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-emerald-100/60">
                              {group.batches.map((b) => (
                                <tr key={b.id} className="hover:bg-emerald-50/30">
                                  <td className="px-4 py-3 font-mono font-semibold text-slate-800">
                                    {b.batchNumber}
                                  </td>
                                  <td className="px-4 py-3 text-slate-600">{b.rackNo || '—'}</td>
                                  <td className="px-4 py-3 text-slate-600">
                                    {new Date(b.createdAt).toLocaleDateString('en-PK')}
                                  </td>
                                  <td className="px-4 py-3 text-slate-800 font-medium">
                                    {new Date(b.expiryDate).toLocaleDateString('en-PK')}
                                  </td>
                                  <td className="px-4 py-3 text-right">{b.qtyReceived}</td>
                                  <td className="px-4 py-3 text-right">{b.qtySold}</td>
                                  <td className="px-4 py-3 text-right font-bold text-slate-900">
                                    {b.qtyAvailable}
                                  </td>
                                  <td className="px-4 py-3 text-right font-semibold text-emerald-900">
                                    Rs. {b.sellingPrice}
                                  </td>
                                  <td className="px-4 py-3">
                                    {b.computedStatus === 'ACTIVE' ? (
                                      <Badge variant="mint">Active</Badge>
                                    ) : b.computedStatus === 'NEAR_EXPIRY' ? (
                                      <Badge variant="warning">Near Expiry</Badge>
                                    ) : b.computedStatus === 'EXPIRED' ? (
                                      <Badge variant="danger">Expired</Badge>
                                    ) : (
                                      <Badge variant="outline">Depleted</Badge>
                                    )}
                                  </td>
                                  {canAdjust && (
                                    <td className="px-4 py-3 text-right">
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => {
                                          adjustForm.setValue('batchId', b.id);
                                          setAdjustBatch({
                                            id: b.id,
                                            label: `${group.name} (${b.batchNumber})`,
                                          });
                                        }}
                                      >
                                        <SlidersHorizontal className="h-3.5 w-3.5" />
                                      </Button>
                                    </td>
                                  )}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Immutable Stock Movement Ledger */
        <div className="glass-card rounded-2xl overflow-hidden">
          {movementsQuery.isLoading ? (
            <div className="p-6 space-y-3">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-emerald-50/90 border-b border-emerald-100 uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Medicine</th>
                    <th className="px-4 py-3">Batch</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3 text-right">Delta</th>
                    <th className="px-4 py-3">Reason</th>
                    <th className="px-4 py-3">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100/70">
                  {(movementsQuery.data?.items ?? []).map((mv) => (
                    <tr key={mv.id} className="hover:bg-emerald-50/30">
                      <td className="px-4 py-3 text-slate-600">
                        {new Date(mv.createdAt).toLocaleString('en-PK', {
                          timeZone: 'Asia/Karachi',
                        })}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {mv.medicine.name}
                      </td>
                      <td className="px-4 py-3 font-mono">{mv.batch?.batchNumber || '—'}</td>
                      <td className="px-4 py-3">
                        <Badge variant="outline">{mv.type}</Badge>
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          mv.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {mv.quantityDelta > 0 ? `+${mv.quantityDelta}` : mv.quantityDelta}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{mv.reason || '—'}</td>
                      <td className="px-4 py-3 text-slate-700">{mv.actorUser.fullName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Receive Batch Modal */}
      {showReceive && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-emerald-200 shadow-2xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Receive Medicine Batch</h2>
              <button type="button" onClick={() => setShowReceive(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={receiveForm.handleSubmit((d) => receiveMutation.mutate(d))}
              className="grid sm:grid-cols-2 gap-4"
            >
              <div className="space-y-1 sm:col-span-2">
                <Label>Medicine *</Label>
                <select
                  {...receiveForm.register('medicineId')}
                  className="w-full h-11 rounded-xl border border-emerald-200 bg-white px-3 text-sm"
                >
                  <option value="">Select medicine...</option>
                  {(medicinesSelectQuery.data?.items ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Batch Number *</Label>
                <Input placeholder="BT260901" {...receiveForm.register('batchNumber')} />
              </div>
              <div className="space-y-1">
                <Label>Rack No</Label>
                <Input placeholder="R1-S2" {...receiveForm.register('rackNo')} />
              </div>
              <div className="space-y-1">
                <Label>Expiry Date *</Label>
                <Input type="date" {...receiveForm.register('expiryDate')} />
              </div>
              <div className="space-y-1">
                <Label>Qty Received *</Label>
                <Input type="number" min={1} {...receiveForm.register('qtyReceived')} />
              </div>
              <div className="space-y-1">
                <Label>Purchase Cost (PKR) *</Label>
                <Input placeholder="25.00" {...receiveForm.register('purchaseCost')} />
              </div>
              <div className="space-y-1">
                <Label>Selling Price (PKR) *</Label>
                <Input placeholder="33.00" {...receiveForm.register('sellingPrice')} />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowReceive(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={receiveMutation.isPending}>
                  {receiveMutation.isPending ? 'Saving...' : 'Receive Batch'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Stock Adjustment Modal */}
      {adjustBatch && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-emerald-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Adjust Batch Stock</h2>
              <button type="button" onClick={() => setAdjustBatch(null)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <p className="text-xs font-medium text-emerald-800">{adjustBatch.label}</p>
            <form
              onSubmit={adjustForm.handleSubmit((d) => adjustMutation.mutate(d))}
              className="space-y-4"
            >
              <div className="space-y-1">
                <Label>Adjustment Type</Label>
                <select
                  {...adjustForm.register('type')}
                  className="w-full h-11 rounded-xl border border-emerald-200 bg-white px-3 text-sm"
                >
                  <option value="ADJUSTMENT_OUT">Stock Out / Damage</option>
                  <option value="ADJUSTMENT_IN">Stock Count Gain (+)</option>
                  <option value="EXPIRED_WRITE_OFF">Expired Write-Off</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Quantity</Label>
                <Input type="number" min={1} {...adjustForm.register('quantity')} />
              </div>
              <div className="space-y-1">
                <Label>Audit Reason *</Label>
                <Input placeholder="Damaged strip / Physical count mismatch" {...adjustForm.register('reason')} />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setAdjustBatch(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={adjustMutation.isPending}>
                  {adjustMutation.isPending ? 'Applying...' : 'Apply Adjustment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
