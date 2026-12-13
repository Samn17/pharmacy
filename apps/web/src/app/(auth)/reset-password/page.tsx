'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { resetPasswordSchema, ResetPasswordInput } from '@pharmacy/shared';
import { toast } from 'sonner';
import { CheckCircle2, Cross, Eye, EyeOff, KeyRound, ShieldCheck, AlertTriangle } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api';
import { Button, Input, Label } from '@/components/ui/primitives';

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [hasRecoverySession, setHasRecoverySession] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [completed, setCompleted] = useState(false);

  React.useEffect(() => {
    if (isSupabaseConfigured && supabase) {
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) setHasRecoverySession(true);
      });
    }
  }, []);

  const effectiveToken = token || (hasRecoverySession ? 'supabase-recovery-session-token' : '');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { token: effectiveToken || 'supabase-recovery-session-token' },
  });

  const onSubmit = async (data: ResetPasswordInput) => {
    try {
      const res = await apiFetch<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ ...data, token: effectiveToken || data.token }),
      });
      toast.success(res.message);
      setCompleted(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to reset password');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-gradient-to-br from-[#F5F8FA] via-white to-emerald-50/50">
      <div className="w-full max-w-4xl glass-card rounded-3xl overflow-hidden grid md:grid-cols-12 shadow-lg">
        {/* Left Branding Panel */}
        <div className="md:col-span-5 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/70 border-b md:border-b-0 md:border-r border-slate-200/80 p-8 flex flex-col items-center justify-center text-center gap-6">
          <div className="relative h-44 w-44 flex items-center justify-center">
            <svg
              viewBox="0 0 200 200"
              className="absolute inset-0 w-full h-full animate-[spin_22s_linear_infinite]"
              aria-hidden="true"
            >
              <defs>
                <path
                  id="resetCirclePath"
                  d="M 100, 100 m -74, 0 a 74,74 0 1,1 148,0 a 74,74 0 1,1 -148,0"
                />
              </defs>
              <text fill="#047857" fontSize="12.5" fontWeight="700" letterSpacing="3.2">
                <textPath href="#resetCirclePath" startOffset="0%">
                  MEDICARE PHARMACY • PASSWORD RECOVERY •
                </textPath>
              </text>
            </svg>
            <div className="relative z-10 h-20 w-20 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md">
              <Cross className="h-10 w-10 stroke-[2.5]" />
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-xl font-extrabold text-slate-900">MediCare Pharmacy</h2>
            <p className="text-xs text-slate-500 max-w-xs">
              Secure Account Recovery • Choose a strong new administrator password
            </p>
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-emerald-200/80 text-[11px] font-semibold text-emerald-700 shadow-2xs">
            <ShieldCheck className="h-3.5 w-3.5" />
            Single-Use Encrypted Token
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center space-y-6 bg-white/95">
          {!effectiveToken ? (
            <div className="text-center space-y-4 py-6">
              <AlertTriangle className="h-12 w-12 text-amber-500 mx-auto" />
              <h1 className="text-xl font-extrabold text-slate-900">Invalid Reset Link</h1>
              <p className="text-xs text-slate-600 max-w-sm mx-auto">
                The password reset token is missing. Please request a new password reset link from
                the Sign In page.
              </p>
              <Link href="/login" className="inline-block">
                <Button>Back to Sign In</Button>
              </Link>
            </div>
          ) : completed ? (
            <div className="text-center space-y-4 py-6">
              <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" />
              <h1 className="text-xl font-extrabold text-slate-900">Password Updated</h1>
              <p className="text-xs text-slate-600 max-w-sm mx-auto">
                Your password has been reset and this link has expired. You can now sign in with
                your new password.
              </p>
              <Link href="/login" className="inline-block">
                <Button>Continue to Sign In</Button>
              </Link>
            </div>
          ) : (
            <>
              <div>
                <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                  Set New Password
                </h1>
                <p className="text-xs text-slate-500 mt-1">
                  Minimum 8 characters with uppercase, lowercase, and a number.
                </p>
              </div>

              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <input type="hidden" value={effectiveToken} {...register('token')} />

                <div className="space-y-1.5">
                  <Label htmlFor="newPassword">New Password</Label>
                  <div className="relative">
                    <Input
                      id="newPassword"
                      type={showNew ? 'text' : 'password'}
                      placeholder="••••••••"
                      className="pr-10"
                      {...register('newPassword')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowNew((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.newPassword && (
                    <p className="text-xs text-red-600">{errors.newPassword.message}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="confirmPassword">Confirm New Password</Label>
                  <div className="relative">
                    <Input
                      id="confirmPassword"
                      type={showConfirm ? 'text' : 'password'}
                      placeholder="••••••••"
                      className="pr-10"
                      {...register('confirmPassword')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirm((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {errors.confirmPassword && (
                    <p className="text-xs text-red-600">{errors.confirmPassword.message}</p>
                  )}
                </div>

                <Button type="submit" size="lg" disabled={isSubmitting} className="w-full gap-2">
                  <KeyRound className="h-4 w-4" />
                  {isSubmitting ? 'Updating Password...' : 'Reset Password'}
                </Button>
              </form>

              <p className="text-center text-xs text-slate-500">
                Remembered your password?{' '}
                <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
                  Back to Sign In
                </Link>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}
