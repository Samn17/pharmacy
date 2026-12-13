'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Plus, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';

interface ReturnRow {
  id: string;
  returnNumber: string;
  reason: string;
  totalRefund: string;
  createdAt: string;
  sale: { invoiceNumber: string };
  authorizedBy: { fullName: string };
}

interface EligibleSale {
  saleId: string;
  invoiceNumber: string;
  totalAmount: string;
  maxRefundable: string;
  items: {
    saleItemId: string;
    medicineName: string;
    soldQty: number;
    returnedQty: number;
    eligibleQty: number;
    unitRefund: string;
  }[];
}

export default function ReturnsPage() {
  const queryClient = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [eligible, setEligible] = useState<EligibleSale | null>(null);
  const [reason, setReason] = useState('');
  const [returnQtys, setReturnQtys] = useState<Record<string, { qty: number; isSaleable: boolean }>>({});

  const returnsQuery = useQuery({
    queryKey: ['returns'],
    queryFn: () => apiFetch<ReturnRow[]>('/returns'),
  });

  const lookupInvoice = async () => {
    if (!invoiceSearch.trim()) return;
    try {
      const data = await apiFetch<EligibleSale>(
        `/returns/eligible/${encodeURIComponent(invoiceSearch.trim())}`,
      );
      setEligible(data);
      const init: Record<string, { qty: number; isSaleable: boolean }> = {};
      for (const i of data.items) {
        init[i.saleItemId] = { qty: 0, isSaleable: true };
      }
      setReturnQtys(init);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invoice not found');
      setEligible(null);
    }
  };

  const submitMutation = useMutation({
    mutationFn: () => {
      if (!eligible) throw new Error('Lookup an invoice first');
      const items = Object.entries(returnQtys)
        .filter(([, v]) => v.qty > 0)
        .map(([saleItemId, v]) => ({
          saleItemId,
          quantity: v.qty,
          isSaleable: v.isSaleable,
        }));
      return apiFetch('/returns', {
        method: 'POST',
        body: JSON.stringify({
          saleId: eligible.saleId,
          reason,
          method: 'CASH',
          items,
        }),
      });
    },
    onSuccess: (res: unknown) => {
      const r = res as { returnNumber: string; totalRefund: string };
      toast.success(`Return ${r.returnNumber} processed (Refund Rs. ${r.totalRefund})`);
      setShowModal(false);
      setEligible(null);
      setInvoiceSearch('');
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['returns'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Returns & Refunds"
        subtitle="Invoice-linked customer returns, restock verification, and audited refunds"
        icon={RotateCcw}
        actions={
          <Button onClick={() => setShowModal(true)} className="gap-1.5">
            <Plus className="h-4 w-4" /> Process Return
          </Button>
        }
      />

      <div className="glass-card rounded-2xl overflow-hidden">
        {returnsQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (returnsQuery.data?.length ?? 0) === 0 ? (
          <div className="p-12 text-center space-y-2">
            <RotateCcw className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No sales returns recorded</p>
            <p className="text-xs text-slate-500">
              Completed returns and refunds will appear here with full audit history.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Return #</th>
                  <th className="px-5 py-3.5">Original Invoice</th>
                  <th className="px-5 py-3.5">Reason</th>
                  <th className="px-5 py-3.5">Authorized By</th>
                  <th className="px-5 py-3.5 text-right">Refund</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {returnsQuery.data!.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono font-bold text-slate-900">
                      {r.returnNumber}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-slate-700">
                      {r.sale.invoiceNumber}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{r.reason}</td>
                    <td className="px-5 py-3.5 text-slate-600">{r.authorizedBy.fullName}</td>
                    <td className="px-5 py-3.5 text-right font-bold text-red-600">
                      Rs. {r.totalRefund}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Process Sales Return</h2>
              <button type="button" onClick={() => setShowModal(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>

            <div className="flex gap-2">
              <Input
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Enter Invoice # (e.g. INV-1001)"
              />
              <Button type="button" variant="secondary" onClick={lookupInvoice} className="gap-1.5">
                <Search className="h-4 w-4" /> Lookup
              </Button>
            </div>

            {eligible && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitMutation.mutate();
                }}
                className="space-y-4"
              >
                <div className="flex justify-between text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <span>
                    Invoice: <strong>{eligible.invoiceNumber}</strong>
                  </span>
                  <span>
                    Max Refundable: <Badge variant="mint">Rs. {eligible.maxRefundable}</Badge>
                  </span>
                </div>

                <div className="space-y-2">
                  {eligible.items.map((item) => {
                    const state = returnQtys[item.saleItemId] || { qty: 0, isSaleable: true };
                    return (
                      <div
                        key={item.saleItemId}
                        className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div>
                          <p className="font-bold text-slate-900">{item.medicineName}</p>
                          <p className="text-slate-500">
                            Sold: {item.soldQty} • Eligible: {item.eligibleQty} • Rs. {item.unitRefund}/unit
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <Input
                            type="number"
                            min={0}
                            max={item.eligibleQty}
                            value={state.qty}
                            onChange={(e) =>
                              setReturnQtys((prev) => ({
                                ...prev,
                                [item.saleItemId]: {
                                  ...state,
                                  qty: Math.max(0, Math.min(item.eligibleQty, Number(e.target.value) || 0)),
                                },
                              }))
                            }
                            className="w-20 h-9 text-center"
                          />
                          <label className="flex items-center gap-1.5 text-slate-700">
                            <input
                              type="checkbox"
                              checked={state.isSaleable}
                              onChange={(e) =>
                                setReturnQtys((prev) => ({
                                  ...prev,
                                  [item.saleItemId]: { ...state, isSaleable: e.target.checked },
                                }))
                              }
                            />
                            Saleable (Restock)
                          </label>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1">
                  <Label>Return Reason *</Label>
                  <Input
                    required
                    placeholder="Customer returned unopened pack / wrong strength"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={submitMutation.isPending}>
                    {submitMutation.isPending ? 'Processing...' : 'Confirm Return & Refund'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
