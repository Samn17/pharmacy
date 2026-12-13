'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge, Button, Skeleton } from '@/components/ui/primitives';

interface InventoryReportData {
  valuationMethod: string;
  totalCostValuation: string;
  totalRetailValuation: string;
  rows: {
    id: string;
    sku: string;
    medicineName: string;
    batchNumber: string;
    expiryDate: string;
    isExpired: boolean;
    qtyAvailable: number;
    unitCost: string;
    costValue: string;
    retailValue: string;
  }[];
}

export default function InventoryReportPage() {
  const query = useQuery({
    queryKey: ['reports', 'inventory'],
    queryFn: () => apiFetch<InventoryReportData>('/reports/inventory'),
  });

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Inventory Valuation Report</h1>
          <p className="text-xs text-slate-500">
            Method: {query.data?.valuationMethod || 'Recorded Batch Purchase Cost'}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5">
          <Printer className="h-4 w-4" /> Print Report
        </Button>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="glass-card rounded-2xl p-5">
          <p className="text-xs text-slate-500">Total Stock Cost Valuation</p>
          <p className="text-2xl font-extrabold text-slate-900 mt-1">
            Rs. {Number(query.data?.totalCostValuation ?? 0).toLocaleString('en-PK')}
          </p>
        </div>
        <div className="glass-card rounded-2xl p-5">
          <p className="text-xs text-slate-500">Total Retail Valuation</p>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1">
            Rs. {Number(query.data?.totalRetailValuation ?? 0).toLocaleString('en-PK')}
          </p>
        </div>
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {query.isLoading ? (
          <div className="p-6">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Medicine</th>
                  <th className="px-4 py-3">Batch</th>
                  <th className="px-4 py-3">Expiry</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Unit Cost</th>
                  <th className="px-4 py-3 text-right">Cost Value</th>
                  <th className="px-4 py-3 text-right">Retail Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(query.data?.rows ?? []).map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.medicineName}</td>
                    <td className="px-4 py-3 font-mono">{r.batchNumber}</td>
                    <td className="px-4 py-3">
                      {new Date(r.expiryDate).toLocaleDateString('en-PK')}{' '}
                      {r.isExpired && <Badge variant="danger">Expired</Badge>}
                    </td>
                    <td className="px-4 py-3 text-right font-bold">{r.qtyAvailable}</td>
                    <td className="px-4 py-3 text-right">Rs. {r.unitCost}</td>
                    <td className="px-4 py-3 text-right font-semibold">Rs. {r.costValue}</td>
                    <td className="px-4 py-3 text-right font-semibold text-emerald-700">
                      Rs. {r.retailValue}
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
