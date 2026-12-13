'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderTree, Pencil, Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';

export default function CategoriesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(PERMISSIONS.MEDICINES_MANAGE);
  const [name, setName] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [modalName, setModalName] = useState('');

  const summaryQuery = useQuery({
    queryKey: ['medicines', 'summary'],
    queryFn: () =>
      apiFetch<{ categories: { id: string; name: string; _count: { medicines: number } }[] }>(
        '/medicines/summary',
      ),
  });

  const saveMutation = useMutation({
    mutationFn: ({ id, catName }: { id?: string; catName: string }) =>
      id
        ? apiFetch(`/categories/${id}`, { method: 'PATCH', body: JSON.stringify({ name: catName }) })
        : apiFetch('/categories', { method: 'POST', body: JSON.stringify({ name: catName }) }),
    onSuccess: (_data, vars) => {
      toast.success(vars.id ? 'Category updated' : 'Category saved');
      setName('');
      setModalName('');
      setEditing(null);
      setShowModal(false);
      queryClient.invalidateQueries({ queryKey: ['medicines', 'summary'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const openCreateModal = () => {
    setEditing(null);
    setModalName('');
    setShowModal(true);
  };

  const openEditModal = (cat: { id: string; name: string }) => {
    setEditing(cat);
    setModalName(cat.name);
    setShowModal(true);
  };

  const categories = summaryQuery.data?.categories ?? [];

  return (
    <div className="space-y-5">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900">Medicine Categories</h1>
          <p className="text-xs text-slate-500">Organize medicines by therapeutic group.</p>
        </div>

        {canManage && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) {
                saveMutation.mutate({ catName: name.trim() });
              } else {
                openCreateModal();
              }
            }}
            className="flex items-center gap-2"
          >
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New category name..."
              className="w-56"
            />
            <Button type="submit" disabled={saveMutation.isPending} className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Category
            </Button>
          </form>
        )}
      </div>

      {summaryQuery.isLoading ? (
        <div className="grid sm:grid-cols-3 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
      ) : categories.length === 0 ? (
        <div className="glass-card rounded-2xl p-10 text-center space-y-3">
          <FolderTree className="h-10 w-10 text-emerald-600 mx-auto opacity-75" />
          <p className="text-sm font-semibold text-slate-800">
            No categories found. Add your first category to get started.
          </p>
          {canManage && (
            <Button onClick={openCreateModal} className="gap-1.5">
              <Plus className="h-4 w-4" /> Add Category
            </Button>
          )}
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => (
            <div key={cat.id} className="glass-card rounded-2xl p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <FolderTree className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-bold text-slate-900 text-sm">{cat.name}</p>
                  <p className="text-xs text-slate-500">{cat._count.medicines} medicines</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="mint">Active</Badge>
                {canManage && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${cat.name}`}
                    onClick={() => openEditModal(cat)}
                  >
                    <Pencil className="h-4 w-4 text-slate-500" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="glass-card bg-white rounded-3xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                {editing ? 'Edit Category' : 'Add Category'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!modalName.trim()) {
                  toast.error('Please enter a category name');
                  return;
                }
                saveMutation.mutate({ id: editing?.id, catName: modalName.trim() });
              }}
              className="space-y-4"
            >
              <div>
                <Label>Category Name *</Label>
                <Input
                  autoFocus
                  required
                  value={modalName}
                  onChange={(e) => setModalName(e.target.value)}
                  placeholder="e.g., Antibiotics, Pain Relief, Syrups"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setShowModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Create Category'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
