'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { createUserSchema, CreateUserInput, PERMISSIONS } from '@pharmacy/shared';
import { Plus, ShieldAlert, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Badge, Button, Input, Label, Skeleton } from '@/components/ui/primitives';

interface StaffRow {
  id: string;
  username: string;
  fullName: string;
  email: string;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  role: { id: string; code: string; name: string };
}

export default function EmployeesPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);

  const canManage = hasPermission(PERMISSIONS.USERS_MANAGE);

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch<{ items: StaffRow[] }>('/users?limit=50'),
    enabled: canManage,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema),
    defaultValues: { roleCode: 'CASHIER' },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] });
      toast.success('Staff status updated');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const onCreate = async (data: CreateUserInput) => {
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      toast.success('Staff account created');
      reset();
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create staff');
    }
  };

  if (!canManage) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center space-y-3">
        <ShieldAlert className="h-10 w-10 text-amber-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900">Access Restricted</h2>
        <p className="text-sm text-slate-600">
          Your role does not have permission to manage staff accounts or roles.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Staff & Roles</h2>
          <p className="text-xs text-slate-600">
            Create staff accounts, assign roles, and activate/deactivate access.
          </p>
        </div>
        <Button onClick={() => setShowCreate((s) => !s)} className="gap-1.5">
          <Plus className="h-4 w-4" />
          Add Staff Member
        </Button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleSubmit(onCreate)}
          className="glass-card rounded-2xl p-6 space-y-4 border-emerald-200"
        >
          <h3 className="font-bold text-slate-900">New Staff Account</h3>
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <Label>Username</Label>
              <Input placeholder="cashier2" {...register('username')} />
              {errors.username && (
                <p className="text-xs text-red-600">{errors.username.message}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label>Full Name</Label>
              <Input placeholder="Usman Tariq" {...register('fullName')} />
              {errors.fullName && (
                <p className="text-xs text-red-600">{errors.fullName.message}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label>Email</Label>
              <Input type="email" placeholder="usman@store.local" {...register('email')} />
              {errors.email && <p className="text-xs text-red-600">{errors.email.message}</p>}
            </div>
            <div className="space-y-1">
              <Label>Phone</Label>
              <Input placeholder="03001234567" {...register('phone')} />
            </div>
            <div className="space-y-1">
              <Label>Role</Label>
              <select
                {...register('roleCode')}
                className="w-full h-11 rounded-xl border border-emerald-200 bg-white px-3 text-sm"
              >
                <option value="CASHIER">Cashier</option>
                <option value="PHARMACIST">Pharmacist</option>
                <option value="INVENTORY_STAFF">Inventory Staff</option>
                <option value="ADMIN">Admin / Manager</option>
                <option value="OWNER">Owner / Super Admin</option>
              </select>
            </div>
            <div className="space-y-1">
              <Label>Initial Password (min 8 chars)</Label>
              <Input type="password" {...register('password')} />
              {errors.password && (
                <p className="text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating...' : 'Create Account'}
            </Button>
          </div>
        </form>
      )}

      <div className="glass-card rounded-2xl overflow-hidden">
        {usersQuery.isLoading ? (
          <div className="p-6 space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-emerald-50/90 border-b border-emerald-100 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3.5">Staff Member</th>
                  <th className="px-5 py-3.5">Username</th>
                  <th className="px-5 py-3.5">Role</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-emerald-100/70">
                {(usersQuery.data?.items ?? []).map((u) => (
                  <tr key={u.id} className="hover:bg-emerald-50/40">
                    <td className="px-5 py-3.5">
                      <p className="font-bold text-slate-900">{u.fullName}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-700">{u.username}</td>
                    <td className="px-5 py-3.5">
                      <Badge variant="mint">{u.role.name}</Badge>
                    </td>
                    <td className="px-5 py-3.5">
                      <Badge variant={u.isActive ? 'mint' : 'danger'}>
                        {u.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          toggleActiveMutation.mutate({ id: u.id, isActive: !u.isActive })
                        }
                        className="gap-1"
                      >
                        {u.isActive ? (
                          <>
                            <UserX className="h-3.5 w-3.5" /> Deactivate
                          </>
                        ) : (
                          <>
                            <UserCheck className="h-3.5 w-3.5" /> Activate
                          </>
                        )}
                      </Button>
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
