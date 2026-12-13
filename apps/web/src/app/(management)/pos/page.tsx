'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search,
  Trash2,
  PauseCircle,
  PlayCircle,
  History,
  ShoppingCart,
  Pill,
  Plus,
  Minus,
  Printer,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReceiptModal, ReceiptSale } from '@/components/pos/ReceiptModal';

interface PosMedicine {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  genericName: string | null;
  unitLabel: string;
  categoryId?: string;
  categoryName?: string;
  requiresPrescription: boolean;
  totalAvailable: number;
  sellingPrice: string | null;
}

interface CartLine {
  medicineId: string;
  name: string;
  unitLabel: string;
  requiresPrescription: boolean;
  available: number;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
}

type PaymentMethodType = 'CASH' | 'BANK_TRANSFER' | 'EASYPAISA' | 'JAZZCASH' | 'CARD';

export default function PosPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const customerInputRef = useRef<HTMLInputElement>(null);

  const canDiscount = hasPermission(PERMISSIONS.SALES_DISCOUNT);

  const [query, setQuery] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');
  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<{ id: string; name: string } | null>(null);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [heldBills, setHeldBills] = useState<{ label: string; lines: CartLine[] }[]>([]);
  const [billDiscount, setBillDiscount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('CASH');
  const [cashReceived, setCashReceived] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(
    () => `pos_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  );
  const [completedSale, setCompletedSale] = useState<ReceiptSale | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/categories'),
  });

  const catalogQuery = useQuery({
    queryKey: ['pos', 'catalog', query],
    queryFn: () => apiFetch<PosMedicine[]>(`/sales/pos-search?q=${encodeURIComponent(query)}`),
  });

  const customerSearchQuery = useQuery({
    queryKey: ['pos', 'customers', customerQuery],
    queryFn: () =>
      apiFetch<{ id: string; name: string; phone: string | null }[]>(
        `/sales/customers/search?q=${encodeURIComponent(customerQuery)}`,
      ),
    enabled: customerQuery.trim().length > 1,
  });

  const filteredCatalog = useMemo(() => {
    const list = catalogQuery.data ?? [];
    if (selectedCat === 'all') return list;
    return list.filter((m) => m.categoryId === selectedCat);
  }, [catalogQuery.data, selectedCat]);

  const subtotal = useMemo(
    () =>
      lines.reduce(
        (sum, l) => sum + l.unitPrice * l.quantity * (1 - l.discountPercent / 100),
        0,
      ),
    [lines],
  );

  const discountNum = canDiscount ? Math.max(0, Number(billDiscount) || 0) : 0;
  const grandTotal = Math.max(0, subtotal - discountNum);
  const tenderedNum =
    paymentMethod === 'CASH' ? Number(cashReceived) || 0 : Number(cashReceived) || grandTotal;
  const changeDue = Math.max(0, tenderedNum - grandTotal);

  const addMedicine = (m: PosMedicine) => {
    if (m.totalAvailable <= 0 || !m.sellingPrice) {
      toast.error(`${m.name} has no active non-expired stock`);
      return;
    }
    const price = Number(m.sellingPrice);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.medicineId === m.id);
      if (idx >= 0) {
        const copy = [...prev];
        if (copy[idx].quantity + 1 > m.totalAvailable) {
          toast.error(`Only ${m.totalAvailable} ${m.unitLabel} available`);
          return prev;
        }
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          medicineId: m.id,
          name: m.name,
          unitLabel: m.unitLabel,
          requiresPrescription: m.requiresPrescription,
          available: m.totalAvailable,
          quantity: 1,
          unitPrice: price,
          discountPercent: 0,
        },
      ];
    });
  };

  const saleMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReceiptSale>('/sales', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey,
          customerId: selectedCustomer?.id ?? null,
          paymentMethod,
          billDiscount: discountNum.toFixed(2),
          amountTendered: tenderedNum.toFixed(2),
          notes,
          items: lines.map((l) => ({
            medicineId: l.medicineId,
            quantity: l.quantity,
            discountPercent: canDiscount ? l.discountPercent : 0,
          })),
        }),
      }),
    onSuccess: (sale) => {
      toast.success(`Invoice ${sale.invoiceNumber} completed`);
      setCompletedSale(sale);
      setTimeout(() => {
        if (typeof window !== 'undefined') window.print();
      }, 250);
      setLines([]);
      setBillDiscount('0');
      setCashReceived('');
      setNotes('');
      setSelectedCustomer(null);
      setIdempotencyKey(`pos_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
      queryClient.invalidateQueries({ queryKey: ['medicines'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['sales'] });
      queryClient.invalidateQueries({ queryKey: ['pos'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleCompleteSale = () => {
    if (lines.length === 0) {
      toast.error('Add at least one medicine to the bill');
      return;
    }
    if (tenderedNum < grandTotal) {
      toast.error(`Amount paid must be at least Rs. ${grandTotal.toFixed(2)}`);
      return;
    }
    saleMutation.mutate();
  };

  const handleHold = () => {
    if (lines.length === 0) return;
    setHeldBills((prev) => [
      ...prev,
      { label: `Held #${prev.length + 1} (${lines.length} items)`, lines },
    ]);
    setLines([]);
    toast.info('Bill placed on hold');
  };

  const handleRestoreHeld = () => {
    if (heldBills.length === 0) return;
    const [first, ...rest] = heldBills;
    setLines(first.lines);
    setHeldBills(rest);
    toast.info('Restored held bill');
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerInputRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleHold();
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleRestoreHeld();
      } else if (e.key === 'F12') {
        e.preventDefault();
        handleCompleteSale();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="New Sale / POS"
        subtitle="Fast counter billing with FEFO batch allocation and instant invoice printing"
        icon={ShoppingCart}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden xl:inline text-[11px] text-slate-400 mr-2">
              F2 Search • F4 Customer • F8 Hold
            </span>
            {heldBills.length > 0 && (
              <Button variant="secondary" size="sm" onClick={handleRestoreHeld} className="gap-1.5">
                <PlayCircle className="h-3.5 w-3.5" /> Held ({heldBills.length})
              </Button>
            )}
            <Link href="/sales">
              <Button variant="outline" size="sm" className="gap-1.5">
                <History className="h-3.5 w-3.5" /> Sales History
              </Button>
            </Link>
          </div>
        }
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Search, Category Pills & Quick-Pick Medicine Grid */}
        <div className="lg:col-span-7 glass-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="relative">
            <Search className="h-4 w-4 text-emerald-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              ref={searchInputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Scan barcode or search medicine name, generic, SKU... (F2)"
              className="pl-10 h-11 bg-white/95"
            />
          </div>

          {/* Category Pills */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCat('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                selectedCat === 'all'
                  ? 'bg-emerald-600 text-white shadow-2xs'
                  : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              All
            </button>
            {(categoriesQuery.data ?? []).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCat(cat.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  selectedCat === cat.id
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Medicine Quick-Pick Grid (matching Reference 4) */}
          {catalogQuery.isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <Skeleton key={i} className="h-32 rounded-2xl" />
              ))}
            </div>
          ) : filteredCatalog.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              No active medicines found in this filter.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 max-h-[520px] overflow-y-auto pr-1">
              {filteredCatalog.map((m) => {
                const disabled = m.totalAvailable <= 0 || !m.sellingPrice;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => addMedicine(m)}
                    className={`rounded-2xl border p-3.5 text-left flex flex-col justify-between gap-2 transition-all ${
                      disabled
                        ? 'bg-slate-50/60 border-slate-200/60 opacity-50 cursor-not-allowed'
                        : 'bg-white/90 border-slate-200/80 hover:border-emerald-400 hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1">
                      <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                        <Pill className="h-4 w-4" />
                      </div>
                      {m.requiresPrescription && <Badge variant="warning">Rx</Badge>}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-900 line-clamp-2 leading-snug">
                        {m.name}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {m.totalAvailable} {m.unitLabel}
                      </p>
                    </div>
                    <p className="text-xs font-extrabold text-emerald-700">
                      {m.sellingPrice ? `Rs. ${m.sellingPrice}` : 'Out of stock'}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Cart & Checkout Panel */}
        <div className="lg:col-span-5 glass-card rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Customer Selector */}
          <div className="relative">
            {selectedCustomer ? (
              <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-emerald-900">
                <span>Customer: {selectedCustomer.name}</span>
                <button type="button" onClick={() => setSelectedCustomer(null)}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                <Input
                  ref={customerInputRef}
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Customer: Walk-in Customer — or search (F4)"
                  className="h-9 text-xs bg-white/95"
                />
                {customerQuery.trim().length > 1 && (customerSearchQuery.data ?? []).length > 0 && (
                  <div className="absolute left-0 right-0 z-30 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg divide-y">
                    {customerSearchQuery.data!.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomer({ id: c.id, name: c.name });
                          setCustomerQuery('');
                        }}
                        className="w-full px-3 py-2 text-left text-xs hover:bg-emerald-50"
                      >
                        <strong>{c.name}</strong> {c.phone ? `(${c.phone})` : ''}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Cart Items */}
          <div className="border border-slate-200/80 rounded-xl bg-white/80 overflow-hidden">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50/90 border-b border-slate-200/70 text-[11px] uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-2 py-2.5 text-center">Qty</th>
                  <th className="px-2 py-2.5 text-right">Price</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                  <th className="px-2 py-2.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-10 text-center text-slate-400">
                      Click any medicine card on the left to add to bill.
                    </td>
                  </tr>
                ) : (
                  lines.map((line, idx) => {
                    const lineTotal =
                      line.unitPrice * line.quantity * (1 - line.discountPercent / 100);
                    return (
                      <tr key={line.medicineId}>
                        <td className="px-3 py-2.5">
                          <p className="font-bold text-slate-900 leading-tight">{line.name}</p>
                          <p className="text-[10px] text-slate-400">
                            {line.available} {line.unitLabel} avail
                          </p>
                        </td>
                        <td className="px-2 py-2.5">
                          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, quantity: Math.max(1, l.quantity - 1) } : l,
                                  ),
                                )
                              }
                              className="p-1 text-slate-500 hover:text-slate-900"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-6 text-center font-bold">{line.quantity}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx
                                      ? { ...l, quantity: Math.min(l.available, l.quantity + 1) }
                                      : l,
                                  ),
                                )
                              }
                              className="p-1 text-slate-500 hover:text-slate-900"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="px-2 py-2.5 text-right text-slate-600">
                          {line.unitPrice.toFixed(0)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                          Rs. {lineTotal.toFixed(2)}
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="space-y-2 text-xs pt-1">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-semibold text-slate-900">Rs. {subtotal.toFixed(2)}</span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Discount (Rs.)</span>
              <Input
                type="number"
                min={0}
                disabled={!canDiscount}
                value={billDiscount}
                onChange={(e) => setBillDiscount(e.target.value)}
                className="h-8 w-24 text-right text-xs"
              />
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200/80">
              <span className="text-sm font-bold text-slate-900">Total</span>
              <span className="text-2xl font-extrabold text-emerald-700">
                Rs. {grandTotal.toFixed(2)}
              </span>
            </div>
          </div>

          {/* Payment */}
          <div className="space-y-3 pt-1">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethodType)}
                  className="w-full h-9 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium"
                >
                  <option value="CASH">Cash</option>
                  <option value="EASYPAISA">EasyPaisa</option>
                  <option value="JAZZCASH">JazzCash</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CARD">Card</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-slate-600 block mb-1">
                  Paid Amount (Change: Rs. {changeDue.toFixed(0)})
                </label>
                <Input
                  type="number"
                  min={0}
                  placeholder={grandTotal.toFixed(2)}
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  className="h-9 text-xs font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                disabled={saleMutation.isPending || lines.length === 0}
                onClick={handleCompleteSale}
                className="col-span-2 gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700"
              >
                <Printer className="h-4 w-4" />
                {saleMutation.isPending ? 'Processing...' : 'Complete & Print'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setLines([])}
                className="gap-1"
              >
                Clear Cart
              </Button>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={handleHold} className="gap-1 text-xs">
                <PauseCircle className="h-3.5 w-3.5" /> Hold (F8)
              </Button>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Note / Rx ref (optional)"
                className="h-8 text-xs"
              />
            </div>
          </div>
        </div>
      </div>

      {completedSale && (
        <ReceiptModal sale={completedSale} onClose={() => setCompletedSale(null)} />
      )}
    </div>
  );
}
