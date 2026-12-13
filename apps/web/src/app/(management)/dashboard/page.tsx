'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ShieldCheck,
  ShieldAlert,
  ShoppingCart,
  TrendingUp,
  BarChart3,
  Wallet,
  AlertTriangle,
  Clock,
  Info,
  ArrowRight,
  Zap,
  PlusCircle,
  PackagePlus,
  Boxes,
  Settings,
  Star,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Input, Skeleton } from '@/components/ui/primitives';
import { ReceiptModal, ReceiptSale } from '@/components/pos/ReceiptModal';

interface DashboardSummary {
  todaySales: string;
  todaySalesTrend: number | null;
  todayInvoiceCount: number;
  totalRevenue: string;
  totalRevenueTrend: number | null;
  todayProfit: string;
  monthGrossProfit: string;
  totalExpenses: string;
  todayExpenses: string;
  recentSales: (ReceiptSale & {
    customerName: string;
    itemCount: number;
  })[];
  topSelling: {
    medicineId: string;
    medicineName: string;
    qtySold: number;
    revenue: string;
  }[];
}

interface SalesPoint {
  date: string;
  label: string;
  amount: number;
}

interface DashboardAlerts {
  lowStock: { id: string; name: string; available: number; threshold: number }[];
  expiringSoon: { id: string; medicineName: string; batchNumber: string; daysLeft: number }[];
  recentPurchases: { id: string; purchaseNumber: string; supplierName: string; createdAt: string }[];
}

function SalesAreaChart({ points }: { points: SalesPoint[] }) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const totalInRange = points.reduce((s, p) => s + p.amount, 0);

  if (points.length === 0 || totalInRange === 0) {
    return (
      <div className="h-56 flex flex-col items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
        <BarChart3 className="h-6 w-6 text-slate-300 mb-1.5" />
        <p>No completed sales recorded in this date range.</p>
      </div>
    );
  }

  const w = 640;
  const h = 210;
  const padX = 36;
  const padY = 20;
  const maxVal = Math.max(100, ...points.map((p) => p.amount));

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? w / 2
        : padX + (idx / (points.length - 1)) * (w - padX * 2);
    const y = h - padY - (p.amount / maxVal) * (h - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${h - padY} L ${coords[0].x} ${h - padY} Z`;

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-56 overflow-visible">
        <defs>
          <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = h - padY - t * (h - padY * 2);
          const val = Math.round(t * maxVal);
          return (
            <g key={t}>
              <line x1={padX} y1={y} x2={w - padX} y2={y} stroke="#E2E8F0" strokeDasharray="3 3" />
              <text x={4} y={y + 4} fontSize="10" fill="#94A3B8">
                {val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill="url(#salesFill)" />
        <path d={linePath} fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round" />

        {coords.map((c, idx) => (
          <g key={c.date}>
            <circle
              cx={c.x}
              cy={c.y}
              r={hoveredIdx === idx ? 5.5 : 3.5}
              fill="#FFFFFF"
              stroke="#059669"
              strokeWidth="2.5"
              className="cursor-pointer transition-all"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
            />
            {(points.length <= 10 || idx % 5 === 0 || idx === points.length - 1) && (
              <text x={c.x} y={h - 2} textAnchor="middle" fontSize="10" fill="#64748B">
                {c.label}
              </text>
            )}
          </g>
        ))}
      </svg>

      {hoveredIdx !== null && coords[hoveredIdx] && (
        <div className="absolute top-2 right-4 bg-white border border-slate-200 shadow-md rounded-xl px-3 py-1.5 text-xs">
          <p className="font-bold text-slate-900">
            Rs. {coords[hoveredIdx].amount.toLocaleString('en-PK')}
          </p>
          <p className="text-[11px] text-slate-500">{coords[hoveredIdx].date}</p>
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [range, setRange] = useState<'7d' | '30d' | 'custom'>('7d');
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedSale, setSelectedSale] = useState<ReceiptSale | null>(null);

  const healthQuery = useQuery({
    queryKey: ['system', 'health'],
    queryFn: () => apiFetch<{ status: string; database: string }>('/health'),
    refetchInterval: 30000,
  });

  const summaryQuery = useQuery({
    queryKey: ['dashboard', 'summary'],
    queryFn: () => apiFetch<DashboardSummary>('/dashboard/summary'),
  });

  const seriesQuery = useQuery({
    queryKey: ['dashboard', 'series', range, startDate, endDate],
    queryFn: () => {
      const q =
        range === 'custom'
          ? `range=custom&startDate=${startDate}&endDate=${endDate}`
          : `range=${range}`;
      return apiFetch<SalesPoint[]>(`/dashboard/sales-series?${q}`);
    },
  });

  const alertsQuery = useQuery({
    queryKey: ['dashboard', 'alerts'],
    queryFn: () => apiFetch<DashboardAlerts>('/dashboard/alerts'),
  });

  const maxTopQty = Math.max(
    1,
    ...(summaryQuery.data?.topSelling.map((t) => t.qtySold) ?? [1]),
  );

  const isHealthy = healthQuery.data?.status === 'ok' && healthQuery.data?.database === 'connected';

  return (
    <div className="space-y-5">
      {/* 1. Welcome Banner with Real Health Status */}
      <div className="glass-card rounded-2xl p-5 sm:px-6 flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-white via-white to-emerald-50/40">
        <div className="flex items-center gap-3.5">
          <div className="h-10 w-10 rounded-full bg-emerald-50 border border-emerald-200/80 text-emerald-600 flex items-center justify-center shrink-0">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">
              Welcome back, {user?.fullName || 'Admin'}!
            </h1>
            <p className="text-xs text-slate-500">
              Here&apos;s what&apos;s happening in your medical store today.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 bg-white border border-slate-200/80 rounded-xl px-4 py-2 shadow-2xs">
          {healthQuery.isLoading ? (
            <span className="text-xs text-slate-400">Checking status...</span>
          ) : isHealthy ? (
            <>
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <div className="leading-tight">
                <span className="block text-[10px] font-medium text-slate-500">Store Status</span>
                <span className="block text-xs font-bold text-emerald-600">All Systems Normal</span>
              </div>
            </>
          ) : (
            <>
              <ShieldAlert className="h-5 w-5 text-red-600" />
              <div className="leading-tight">
                <span className="block text-[10px] font-medium text-slate-500">Store Status</span>
                <span className="block text-xs font-bold text-red-600">Connection Degraded</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. Four Clickable KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Link href="/reports/sales" className="glass-card-hover rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <ShoppingCart className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Sales</p>
            {summaryQuery.isLoading ? (
              <Skeleton className="h-7 w-28 mt-1" />
            ) : (
              <>
                <p className="text-xl font-extrabold text-slate-900">
                  Rs. {Number(summaryQuery.data?.todaySales ?? 0).toLocaleString('en-PK')}
                </p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                  {summaryQuery.data?.todaySalesTrend !== null &&
                  summaryQuery.data?.todaySalesTrend !== undefined
                    ? `${summaryQuery.data.todaySalesTrend >= 0 ? '↑' : '↓'} ${Math.abs(
                        summaryQuery.data.todaySalesTrend,
                      )}% vs yesterday`
                    : `${summaryQuery.data?.todayInvoiceCount ?? 0} invoices • —`}
                </span>
              </>
            )}
          </div>
        </Link>

        <Link href="/reports/sales" className="glass-card-hover rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
            <BarChart3 className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total Revenue (Month)</p>
            {summaryQuery.isLoading ? (
              <Skeleton className="h-7 w-28 mt-1" />
            ) : (
              <>
                <p className="text-xl font-extrabold text-slate-900">
                  Rs. {Number(summaryQuery.data?.totalRevenue ?? 0).toLocaleString('en-PK')}
                </p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 text-[11px] font-semibold">
                  {summaryQuery.data?.totalRevenueTrend !== null &&
                  summaryQuery.data?.totalRevenueTrend !== undefined
                    ? `${summaryQuery.data.totalRevenueTrend >= 0 ? '↑' : '↓'} ${Math.abs(
                        summaryQuery.data.totalRevenueTrend,
                      )}% vs last month`
                    : 'Current month • —'}
                </span>
              </>
            )}
          </div>
        </Link>

        <Link href="/reports/profit-loss" className="glass-card-hover rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
            <TrendingUp className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Today&apos;s Profit (Gross)</p>
            {summaryQuery.isLoading ? (
              <Skeleton className="h-7 w-28 mt-1" />
            ) : (
              <>
                <p className="text-xl font-extrabold text-slate-900">
                  Rs. {Number(summaryQuery.data?.todayProfit ?? 0).toLocaleString('en-PK')}
                </p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                  Sales less batch COGS
                </span>
              </>
            )}
          </div>
        </Link>

        <Link href="/expenses" className="glass-card-hover rounded-2xl p-5 flex items-center gap-4">
          <div className="h-12 w-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
            <Wallet className="h-6 w-6" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total Expenses (Month)</p>
            {summaryQuery.isLoading ? (
              <Skeleton className="h-7 w-28 mt-1" />
            ) : (
              <>
                <p className="text-xl font-extrabold text-slate-900">
                  Rs. {Number(summaryQuery.data?.totalExpenses ?? 0).toLocaleString('en-PK')}
                </p>
                <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[11px] font-semibold">
                  Today: Rs. {Number(summaryQuery.data?.todayExpenses ?? 0).toLocaleString('en-PK')}
                </span>
              </>
            )}
          </div>
        </Link>
      </div>

      {/* 3. Middle Row: Sales Overview Chart + Alerts & Notifications */}
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-8 glass-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-emerald-600" />
              Sales Overview
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {range === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-8 text-xs w-32"
                  />
                  <span className="text-xs text-slate-400">to</span>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-8 text-xs w-32"
                  />
                </div>
              )}
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs">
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
                    className={`px-3 py-1 rounded-lg font-semibold transition-all ${
                      range === val
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {seriesQuery.isLoading ? (
            <Skeleton className="h-56 w-full" />
          ) : (
            <SalesAreaChart points={seriesQuery.data ?? []} />
          )}
        </div>

        {/* Alerts & Notifications */}
        <div className="lg:col-span-4 glass-card rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Alerts &amp; Notifications
            </h2>
            <Link
              href="/inventory/expiry"
              className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
            >
              View All <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="space-y-2.5 flex-1">
            {alertsQuery.isLoading ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <>
                {(alertsQuery.data?.lowStock ?? []).map((item) => (
                  <Link
                    key={item.id}
                    href="/inventory"
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/80 border border-slate-100 hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                        <AlertTriangle className="h-4 w-4" />
                      </span>
                      <div className="truncate">
                        <p className="text-xs font-bold text-slate-900">Medicines are low in stock</p>
                        <p className="text-[11px] text-slate-500 truncate">{item.name}</p>
                      </div>
                    </div>
                    <Badge variant="danger">{item.available} left</Badge>
                  </Link>
                ))}

                {(alertsQuery.data?.expiringSoon ?? []).map((b) => (
                  <Link
                    key={b.id}
                    href="/inventory/expiry"
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/80 border border-slate-100 hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <Clock className="h-4 w-4" />
                      </span>
                      <div className="truncate">
                        <p className="text-xs font-bold text-slate-900">Expiry Soon</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {b.medicineName} ({b.batchNumber})
                        </p>
                      </div>
                    </div>
                    <Badge variant="warning">{b.daysLeft} days</Badge>
                  </Link>
                ))}

                {(alertsQuery.data?.recentPurchases ?? []).slice(0, 1).map((p) => (
                  <Link
                    key={p.id}
                    href="/purchases"
                    className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/80 border border-slate-100 hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-8 w-8 rounded-lg bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                        <Info className="h-4 w-4" />
                      </span>
                      <div className="truncate">
                        <p className="text-xs font-bold text-slate-900">Purchase recorded</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {p.purchaseNumber} • {p.supplierName}
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline">PO</Badge>
                  </Link>
                ))}

                {(alertsQuery.data?.lowStock.length ?? 0) === 0 &&
                  (alertsQuery.data?.expiringSoon.length ?? 0) === 0 &&
                  (alertsQuery.data?.recentPurchases.length ?? 0) === 0 && (
                    <div className="flex items-center gap-3 p-3 rounded-xl bg-emerald-50/60 border border-emerald-100 text-xs text-emerald-800">
                      <Info className="h-4 w-4 shrink-0" />
                      <span>All stock levels and batch expiries are within safe thresholds.</span>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* 4. Bottom Row: Recent Sales + Quick Actions + Top Selling Medicines */}
      <div className="grid lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-5 glass-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-emerald-600" />
              Recent Sales
            </h2>
            <Link
              href="/sales"
              className="text-xs font-semibold text-emerald-700 hover:underline inline-flex items-center gap-1"
            >
              View All <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-100">
                <tr>
                  <th className="py-2 font-medium">Invoice #</th>
                  <th className="py-2 font-medium">Customer</th>
                  <th className="py-2 font-medium text-center">Items</th>
                  <th className="py-2 font-medium text-right">Amount</th>
                  <th className="py-2 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(summaryQuery.data?.recentSales ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No sales recorded yet.
                    </td>
                  </tr>
                ) : (
                  summaryQuery.data!.recentSales.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => setSelectedSale(s)}
                      className="hover:bg-emerald-50/50 cursor-pointer transition-colors"
                    >
                      <td className="py-2.5 font-mono font-semibold text-emerald-700">
                        {s.invoiceNumber}
                      </td>
                      <td className="py-2.5 text-slate-600">{s.customerName}</td>
                      <td className="py-2.5 text-center text-slate-600">{s.itemCount}</td>
                      <td className="py-2.5 text-right font-bold text-slate-900">
                        Rs. {Number(s.totalAmount).toLocaleString('en-PK')}
                      </td>
                      <td className="py-2.5 text-right text-slate-400">
                        {new Date(s.soldAt).toLocaleTimeString('en-PK', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="lg:col-span-3 glass-card rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Zap className="h-4 w-4 text-emerald-600" />
            Quick Actions
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { label: 'New Sale (POS)', href: '/pos', icon: ShoppingCart },
              { label: 'Add Medicine', href: '/medicines/new', icon: PlusCircle },
              { label: 'Purchase Order', href: '/purchases/new', icon: PackagePlus },
              { label: 'View Reports', href: '/reports/sales', icon: BarChart3 },
              { label: 'Manage Stock', href: '/inventory', icon: Boxes },
              { label: 'Settings', href: '/settings', icon: Settings },
            ].map((qa) => (
              <Link
                key={qa.href}
                href={qa.href}
                className="flex flex-col items-center justify-center text-center gap-1.5 p-3 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-emerald-50 hover:border-emerald-200 transition-colors"
              >
                <qa.icon className="h-4 w-4 text-emerald-700" />
                <span className="text-[11px] font-semibold text-slate-700 leading-tight">
                  {qa.label}
                </span>
              </Link>
            ))}
          </div>
        </div>

        {/* Top Selling Medicines */}
        <div className="lg:col-span-4 glass-card rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Star className="h-4 w-4 text-emerald-600" />
              Top Selling Medicines
            </h2>
            <Badge variant="mint">This Month</Badge>
          </div>

          <div className="space-y-3">
            {(summaryQuery.data?.topSelling ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Complete a POS sale to see top-selling medicines.
              </p>
            ) : (
              summaryQuery.data!.topSelling.map((item, idx) => (
                <div key={item.medicineId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 truncate">
                      {idx + 1}. {item.medicineName}
                    </span>
                    <span className="text-slate-500 shrink-0 ml-2">{item.qtySold} sold</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500"
                      style={{ width: `${Math.round((item.qtySold / maxTopQty) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {selectedSale && (
        <ReceiptModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
      )}
    </div>
  );
}
