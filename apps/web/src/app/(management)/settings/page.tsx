'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Eye, EyeOff, KeyRound, Mail, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { Button, Input, Label, Skeleton, Textarea } from '@/components/ui/primitives';

interface StoreSettingData {
  storeName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  currency: string;
  timezone: string;
  nearExpiryAlertDays: number;
  receiptFooter: string | null;
}

interface ChangeEmailResult {
  pendingVerification: boolean;
  currentEmail: string;
  newEmail: string;
  message: string;
}

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [form, setForm] = useState({
    storeName: '',
    phone: '',
    email: '',
    address: '',
    nearExpiryAlertDays: 90,
    receiptFooter: '',
  });

  // Account Settings: Change Login Email
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [showEmailPass, setShowEmailPass] = useState(false);
  const [emailStatus, setEmailStatus] = useState<ChangeEmailResult | null>(null);
  const [emailCooldown, setEmailCooldown] = useState(0);

  useEffect(() => {
    if (emailCooldown <= 0) return;
    const t = setTimeout(() => setEmailCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [emailCooldown]);

  // Account Settings: Change Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwFields, setShowPwFields] = useState(false);

  const storeQuery = useQuery({
    queryKey: ['store', 'profile'],
    queryFn: () => apiFetch<StoreSettingData>('/settings/store'),
  });

  useEffect(() => {
    if (storeQuery.data) {
      setForm({
        storeName: storeQuery.data.storeName || '',
        phone: storeQuery.data.phone || '',
        email: storeQuery.data.email || '',
        address: storeQuery.data.address || '',
        nearExpiryAlertDays: storeQuery.data.nearExpiryAlertDays || 90,
        receiptFooter: storeQuery.data.receiptFooter || '',
      });
    }
  }, [storeQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiFetch('/settings/store', {
        method: 'PATCH',
        body: JSON.stringify(form),
      }),
    onSuccess: () => {
      toast.success('Store settings saved');
      queryClient.invalidateQueries({ queryKey: ['store', 'profile'] });
      queryClient.invalidateQueries({ queryKey: ['settings', 'store'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const changeEmailMutation = useMutation({
    mutationFn: () =>
      apiFetch<ChangeEmailResult>('/auth/change-email', {
        method: 'POST',
        body: JSON.stringify({
          newEmail: newEmail.trim(),
          currentPassword: emailCurrentPassword,
        }),
      }),
    onSuccess: (res) => {
      setEmailStatus(res);
      setEmailCurrentPassword('');
      if (!res.pendingVerification) {
        setNewEmail('');
        toast.success(res.message);
      } else {
        setEmailCooldown(60);
        toast.info('Verification email sent — check your inbox to confirm.');
      }
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message || 'Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmail.trim()) {
      toast.error('Please enter a new login email address');
      return;
    }
    if (!emailCurrentPassword) {
      toast.error('Please enter your current password to verify');
      return;
    }
    changeEmailMutation.mutate();
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Please enter your current password');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    changePasswordMutation.mutate();
  };

  if (storeQuery.isLoading) {
    return <Skeleton className="h-96 w-full rounded-2xl" />;
  }

  const pendingEmailAddress =
    emailStatus?.pendingVerification ? emailStatus.newEmail : user?.pendingEmail || null;

  return (
    <div className="max-w-3xl space-y-6">
      {/* Store & Receipt Settings */}
      <div className="glass-card rounded-2xl p-5">
        <h1 className="text-lg font-bold text-slate-900">Store &amp; Receipt Settings</h1>
        <p className="text-xs text-slate-500">
          Configure your store profile, expiry warning window, and printed receipt footer.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMutation.mutate();
        }}
        className="glass-card rounded-2xl p-6 space-y-4"
      >
        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>Store Name</Label>
            <Input
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label>Store Contact Email</Label>
            <Input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            <p className="text-[11px] text-slate-400">
              Store profile contact email only — does not change your sign-in email.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label>Near-Expiry Alert Window (Days)</Label>
            <Input
              type="number"
              min={7}
              max={365}
              value={form.nearExpiryAlertDays}
              onChange={(e) =>
                setForm({ ...form, nearExpiryAlertDays: Number(e.target.value) || 90 })
              }
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Store Address</Label>
            <Input
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>Receipt Footer Note</Label>
            <Textarea
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <Button type="submit" disabled={saveMutation.isPending} className="gap-1.5">
            <Save className="h-4 w-4" />
            {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
          </Button>
        </div>
      </form>

      {/* Admin Account Settings */}
      <div className="glass-card rounded-2xl p-5">
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-emerald-600" />
          Account Settings
        </h2>
        <p className="text-xs text-slate-500">
          Manage your admin sign-in email and password (separate from Store Contact Email).
        </p>
      </div>

      {/* Change Login Email */}
      <form onSubmit={handleEmailSubmit} className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-bold text-slate-900">Change Admin Login Email</h3>
        </div>

        {pendingEmailAddress && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 flex items-start gap-2.5">
            <Clock className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold">
                Pending email verification for {pendingEmailAddress}
              </p>
              <p className="text-amber-800">
                Click the confirmation link sent to your inbox (and current email if required).
                Until verified, continue signing in with your current login email.
              </p>
            </div>
          </div>
        )}

        {emailStatus && !emailStatus.pendingVerification && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{emailStatus.message}</span>
          </div>
        )}

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label>New Login Email *</Label>
            <Input
              type="email"
              required
              placeholder="new-admin@pharmacy.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Current Password *</Label>
            <div className="relative">
              <Input
                type={showEmailPass ? 'text' : 'password'}
                required
                placeholder="Verify current password"
                value={emailCurrentPassword}
                onChange={(e) => setEmailCurrentPassword(e.target.value)}
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowEmailPass((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showEmailPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={changeEmailMutation.isPending || emailCooldown > 0}
            className="gap-1.5"
          >
            <Mail className="h-4 w-4" />
            {changeEmailMutation.isPending
              ? 'Updating Email...'
              : emailCooldown > 0
                ? `Wait ${emailCooldown}s`
                : 'Update Login Email'}
          </Button>
        </div>
      </form>

      {/* Change Password */}
      <form onSubmit={handlePasswordSubmit} className="glass-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">Change Account Password</h3>
          </div>
          <button
            type="button"
            onClick={() => setShowPwFields((s) => !s)}
            className="text-xs font-medium text-emerald-700 hover:underline flex items-center gap-1"
          >
            {showPwFields ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showPwFields ? 'Hide' : 'Show'}
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <Label>Current Password *</Label>
            <Input
              type={showPwFields ? 'text' : 'password'}
              required
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>New Password *</Label>
            <Input
              type={showPwFields ? 'text' : 'password'}
              required
              minLength={8}
              placeholder="Min. 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label>Confirm Password *</Label>
            <Input
              type={showPwFields ? 'text' : 'password'}
              required
              minLength={8}
              placeholder="Repeat new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={changePasswordMutation.isPending} className="gap-1.5">
            <KeyRound className="h-4 w-4" />
            {changePasswordMutation.isPending ? 'Updating Password...' : 'Update Password'}
          </Button>
        </div>
      </form>
    </div>
  );
}
