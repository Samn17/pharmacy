'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button, Input, Skeleton } from '@/components/ui/primitives';

interface ProfitLossData {
  invoiceCount: number;
  grossSales: string;
  discounts: string;
  returns: string;
  netSales: string;
  cogs: string;
  grossProfit: string;
  operatingExpenses: string;
  netProfit: string;
}

export default function ProfitLossPage() {
  const [startDate, setStartDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const query = useQuery({
    queryKey: ['reports', 'profit-loss', startDate, endDate],
    queryFn: () =>
      apiFetch<ProfitLossData>(
        `/reports/profit-loss?startDate=${startDate}&endDate=${endDate}`,
      ),
  });

  return (
    <div className="max-w-3xl space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Profit &amp; Loss Statement</h1>
          <p className="text-xs text-slate-500">
            Reconciles net sales, batch COGS, and recorded operating expenses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9 w-36" />
          <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9 w-36" />
          <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5">
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
      </div>

      <div className="glass-card rounded-2xl p-6 space-y-3 text-sm">
        {query.isLoading ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <>
            {[
              ['Gross Sales', query.data?.grossSales ?? '0.00', 'text-slate-900'],
              ['Less: Discounts', `- ${query.data?.discounts ?? '0.00'}`, 'text-slate-600'],
              ['Less: Sales Returns', `- ${query.data?.returns ?? '0.00'}`, 'text-red-600'],
              ['Net Sales Revenue', query.data?.netSales ?? '0.00', 'text-slate-900 font-bold'],
              ['Less: Cost of Goods Sold (Batch COGS)', `- ${query.data?.cogs ?? '0.00'}`, 'text-slate-600'],
              ['Gross Profit', query.data?.grossProfit ?? '0.00', 'text-emerald-700 font-bold'],
              ['Less: Operating Expenses', `- ${query.data?.operatingExpenses ?? '0.00'}`, 'text-amber-700'],
            ].map(([label, val, cls]) => (
              <div key={label} className="flex justify-between py-2 border-b border-slate-100">
                <span className="text-slate-600">{label}</span>
                <span className={cls}>Rs. {val}</span>
              </div>
            ))}
            <div className="flex justify-between pt-3 text-lg font-extrabold text-slate-900">
              <span>Net Profit (Operational Estimate)</span>
              <span className="text-emerald-700">Rs. {query.data?.netProfit ?? '0.00'}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
