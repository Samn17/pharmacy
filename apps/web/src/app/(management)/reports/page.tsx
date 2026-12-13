'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Printer, Download } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button, Skeleton } from '@/components/ui/primitives';

export default function ReportsPage() {
  const [range, setRange] = useState<'7d' | '30d'>('7d');

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () =>
      apiFetch<{
        todaySales: string;
        totalRevenue: string;
        netProfitEstimate: string;
        totalExpenses: string;
        topSelling: { medicineId: string; medicineName: string; qtySold: number; revenue: string }[];
      }>('/dashboard/summary'),
  });

  const seriesQuery = useQuery({
    queryKey: ['dashboard', 'series', range],
    queryFn: () =>
      apiFetch<{ date: string; label: string; amount: number }[]>(
        `/dashboard/sales-series?range=${range}`,
      ),
  });

  const exportCsv = () => {
    const rows = seriesQuery.data ?? [];
    const csv = ['Date,Sales (PKR)', ...rows.map((r) => `${r.date},${r.amount.toFixed(2)}`)].join(
      '\n',
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sales-report-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Reports &amp; Analytics</h1>
          <p className="text-xs text-slate-500">
            Reconciled sales, estimated profit, and top-selling product performance.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setRange('7d')}>
            Last 7 Days
          </Button>
          <Button variant="outline" size="sm" onClick={() => setRange('30d')}>
            Last 30 Days
          </Button>
          <Button variant="secondary" size="sm" onClick={exportCsv} className="gap-1.5">
            <Download className="h-3.5 w-3.5" /> CSV
          </Button>
          <Button size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid sm:grid-cols-4 gap-4">
        {[
          { label: "Today's Sales", val: summaryQuery.data?.todaySales ?? '0.00' },
          { label: 'Total Revenue', val: summaryQuery.data?.totalRevenue ?? '0.00' },
          { label: 'Net Profit (Est.)', val: summaryQuery.data?.netProfitEstimate ?? '0.00' },
          { label: 'Total Expenses', val: summaryQuery.data?.totalExpenses ?? '0.00' },
        ].map((c) => (
          <div key={c.label} className="glass-card rounded-2xl p-5">
            <p className="text-xs text-slate-500">{c.label}</p>
            {summaryQuery.isLoading ? (
              <Skeleton className="h-7 w-28 mt-1" />
            ) : (
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                Rs. {Number(c.val).toLocaleString('en-PK')}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* Daily Sales Breakdown Table */}
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-emerald-600" />
          Daily Sales Breakdown ({range})
        </h2>
        {seriesQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Gross Sales (PKR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(seriesQuery.data ?? []).map((row) => (
                  <tr key={row.date} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 text-slate-700">{row.date}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-slate-900">
                      Rs. {row.amount.toFixed(2)}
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
