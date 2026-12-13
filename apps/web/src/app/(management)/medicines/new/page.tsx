'use client';

import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createMedicineSchema, CreateMedicineInput } from '@pharmacy/shared';
import { ArrowLeft, Save } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui/primitives';

export default function AddMedicinePage() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const catsQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/categories'),
  });

  const {
    register,
    handleSubmit,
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

  const createMutation = useMutation({
    mutationFn: (data: CreateMedicineInput) =>
      apiFetch('/medicines', { method: 'POST', body: JSON.stringify(data) }),
    onSuccess: () => {
      toast.success('Medicine added to catalogue');
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      router.push('/medicines');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="max-w-3xl space-y-5">
      <div className="glass-card rounded-2xl p-5 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Add New Medicine</h1>
          <p className="text-xs text-slate-500">
            Enter medicine details along with initial selling price, stock quantity, and expiry date.
          </p>
        </div>
        <Link href="/medicines">
          <Button variant="outline" size="sm" className="gap-1.5">
            <ArrowLeft className="h-4 w-4" /> All Medicines
          </Button>
        </Link>
      </div>

      <form
        onSubmit={handleSubmit((d) => createMutation.mutate(d))}
        className="glass-card rounded-2xl p-6 space-y-5"
      >
        <div className="grid sm:grid-cols-2 gap-4">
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
              {(catsQuery.data ?? []).map((c) => (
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
            <Label>Reorder / Low-Stock Threshold</Label>
            <Input type="number" min={0} {...register('lowStockThreshold')} />
          </div>
        </div>

        <div className="rounded-xl bg-slate-50/80 border border-slate-200/80 p-4 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Initial Stock, Pricing &amp; Expiry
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
              <Label>Initial Quantity</Label>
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

        <div className="flex flex-wrap items-center justify-between gap-4">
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
          <Link href="/medicines">
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </Link>
          <Button type="submit" disabled={isSubmitting || createMutation.isPending} className="gap-1.5">
            <Save className="h-4 w-4" />
            {createMutation.isPending ? 'Saving...' : 'Save Medicine'}
          </Button>
        </div>
      </form>
    </div>
  );
}
