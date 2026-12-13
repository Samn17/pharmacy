'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createMedicineSchema, CreateMedicineInput, PERMISSIONS } from '@pharmacy/shared';
import {
  Pill,
  AlertTriangle,
  XCircle,
  Clock,
  Plus,
  Search,
  Edit2,
  Eye,
  Archive,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';

interface MedicineSummary {
  totalMedicines: number;
  lowStockCount: number;
  outOfStockCount: number;
  nearExpiryBatchCount: number;
  categories: { id: string; name: string; _count: { medicines: number } }[];
}

interface MedicineRow {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  genericName: string | null;
  strength: string | null;
  dosageForm: string | null;
  packSize: string | null;
  unitLabel: string;
  lowStockThreshold: number;
  requiresPrescription: boolean;
  isActive: boolean;
  category: { id: string; name: string };
  brand: { id: string; name: string } | null;
  totalAvailable: number;
  stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  purchaseCost: string | null;
  sellingPrice: string | null;
  nearestExpiry: string | null;
  nearestBatchNumber: string | null;
  nearestRackNo: string | null;
}

export default function MedicinesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(PERMISSIONS.MEDICINES_MANAGE);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('all');
  const [stockStatus, setStockStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<MedicineRow | null>(null);
  const [viewing, setViewing] = useState<MedicineRow | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['medicines', 'summary'],
    queryFn: () => apiFetch<MedicineSummary>('/medicines/summary'),
  });

  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (categoryId !== 'all') params.set('categoryId', categoryId);
  if (stockStatus !== 'all') params.set('stockStatus', stockStatus);
  params.set('page', String(page));
  params.set('limit', '12');

  const listQuery = useQuery({
    queryKey: ['medicines', 'list', params.toString()],
    queryFn: () =>
      apiFetch<{ items: MedicineRow[]; meta: { total: number; page: number; totalPages: number } }>(
        `/medicines?${params.toString()}`,
      ),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateMedicineInput>({
    resolver: zodResolver(createMedicineSchema),
    defaultValues: {
      unitLabel: 'Strip',
      lowStockThreshold: 10,
      requiresPrescription: false,
      isActive: true,
    },
  });

  const openCreate = () => {
    setEditing(null);
    reset({
      sku: '',
      barcode: '',
      name: '',
      genericName: '',
      strength: '',
      dosageForm: 'Tablet',
      packSize: '',
      unitLabel: 'Strip',
      lowStockThreshold: 10,
      requiresPrescription: false,
      isActive: true,
      categoryId: summaryQuery.data?.categories[0]?.id || '',
      brandId: '',
      initialQuantity: undefined,
      purchaseCost: '',
      sellingPrice: '',
      expiryDate: '',
      batchNumber: '',
      rackNo: '',
    });
    setShowModal(true);
  };

  const openEdit = (m: MedicineRow) => {
    setEditing(m);
    reset({
      sku: m.sku,
      barcode: m.barcode || '',
      name: m.name,
      genericName: m.genericName || '',
      strength: m.strength || '',
      dosageForm: m.dosageForm || '',
      packSize: m.packSize || '',
      unitLabel: m.unitLabel,
      lowStockThreshold: m.lowStockThreshold,
      requiresPrescription: m.requiresPrescription,
      isActive: m.isActive,
      categoryId: m.category.id,
      brandId: m.brand?.id || '',
      initialQuantity: m.totalAvailable,
      purchaseCost: m.purchaseCost || '',
      sellingPrice: m.sellingPrice || '',
      expiryDate: m.nearestExpiry ? new Date(m.nearestExpiry).toISOString().slice(0, 10) : '',
      batchNumber: m.nearestBatchNumber || '',
      rackNo: m.nearestRackNo || '',
    });
    setShowModal(true);
  };

  const saveMutation = useMutation({
    mutationFn: (data: CreateMedicineInput) =>
      editing
        ? apiFetch(`/medicines/${editing.id}`, { method: 'PATCH', body: JSON.stringify(data) })
        : apiFetch('/medicines', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      toast.success(editing ? 'Medicine updated successfully' : 'Medicine added to catalogue');
      setShowModal(false);
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const archiveMutation = useMutation({
    mutationFn: (m: MedicineRow) =>
      apiFetch(`/medicines/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !m.isActive }),
      }),
    onSuccess: () => {
      toast.success('Medicine status updated');
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="All Medicines"
        subtitle="Master medicine catalogue, stock levels, batch pricing, and expiry overview"
        icon={Pill}
        actions={
          <div className="flex items-center gap-2.5">
            <Badge variant="outline" className="px-3 py-1.5 text-xs">
              Total: {summaryQuery.data?.totalMedicines ?? 0} Medicines
            </Badge>
            {canManage && (
              <Button onClick={openCreate} className="gap-1.5">
                <Plus className="h-4 w-4" /> Add Medicine
              </Button>
            )}
          </div>
        }
      />
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-11 w-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <Pill className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total Medicines</p>
            <p className="text-2xl font-extrabold text-slate-900">
              {summaryQuery.data?.totalMedicines ?? 0}
            </p>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-11 w-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Low Stock Items</p>
            <p className="text-2xl font-extrabold text-slate-900">
              {summaryQuery.data?.lowStockCount ?? 0}
            </p>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-11 w-11 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
            <XCircle className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Out of Stock</p>
            <p className="text-2xl font-extrabold text-slate-900">
              {summaryQuery.data?.outOfStockCount ?? 0}
            </p>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-11 w-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Near Expiry Batches</p>
            <p className="text-2xl font-extrabold text-slate-900">
              {summaryQuery.data?.nearExpiryBatchCount ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* Category Filter Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => {
            setCategoryId('all');
            setPage(1);
          }}
          className={`rounded-2xl p-4 text-left transition-all border ${
            categoryId === 'all'
              ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
              : 'glass-card text-slate-800 hover:border-slate-300'
          }`}
        >
          <p className="text-xs opacity-80">All Categories</p>
          <p className="text-xl font-extrabold mt-1">{summaryQuery.data?.totalMedicines ?? 0}</p>
        </button>

        {(summaryQuery.data?.categories ?? []).slice(0, 5).map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => {
              setCategoryId(cat.id);
              setPage(1);
            }}
            className={`rounded-2xl p-4 text-left transition-all border ${
              categoryId === cat.id
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                : 'glass-card text-slate-800 hover:border-slate-300'
            }`}
          >
            <p className="text-xs opacity-80 truncate">{cat.name}</p>
            <p className="text-xl font-extrabold mt-1">{cat._count.medicines}</p>
          </button>
        ))}
      </div>

      {/* Toolbar & Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative w-full sm:w-72">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search medicine, generic, SKU, barcode..."
                className="pl-9 h-10"
              />
            </div>

            <select
              value={stockStatus}
              onChange={(e) => {
                setStockStatus(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800"
            >
              <option value="all">All Stock Status</option>
              <option value="IN_STOCK">In Stock</option>
              <option value="LOW_STOCK">Low Stock</option>
              <option value="OUT_OF_STOCK">Out of Stock</option>
            </select>
          </div>

          {canManage && (
            <Button onClick={openCreate} className="gap-1.5">
              <Plus className="h-4 w-4" /> Add New Medicine
            </Button>
          )}
        </div>

        {listQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (listQuery.data?.items.length ?? 0) === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No medicines match your current search or filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-emerald-50/70 border-b border-slate-200/80 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3.5 whitespace-nowrap">SKU</th>
                  <th className="px-4 py-3.5">Medicine Name</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Category</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Quantity</th>
                  <th className="px-4 py-3.5 text-right whitespace-nowrap">Selling Price</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Nearest Expiry</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Status</th>
                  {canManage && <th className="px-4 py-3.5 text-right whitespace-nowrap">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listQuery.data!.items.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {m.sku}
                    </td>
                    <td className="px-4 py-3.5 min-w-[200px]">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{m.name}</span>
                        {m.requiresPrescription && <Badge variant="warning">Rx</Badge>}
                        {!m.isActive && <Badge variant="outline">Archived</Badge>}
                      </div>
                      <p className="text-xs text-slate-500">
                        {m.genericName || m.dosageForm || '—'} {m.packSize ? `• ${m.packSize}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700 whitespace-nowrap">
                      {m.category.name}
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-slate-900 whitespace-nowrap">
                      {m.totalAvailable} {m.unitLabel}
                    </td>
                    <td className="px-4 py-3.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                      {m.sellingPrice ? `Rs. ${m.sellingPrice}` : '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {m.nearestExpiry
                        ? new Date(m.nearestExpiry).toLocaleDateString('en-PK')
                        : 'No active batch'}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {m.stockStatus === 'IN_STOCK' ? (
                        <Badge variant="mint">In Stock</Badge>
                      ) : m.stockStatus === 'LOW_STOCK' ? (
                        <Badge variant="warning">Low Stock</Badge>
                      ) : (
                        <Badge variant="danger">Out of Stock</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1">
                        <Button size="icon" variant="ghost" onClick={() => setViewing(m)} title="View details">
                          <Eye className="h-4 w-4 text-slate-600" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => openEdit(m)} title="Edit medicine">
                          <Edit2 className="h-4 w-4 text-emerald-700" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => archiveMutation.mutate(m)}
                          title={m.isActive ? 'Archive medicine' : 'Restore medicine'}
                        >
                          <Archive className="h-4 w-4 text-slate-400 hover:text-amber-600" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {listQuery.data && listQuery.data.meta.totalPages > 1 && (
          <div className="p-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
            <span>
              Page {page} of {listQuery.data.meta.totalPages} ({listQuery.data.meta.total} total)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= listQuery.data.meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* View Medicine Details Modal */}
      {viewing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">{viewing.name}</h2>
              <button type="button" onClick={() => setViewing(null)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 rounded-xl p-4 border border-slate-200/80">
              <div><span className="text-slate-400 block">SKU</span><strong className="font-mono">{viewing.sku}</strong></div>
              <div><span className="text-slate-400 block">Category</span><strong>{viewing.category.name}</strong></div>
              <div><span className="text-slate-400 block">Generic</span><strong>{viewing.genericName || '—'}</strong></div>
              <div><span className="text-slate-400 block">Brand</span><strong>{viewing.brand?.name || '—'}</strong></div>
              <div><span className="text-slate-400 block">Available Stock</span><strong>{viewing.totalAvailable} {viewing.unitLabel}</strong></div>
              <div><span className="text-slate-400 block">Selling Price</span><strong className="text-emerald-700">{viewing.sellingPrice ? `Rs. ${viewing.sellingPrice}` : '—'}</strong></div>
              <div><span className="text-slate-400 block">Batch / Rack</span><strong>{viewing.nearestBatchNumber || '—'} / {viewing.nearestRackNo || '—'}</strong></div>
              <div><span className="text-slate-400 block">Nearest Expiry</span><strong>{viewing.nearestExpiry ? new Date(viewing.nearestExpiry).toLocaleDateString('en-PK') : '—'}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setViewing(null)}>Close</Button>
              {canManage && (
                <Button onClick={() => { const m = viewing; setViewing(null); openEdit(m); }}>
                  Edit Medicine
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Medicine Modal (with Price, Expiry, Quantity & Active Status) */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Edit Medicine' : 'Add New Medicine'}
              </h2>
              <button type="button" onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit((d) => saveMutation.mutate(d))}
              className="space-y-5"
            >
              {/* Master Details */}
              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <Label>SKU *</Label>
                  <Input placeholder="TAB-101" {...register('sku')} />
                  {errors.sku && <p className="text-xs text-red-600">{errors.sku.message}</p>}
                </div>
                <div className="space-y-1">
                  <Label>Barcode</Label>
                  <Input placeholder="8964000..." {...register('barcode')} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label>Medicine Name *</Label>
                  <Input placeholder="Panadol Extra Tablet" {...register('name')} />
                  {errors.name && <p className="text-xs text-red-600">{errors.name.message}</p>}
                </div>
                <div className="space-y-1">
                  <Label>Generic Name</Label>
                  <Input placeholder="Paracetamol + Caffeine" {...register('genericName')} />
                </div>
                <div className="space-y-1">
                  <Label>Strength</Label>
                  <Input placeholder="500mg" {...register('strength')} />
                </div>
                <div className="space-y-1">
                  <Label>Category *</Label>
                  <select
                    {...register('categoryId')}
                    className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                  >
                    {(summaryQuery.data?.categories ?? []).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Unit Label *</Label>
                  <Input placeholder="Strip / Bottle / Box" {...register('unitLabel')} />
                </div>
                <div className="space-y-1">
                  <Label>Low Stock Threshold</Label>
                  <Input type="number" min={0} {...register('lowStockThreshold')} />
                </div>
              </div>

              {/* Stock, Pricing & Expiry Section */}
              <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  Stock, Pricing &amp; Expiry {editing ? '(Nearest Batch)' : '(Initial Batch)'}
                </p>
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label>Purchase Cost (Rs.)</Label>
                    <Input placeholder="25.00" {...register('purchaseCost')} />
                    {errors.purchaseCost && (
                      <p className="text-xs text-red-600">{errors.purchaseCost.message}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label>Selling Price (Rs.)</Label>
                    <Input placeholder="33.00" {...register('sellingPrice')} />
                    {errors.sellingPrice && (
                      <p className="text-xs text-red-600">{errors.sellingPrice.message}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label>Quantity</Label>
                    <Input type="number" min={0} placeholder="50" {...register('initialQuantity')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Expiry Date</Label>
                    <Input type="date" {...register('expiryDate')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Batch No</Label>
                    <Input placeholder="Auto if empty" {...register('batchNumber')} />
                  </div>
                  <div className="space-y-1">
                    <Label>Rack No</Label>
                    <Input placeholder="R1-S1" {...register('rackNo')} />
                  </div>
                </div>
              </div>

              {/* Flags & Status */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" {...register('requiresPrescription')} />
                  Prescription Required (Rx)
                </label>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" {...register('isActive')} />
                  Active Status (Visible for POS &amp; Inventory)
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSubmitting || saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving...' : 'Save Medicine'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
