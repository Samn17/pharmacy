'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Receipt, X } from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';

interface ExpenseRow {
  id: string;
  description: string;
  amount: string;
  paymentMethod: string;
  expenseDate: string;
  category: { name: string };
  createdBy: { fullName: string };
}

export default function ExpensesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(PERMISSIONS.EXPENSES_MANAGE);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ categoryId: '', description: '', amount: '' });

  const catsQuery = useQuery({
    queryKey: ['expense-categories'],
    queryFn: () => apiFetch<{ id: string; name: string }[]>('/expense-categories'),
  });

  const expensesQuery = useQuery({
    queryKey: ['expenses'],
    queryFn: () => apiFetch<ExpenseRow[]>('/expenses'),
  });

  const createMutation = useMutation({
    mutationFn: () => apiFetch('/expenses', { method: 'POST', body: JSON.stringify(form) }),
    onSuccess: () => {
      toast.success('Expense recorded');
      setShowAdd(false);
      setForm({ categoryId: '', description: '', amount: '' });
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Store Expenses</h1>
          <p className="text-xs text-slate-500">Track rent, utilities, staff salaries, and daily expenses.</p>
        </div>
        {canManage && (
          <Button
            onClick={() => {
              setForm((f) => ({ ...f, categoryId: catsQuery.data?.[0]?.id || '' }));
              setShowAdd(true);
            }}
            className="gap-1.5"
          >
            <Plus className="h-4 w-4" /> Record Expense
          </Button>
        )}
      </div>

      <div className="glass-card rounded-2xl overflow-hidden">
        {expensesQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (expensesQuery.data?.length ?? 0) === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Receipt className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No expenses recorded yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Date</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Description</th>
                  <th className="px-5 py-3.5">Recorded By</th>
                  <th className="px-5 py-3.5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expensesQuery.data!.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      {new Date(ex.expenseDate).toLocaleDateString('en-PK')}
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant="outline">{ex.category.name}</Badge>
                    </td>
                    <td className="px-5 py-3.5 font-medium text-slate-900">{ex.description}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{ex.createdBy.fullName}</td>
                    <td className="px-5 py-3.5 text-right font-bold text-slate-900">
                      Rs. {ex.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Record Expense</h2>
              <button type="button" onClick={() => setShowAdd(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
              className="space-y-3"
            >
              <div className="space-y-1">
                <Label>Category *</Label>
                <select
                  required
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm"
                >
                  {(catsQuery.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <Label>Description *</Label>
                <Input
                  required
                  placeholder="Electricity bill / Counter supplies"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label>Amount (PKR) *</Label>
                <Input
                  required
                  type="number"
                  step="0.01"
                  min="1"
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  Save Expense
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
