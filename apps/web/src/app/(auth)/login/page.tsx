'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginSchema, LoginInput } from '@pharmacy/shared';
import { toast } from 'sonner';
import { Cross, Eye, EyeOff, Lock, ShieldCheck, HeartPulse, Pill, User, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { StaffUser, useAuth } from '@/components/providers';
import { Button, Input, Label } from '@/components/ui/primitives';

export default function StaffLoginPage() {
  const router = useRouter();
  const { user, setSession } = useAuth();
  const [showPassword, setShowPassword] = useState(false);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotId, setForgotId] = useState('');
  const [sendingForgot, setSendingForgot] = useState(false);

  useEffect(() => {
    if (user) {
      router.replace('/dashboard');
    }
  }, [user, router]);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginInput) => {
    try {
      const res = await apiFetch<{
        accessToken: string;
        refreshToken: string;
        user: StaffUser;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(data),
      });
      setSession(res.accessToken, res.refreshToken, res.user);
      toast.success(`Signed in as ${res.user.fullName}`);
      router.replace('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sign in failed');
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingForgot(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: forgotId }),
      });
      toast.success(res.message);
      setShowForgot(false);
      setForgotId('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSendingForgot(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl glass-card rounded-3xl overflow-hidden grid md:grid-cols-12 shadow-xl">
        {/* Left Branding Panel (matching Reference 4) */}
        <div className="md:col-span-5 bg-gradient-to-br from-emerald-50/90 via-white/90 to-teal-50/80 border-b md:border-b-0 md:border-r border-slate-200/70 p-8 flex flex-col items-center justify-center text-center gap-5">
          <div className="relative h-40 w-40 flex items-center justify-center">
            <svg
              viewBox="0 0 200 200"
              className="absolute inset-0 w-full h-full animate-[spin_22s_linear_infinite]"
              aria-hidden="true"
            >
              <defs>
                <path
                  id="brandCirclePath"
                  d="M 100, 100 m -74, 0 a 74,74 0 1,1 148,0 a 74,74 0 1,1 -148,0"
                />
              </defs>
              <text fill="#047857" fontSize="12.5" fontWeight="700" letterSpacing="3.2">
                <textPath href="#brandCirclePath" startOffset="0%">
                  MEDICARE PHARMACY • MANAGEMENT SYSTEM •
                </textPath>
              </text>
            </svg>

            <div className="relative z-10 h-18 w-18 p-4 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-md">
              <Cross className="h-9 w-9 stroke-[2.5]" />
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="text-2xl font-extrabold text-slate-900">
              MediCare <span className="text-emerald-600">Pharmacy</span>
            </h2>
            <p className="text-xs font-medium text-slate-500">Safe Health, Better Life</p>
          </div>

          <div className="space-y-2 w-full max-w-[210px] text-left">
            {[
              { icon: ShieldCheck, label: 'Trusted Care' },
              { icon: Pill, label: 'Quality Medicines' },
              { icon: HeartPulse, label: 'Better Health' },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/85 border border-emerald-100 text-xs font-semibold text-slate-700 shadow-2xs"
              >
                <item.icon className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{item.label}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Sign-In Form Panel */}
        <div className="md:col-span-7 p-8 sm:p-10 flex flex-col justify-center space-y-6 bg-white/85 backdrop-blur-md">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
              Store Sign In
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Sign in with your administrator credentials to manage your pharmacy.
            </p>
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="identifier">Email Address</Label>
              <div className="relative">
                <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input
                  id="identifier"
                  type="email"
                  placeholder="Enter your email address"
                  autoComplete="email"
                  className="pl-10"
                  {...register('identifier')}
                />
              </div>
              {errors.identifier && (
                <p className="text-xs text-red-600">{errors.identifier.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password">Password</Label>
                <button
                  type="button"
                  onClick={() => setShowForgot(true)}
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <Input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className="pl-10 pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-red-600">{errors.password.message}</p>
              )}
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={isSubmitting}
              className="w-full gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 shadow-sm"
            >
              <Lock className="h-4 w-4" />
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </Button>
          </form>
        </div>
      </div>

      {/* Forgot Password Modal */}
      {showForgot && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Request Password Reset</h2>
              <button type="button" onClick={() => setShowForgot(false)}>
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Enter your username or email to receive a password reset link in your registered inbox.
            </p>
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="space-y-1">
                <Label>Username or Email</Label>
                <Input
                  required
                  value={forgotId}
                  onChange={(e) => setForgotId(e.target.value)}
                  placeholder="owner or owner@store.local"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowForgot(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={sendingForgot}>
                  {sendingForgot ? 'Submitting...' : 'Submit Request'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
