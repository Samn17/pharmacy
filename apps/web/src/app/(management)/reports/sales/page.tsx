'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, Printer, ShoppingCart, TrendingUp, Wallet, Star } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Input, Skeleton } from '@/components/ui/primitives';
import { PageHeader } from '@/components/ui/PageHeader';

interface SalesPoint {
  date: string;
  label: string;
  amount: number;
}

export default function SalesReportsPage() {
  const [range, setRange] = useState<'7d' | '30d' | 'custom'>('7d');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () =>
      apiFetch<{
        totalRevenue: string;
        monthGrossProfit: string;
        totalExpenses: string;
        topSelling: { medicineId: string; medicineName: string; qtySold: number; revenue: string }[];
      }>('/dashboard/summary'),
  });

  const seriesQuery = useQuery({
    queryKey: ['reports', 'sales', range, startDate, endDate],
    queryFn: () => {
      const q =
        range === 'custom'
          ? `range=custom&startDate=${startDate}&endDate=${endDate}`
          : `range=${range}`;
      return apiFetch<SalesPoint[]>(`/dashboard/sales-series?${q}`);
    },
  });

  const points = seriesQuery.data ?? [];
  const periodTotal = points.reduce((s, r) => s + r.amount, 0);
  const maxVal = Math.max(100, ...points.map((p) => p.amount));
  const maxTopQty = Math.max(1, ...(summaryQuery.data?.topSelling.map((t) => t.qtySold) ?? [1]));

  const w = 640;
  const h = 190;
  const padX = 36;
  const padY = 20;
  const coords = points.map((p, idx) => ({
    x: points.length <= 1 ? w / 2 : padX + (idx / (points.length - 1)) * (w - padX * 2),
    y: h - padY - (p.amount / maxVal) * (h - padY * 2),
    ...p,
  }));
  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 0
      ? `${linePath} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`
      : '';

  const exportCsv = () => {
    const csv = ['Date,Sales (PKR)', ...points.map((r) => `${r.date},${r.amount.toFixed(2)}`)].join(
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
      <PageHeader
        title="Sales Reports"
        subtitle="Reconciled sales trends, profit overview, and top-selling medicines"
        icon={BarChart3}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {range === 'custom' && (
              <>
                <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-8 w-36 text-xs" />
                <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-8 w-36 text-xs" />
              </>
            )}
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs">
              {(
                [
                  ['7d', '7 Days'],
                  ['30d', '30 Days'],
                  ['custom', 'Custom'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setRange(val)}
                  className={`px-3 py-1 rounded-lg font-semibold ${
                    range === val ? 'bg-emerald-600 text-white' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1">
              <Download className="h-3.5 w-3.5" /> CSV
            </Button>
            <Button size="sm" onClick={() => window.print()} className="gap-1">
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </div>
        }
      />

      {/* 3 KPI Summary Cards (matching Reference 4 bottom-right) */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <ShoppingCart className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Period Sales</p>
            <p className="text-xl font-extrabold text-slate-900">
              Rs. {periodTotal.toLocaleString('en-PK', { minimumFractionDigits: 2 })}
            </p>
          </div>
        </div>
        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <TrendingUp className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Gross Profit (Month)</p>
            <p className="text-xl font-extrabold text-slate-900">
              Rs. {Number(summaryQuery.data?.monthGrossProfit ?? 0).toLocaleString('en-PK')}
            </p>
          </div>
        </div>
        <div className="glass-card rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <Wallet className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Total Expenses (Month)</p>
            <p className="text-xl font-extrabold text-slate-900">
              Rs. {Number(summaryQuery.data?.totalExpenses ?? 0).toLocaleString('en-PK')}
            </p>
          </div>
        </div>
      </div>

      {/* Chart + Top Selling */}
      <div className="grid lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900">Sales Trend</h2>
          {seriesQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : periodTotal === 0 ? (
            <div className="h-48 flex items-center justify-center text-xs text-slate-400">
              No sales in selected period.
            </div>
          ) : (
            <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-52 overflow-visible">
              <defs>
                <linearGradient id="repSalesFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              <path d={areaPath} fill="url(#repSalesFill)" />
              <path d={linePath} fill="none" stroke="#059669" strokeWidth="2.5" />
              {coords.map((c, idx) => (
                <g key={c.date}>
                  <circle cx={c.x} cy={c.y} r="3.5" fill="#fff" stroke="#059669" strokeWidth="2" />
                  {(points.length <= 10 || idx % 5 === 0) && (
                    <text x={c.x} y={h - 2} textAnchor="middle" fontSize="10" fill="#64748B">
                      {c.label}
                    </text>
                  )}
                </g>
              ))}
            </svg>
          )}
        </div>

        <div className="lg:col-span-4 glass-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
              <Star className="h-4 w-4 text-emerald-600" /> Top Selling Medicines
            </h2>
            <Badge variant="mint">All Time</Badge>
          </div>
          <div className="space-y-3">
            {(summaryQuery.data?.topSelling ?? []).map((item, idx) => (
              <div key={item.medicineId} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-semibold text-slate-800 truncate">
                    {idx + 1}. {item.medicineName}
                  </span>
                  <span className="text-slate-500 ml-2">{item.qtySold} sold</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{ width: `${Math.round((item.qtySold / maxTopQty) * 100)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Daily Breakdown Table */}
      <div className="glass-card rounded-2xl overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-emerald-50/60 border-b border-slate-200/80 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3.5">Date</th>
              <th className="px-5 py-3.5 text-right">Completed Sales (PKR)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {points.map((r) => (
              <tr key={r.date} className="hover:bg-slate-50/70">
                <td className="px-5 py-3 text-slate-700">{r.date}</td>
                <td className="px-5 py-3 text-right font-bold text-slate-900">
                  Rs. {r.amount.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
