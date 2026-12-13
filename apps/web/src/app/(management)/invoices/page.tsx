'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Search, Printer, Eye, Download } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Input, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';
import { ReceiptModal, ReceiptSale } from '@/components/pos/ReceiptModal';

export default function InvoicesPage() {
  const [search, setSearch] = useState('');
  const [selectedSale, setSelectedSale] = useState<ReceiptSale | null>(null);

  const salesQuery = useQuery({
    queryKey: ['invoices', search],
    queryFn: () => {
      const p = new URLSearchParams();
      if (search.trim()) p.set('search', search.trim());
      p.set('limit', '30');
      return apiFetch<{ items: ReceiptSale[] }>(`/sales?${p.toString()}`);
    },
  });

  const exportCsv = () => {
    const rows = salesQuery.data?.items ?? [];
    const csv = [
      'Invoice #,Customer,Date,Payment Method,Total (PKR)',
      ...rows.map(
        (i) =>
          `${i.invoiceNumber},"${i.customer?.name || 'Walk-in Customer'}",${new Date(i.soldAt).toISOString()},${i.paymentMethod},${i.totalAmount}`,
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'invoices.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Invoices"
        subtitle="Search, view, export, or reprint saved 80mm thermal and A4 invoices"
        icon={FileText}
        actions={
          <>
            <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1.5">
              <Download className="h-3.5 w-3.5" /> Export
            </Button>
            <Button size="sm" onClick={() => window.print()} className="gap-1.5">
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </>
        }
      />

      <div className="glass-card rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice # or customer..."
              className="pl-10"
            />
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {salesQuery.data?.items.length ?? 0} Invoices
          </span>
        </div>

        {salesQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (salesQuery.data?.items.length ?? 0) === 0 ? (
          <div className="p-12 text-center space-y-2">
            <FileText className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No invoices found</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-emerald-50/60 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Invoice #</th>
                  <th className="px-5 py-3.5">Customer</th>
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-5 py-3.5">Payment Status</th>
                  <th className="px-5 py-3.5 text-right">Amount</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salesQuery.data!.items.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono font-bold text-emerald-700 whitespace-nowrap">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">
                      {inv.customer?.name || 'Walk-in Customer'}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500 whitespace-nowrap">
                      {new Date(inv.soldAt).toLocaleDateString('en-PK', { timeZone: 'Asia/Karachi' })}
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <Badge variant="mint">Paid • {inv.paymentMethod}</Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-slate-900 whitespace-nowrap">
                      Rs. {inv.totalAmount}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap space-x-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setSelectedSale(inv)}
                        title="View Invoice"
                      >
                        <Eye className="h-4 w-4 text-slate-600" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setSelectedSale(inv)}
                        title="Print / PDF"
                      >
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
