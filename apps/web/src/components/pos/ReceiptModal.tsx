'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/primitives';

export interface ReceiptSale {
  id: string;
  invoiceNumber: string;
  subtotal: string;
  discountAmount: string;
  taxAmount: string;
  totalAmount: string;
  amountTendered: string;
  changeDue: string;
  paymentMethod: string;
  soldAt: string;
  cashier?: { fullName: string };
  customer?: { name: string; phone: string | null } | null;
  items?: {
    id: string;
    medicineName: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }[];
}

export function ReceiptModal({
  sale,
  storeName,
  onClose,
}: {
  sale: ReceiptSale;
  storeName?: string;
  onClose: () => void;
}) {
  const [paper, setPaper] = useState<'80mm' | '58mm' | 'A4'>('80mm');
  const storeQuery = useQuery({
    queryKey: ['settings', 'store'],
    queryFn: () =>
      apiFetch<{
        storeName?: string;
        phone?: string;
        address?: string;
        receiptFooter?: string;
      }>('/settings/store'),
    staleTime: 60 * 1000,
  });

  const resolvedStoreName = storeName || storeQuery.data?.storeName || 'MediCare Pharmacy';
  const resolvedPhone = storeQuery.data?.phone;
  const resolvedAddress = storeQuery.data?.address;
  const resolvedFooter =
    storeQuery.data?.receiptFooter ||
    'Thank you for your visit. Please verify medicines at the counter.';

  const widthClass =
    paper === '58mm' ? 'max-w-[240px]' : paper === '80mm' ? 'max-w-[320px]' : 'max-w-[680px]';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 print:bg-white print:p-0">
      <div className="bg-white rounded-2xl border border-emerald-200 shadow-2xl w-full max-w-2xl p-6 space-y-4 max-h-[92vh] overflow-y-auto print:shadow-none print:border-none print:max-w-none">
        {/* Controls (hidden when printing) */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-emerald-100 print:hidden">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-600">Layout:</span>
            {(['80mm', '58mm', 'A4'] as const).map((sz) => (
              <Button
                key={sz}
                size="sm"
                variant={paper === sz ? 'default' : 'outline'}
                onClick={() => setPaper(sz)}
                className={paper === sz ? 'bg-[#083329]' : ''}
              >
                {sz}
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => window.print()} className="bg-[#083329] gap-1.5">
              <Printer className="h-4 w-4" /> Print Receipt
            </Button>
            <Button size="sm" variant="ghost" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div
          className={`mx-auto border border-dashed border-slate-300 p-4 font-mono text-xs text-slate-900 space-y-3 print:border-none ${widthClass}`}
        >
          <div className="text-center space-y-0.5 border-b border-dashed border-slate-300 pb-2">
            <p className="font-bold text-sm uppercase">{resolvedStoreName}</p>
            {resolvedAddress && <p className="text-[10px] text-slate-600">{resolvedAddress}</p>}
            {resolvedPhone && <p className="text-[10px] text-slate-600">Tel: {resolvedPhone}</p>}
            <p className="text-[11px] text-slate-600">Invoice: {sale.invoiceNumber}</p>
            <p className="text-[11px] text-slate-600">
              {new Date(sale.soldAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}
            </p>
            {sale.cashier && <p className="text-[11px]">Cashier: {sale.cashier.fullName}</p>}
            {sale.customer && <p className="text-[11px]">Customer: {sale.customer.name}</p>}
          </div>

          <table className="w-full text-[11px]">
            <thead>
              <tr className="border-b border-dashed border-slate-300 text-left">
                <th className="py-1">Item</th>
                <th className="py-1 text-right">Qty</th>
                <th className="py-1 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {(sale.items ?? []).map((i) => (
                <tr key={i.id}>
                  <td className="py-1 pr-2">{i.medicineName}</td>
                  <td className="py-1 text-right">{i.quantity}</td>
                  <td className="py-1 text-right">Rs. {i.lineTotal}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-dashed border-slate-300 pt-2 space-y-1 text-[11px]">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>Rs. {sale.subtotal}</span>
            </div>
            {Number(sale.discountAmount) > 0 && (
              <div className="flex justify-between">
                <span>Discount</span>
                <span>- Rs. {sale.discountAmount}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm pt-1 border-t border-dashed border-slate-300">
              <span>GRAND TOTAL</span>
              <span>Rs. {sale.totalAmount}</span>
            </div>
            <div className="flex justify-between">
              <span>Paid ({sale.paymentMethod})</span>
              <span>Rs. {sale.amountTendered}</span>
            </div>
            <div className="flex justify-between font-bold">
              <span>Change</span>
              <span>Rs. {sale.changeDue}</span>
            </div>
          </div>

          <p className="text-center text-[10px] text-slate-500 pt-2 border-t border-dashed border-slate-300">
            {resolvedFooter}
          </p>
        </div>
      </div>
    </div>
  );
}
