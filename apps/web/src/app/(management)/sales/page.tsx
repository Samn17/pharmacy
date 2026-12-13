'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, Printer, Eye, ClipboardList, Download } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Input, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReceiptModal, ReceiptSale } from '@/components/pos/ReceiptModal';

export default function SalesHistoryPage() {
  const [search, setSearch] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedSale, setSelectedSale] = useState<ReceiptSale | null>(null);

  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (paymentMethod !== 'all') params.set('paymentMethod', paymentMethod);
  params.set('page', String(page));
  params.set('limit', '15');

  const salesQuery = useQuery({
    queryKey: ['sales', 'list', params.toString()],
    queryFn: () =>
      apiFetch<{ items: ReceiptSale[]; meta: { total: number; page: number; totalPages: number } }>(
        `/sales?${params.toString()}`,
      ),
  });

  const exportCsv = () => {
    const rows = salesQuery.data?.items ?? [];
    const csv = [
      'Invoice #,Date,Cashier,Payment Method,Total (PKR)',
      ...rows.map(
        (s) =>
          `${s.invoiceNumber},${new Date(s.soldAt).toISOString()},"${s.cashier?.fullName || 'Staff'}",${s.paymentMethod},${s.totalAmount}`,
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sales-history.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales History"
        subtitle="Completed POS transactions, payment methods, and historical invoice reprints"
        icon={ClipboardList}
        actions={
          <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1.5">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
        }
      />

      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search invoice # or cashier..."
              className="pl-10"
            />
          </div>
          <select
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"
          >
            <option value="all">All Payment Methods</option>
            <option value="CASH">Cash</option>
            <option value="EASYPAISA">EasyPaisa</option>
            <option value="JAZZCASH">JazzCash</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CARD">Card</option>
          </select>
        </div>

        {salesQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (salesQuery.data?.items.length ?? 0) === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">No sales invoices found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-emerald-50/60 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Invoice #</th>
                  <th className="px-5 py-3.5">Date / Time (PKT)</th>
                  <th className="px-5 py-3.5">Cashier</th>
                  <th className="px-5 py-3.5">Method</th>
                  <th className="px-5 py-3.5 text-right">Total</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesQuery.data!.items.map((sale) => (
                  <tr key={sale.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono font-bold text-emerald-700 whitespace-nowrap">
                      {sale.invoiceNumber}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                      {new Date(sale.soldAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">
                      {sale.cashier?.fullName || 'Staff'}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <Badge variant="mint">{sale.paymentMethod}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right font-extrabold text-slate-900 whitespace-nowrap">
                      Rs. {sale.totalAmount}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1">
                      <Button size="icon" variant="ghost" onClick={() => setSelectedSale(sale)}>
                        <Eye className="h-4 w-4 text-slate-600" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => setSelectedSale(sale)}>
                        <Printer className="h-4 w-4 text-emerald-700" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSale && (
        <ReceiptModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
      )}
    </div>
  );
}
