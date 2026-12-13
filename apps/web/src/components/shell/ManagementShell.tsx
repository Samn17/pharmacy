'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  ShoppingCart,
  Pill,
  PlusCircle,
  Boxes,
  FolderTree,
  CalendarClock,
  Truck,
  PackagePlus,
  Users,
  UserCheck,
  Receipt,
  BarChart3,
  FileText,
  TrendingUp,
  Settings,
  UserCog,
  Search,
  Bell,
  ChevronLeft,
  ChevronRight,
  LogOut,
  KeyRound,
  Cross,
  Menu,
  X,
  ClipboardList,
  RotateCcw,
  Calendar,
} from 'lucide-react';
import { PERMISSIONS } from '@pharmacy/shared';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/providers';
import { useSupabaseRealtime } from '@/hooks/useSupabaseRealtime';
import { cn } from '@/lib/utils';
import { Button, Input, Label } from '@/components/ui/primitives';
import { toast } from 'sonner';

interface NavGroup {
  group?: string;
  items: {
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    permission: string;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    items: [
      {
        label: 'Dashboard',
        href: '/dashboard',
        icon: LayoutDashboard,
        permission: PERMISSIONS.DASHBOARD_VIEW,
      },
    ],
  },
  {
    group: 'Sales & Billing',
    items: [
      {
        label: 'New Sale / POS',
        href: '/pos',
        icon: ShoppingCart,
        permission: PERMISSIONS.POS_ACCESS,
      },
      {
        label: 'Sales History',
        href: '/sales',
        icon: ClipboardList,
        permission: PERMISSIONS.SALES_VIEW,
      },
      {
        label: 'Sales Returns',
        href: '/returns',
        icon: RotateCcw,
        permission: PERMISSIONS.SALES_RETURN,
      },
      {
        label: 'Invoices',
        href: '/invoices',
        icon: FileText,
        permission: PERMISSIONS.SALES_VIEW,
      },
    ],
  },
  {
    group: 'Inventory',
    items: [
      {
        label: 'All Medicines',
        href: '/medicines',
        icon: Pill,
        permission: PERMISSIONS.MEDICINES_VIEW,
      },
      {
        label: 'Add Medicine',
        href: '/medicines/new',
        icon: PlusCircle,
        permission: PERMISSIONS.MEDICINES_MANAGE,
      },
      {
        label: 'Categories',
        href: '/categories',
        icon: FolderTree,
        permission: PERMISSIONS.MEDICINES_VIEW,
      },
      {
        label: 'Stock Management',
        href: '/inventory',
        icon: Boxes,
        permission: PERMISSIONS.INVENTORY_VIEW,
      },
      {
        label: 'Expiry Management',
        href: '/inventory/expiry',
        icon: CalendarClock,
        permission: PERMISSIONS.INVENTORY_VIEW,
      },
    ],
  },
  {
    group: 'Purchases',
    items: [
      {
        label: 'New Purchase',
        href: '/purchases/new',
        icon: PackagePlus,
        permission: PERMISSIONS.PURCHASES_MANAGE,
      },
      {
        label: 'Purchase History',
        href: '/purchases',
        icon: Truck,
        permission: PERMISSIONS.PURCHASES_VIEW,
      },
    ],
  },
  {
    group: 'Management',
    items: [
      {
        label: 'Suppliers',
        href: '/suppliers',
        icon: Users,
        permission: PERMISSIONS.SUPPLIERS_MANAGE,
      },
      {
        label: 'Customers',
        href: '/customers',
        icon: UserCheck,
        permission: PERMISSIONS.CUSTOMERS_VIEW,
      },
      {
        label: 'Employees',
        href: '/employees',
        icon: UserCog,
        permission: PERMISSIONS.USERS_MANAGE,
      },
      {
        label: 'Expenses',
        href: '/expenses',
        icon: Receipt,
        permission: PERMISSIONS.EXPENSES_VIEW,
      },
    ],
  },
  {
    group: 'Reports',
    items: [
      {
        label: 'Sales Reports',
        href: '/reports/sales',
        icon: BarChart3,
        permission: PERMISSIONS.REPORTS_VIEW,
      },
      {
        label: 'Inventory Reports',
        href: '/reports/inventory',
        icon: Boxes,
        permission: PERMISSIONS.REPORTS_VIEW,
      },
      {
        label: 'Profit & Loss',
        href: '/reports/profit-loss',
        icon: TrendingUp,
        permission: PERMISSIONS.REPORTS_FINANCIAL,
      },
    ],
  },
  {
    group: 'Settings',
    items: [
      {
        label: 'Settings',
        href: '/settings',
        icon: Settings,
        permission: PERMISSIONS.SETTINGS_MANAGE,
      },
    ],
  },
];

export function ManagementShell({ children }: { children: React.ReactNode }) {
  useSupabaseRealtime();
  const pathname = usePathname();
  const router = useRouter();
  const searchRef = useRef<HTMLInputElement>(null);
  const { user, hasPermission, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [quickSearch, setQuickSearch] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [showNotifs, setShowNotifs] = useState(false);

  const storeQuery = useQuery({
    queryKey: ['store', 'profile'],
    queryFn: () =>
      apiFetch<{ storeName: string; currency: string; timezone: string }>('/settings/store'),
    enabled: Boolean(user),
  });

  const alertsQuery = useQuery({
    queryKey: ['dashboard', 'alerts'],
    queryFn: () =>
      apiFetch<{
        lowStock: { id: string; name: string; available: number }[];
        expiringSoon: { id: string; medicineName: string; batchNumber: string; daysLeft: number }[];
      }>('/dashboard/alerts'),
    enabled: Boolean(user),
  });

  const globalSearchQuery = useQuery({
    queryKey: ['global-search', quickSearch],
    queryFn: () =>
      apiFetch<{
        medicines: { id: string; sku: string; name: string }[];
        customers: { id: string; name: string; phone: string | null }[];
        invoices: { id: string; invoiceNumber: string; totalAmount: string }[];
      }>(`/search?q=${encodeURIComponent(quickSearch.trim())}`),
    enabled: quickSearch.trim().length > 1,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
        setShowSearchResults(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangingPwd(true);
    try {
      const res = await apiFetch<{ message: string }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast.success(res.message);
      setShowPwdModal(false);
      setCurrentPassword('');
      setNewPassword('');
      await logout();
      router.replace('/login');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setChangingPwd(false);
    }
  };

  const alertCount =
    (alertsQuery.data?.lowStock.length ?? 0) + (alertsQuery.data?.expiringSoon.length ?? 0);

  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const SidebarContent = (
    <div className="flex flex-col h-full bg-white/95 backdrop-blur-md border-r border-slate-200/80 text-slate-700 select-none">
      {/* Brand Header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-slate-100 shrink-0">
        <Link href="/dashboard" className="flex items-center gap-2.5 overflow-hidden">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Cross className="h-5 w-5 stroke-[2.5]" />
          </div>
          {!collapsed && (
            <div className="leading-tight truncate">
              <span className="block text-sm font-bold text-slate-900 truncate">
                {storeQuery.data?.storeName && !storeQuery.data.storeName.startsWith('[')
                  ? storeQuery.data.storeName
                  : 'MediCare'}
              </span>
              <span className="block text-[11px] font-medium text-emerald-600">Pharmacy</span>
            </div>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden lg:flex h-7 w-7 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 items-center justify-center text-slate-500"
          aria-label="Toggle sidebar"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        {NAV_GROUPS.map((group, idx) => {
          const visibleItems = group.items.filter((item) => hasPermission(item.permission));
          if (visibleItems.length === 0) return null;

          return (
            <div key={group.group || idx} className="space-y-0.5">
              {!collapsed && group.group && (
                <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  {group.group}
                </p>
              )}
              {visibleItems.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileOpen(false)}
                    title={collapsed ? item.label : undefined}
                    className={cn(
                      'flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium transition-all',
                      active
                        ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-semibold shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900',
                    )}
                  >
                    <item.icon
                      className={cn(
                        'h-4 w-4 shrink-0',
                        active ? 'text-white' : 'text-slate-500',
                      )}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom Actions */}
      <div className="p-3 border-t border-slate-100 space-y-1">
        <Link
          href="/change-password"
          onClick={() => setMobileOpen(false)}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium transition-all',
            pathname === '/change-password'
              ? 'bg-emerald-50 text-emerald-700 font-semibold'
              : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          <KeyRound className="h-4 w-4 shrink-0 text-slate-500" />
          {!collapsed && <span>Change Password</span>}
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-red-600 hover:bg-red-50"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F5F8FA]">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 transition-all duration-200 sticky top-0 h-screen print:hidden',
          collapsed ? 'w-[72px]' : 'w-60',
        )}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex print:hidden">
          <div className="w-60 h-full shadow-2xl">{SidebarContent}</div>
          <div
            className="flex-1 bg-slate-900/30 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="absolute top-4 right-4 p-2 rounded-xl bg-white text-slate-900 shadow"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 print:hidden">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-700"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Global Search (Ctrl + K) */}
            <div className="relative hidden sm:block w-full max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchRef}
                type="search"
                value={quickSearch}
                onFocus={() => setShowSearchResults(true)}
                onChange={(e) => {
                  setQuickSearch(e.target.value);
                  setShowSearchResults(true);
                }}
                placeholder="Search medicines, customers... (Ctrl + K)"
                className="w-full h-9 pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50/80 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 focus:bg-white transition-all"
              />

              {showSearchResults && quickSearch.trim().length > 1 && (
                <div className="absolute z-50 mt-1.5 w-full bg-white rounded-2xl border border-slate-200 shadow-xl p-2 space-y-2 max-h-80 overflow-y-auto">
                  <div className="flex justify-between items-center px-2">
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      Global Results
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSearchResults(false)}
                      className="text-[11px] text-slate-400 hover:text-slate-700"
                    >
                      Close
                    </button>
                  </div>
                  {globalSearchQuery.isLoading ? (
                    <p className="p-2 text-xs text-slate-500">Searching...</p>
                  ) : (
                    <>
                      {(globalSearchQuery.data?.medicines ?? []).length > 0 && (
                        <div>
                          <p className="px-2 text-[10px] font-semibold text-emerald-700 uppercase">
                            Medicines
                          </p>
                          {globalSearchQuery.data!.medicines.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setShowSearchResults(false);
                                router.push(`/medicines`);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs flex justify-between"
                            >
                              <span className="font-semibold text-slate-800">{m.name}</span>
                              <span className="font-mono text-slate-400">{m.sku}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {(globalSearchQuery.data?.invoices ?? []).length > 0 && (
                        <div>
                          <p className="px-2 text-[10px] font-semibold text-sky-700 uppercase">
                            Invoices
                          </p>
                          {globalSearchQuery.data!.invoices.map((inv) => (
                            <button
                              key={inv.id}
                              type="button"
                              onClick={() => {
                                setShowSearchResults(false);
                                router.push(`/invoices`);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs flex justify-between"
                            >
                              <span className="font-mono font-semibold text-slate-800">
                                {inv.invoiceNumber}
                              </span>
                              <span className="text-emerald-700 font-bold">
                                Rs. {inv.totalAmount}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      {(globalSearchQuery.data?.customers ?? []).length > 0 && (
                        <div>
                          <p className="px-2 text-[10px] font-semibold text-amber-700 uppercase">
                            Customers
                          </p>
                          {globalSearchQuery.data!.customers.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setShowSearchResults(false);
                                router.push(`/customers`);
                              }}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-50 text-xs flex justify-between"
                            >
                              <span className="font-semibold text-slate-800">{c.name}</span>
                              <span className="text-slate-400">{c.phone || ''}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      {(globalSearchQuery.data?.medicines.length ?? 0) === 0 &&
                        (globalSearchQuery.data?.invoices.length ?? 0) === 0 &&
                        (globalSearchQuery.data?.customers.length ?? 0) === 0 && (
                          <p className="p-2 text-xs text-slate-400">No matching records found.</p>
                        )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 relative">
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              <span>{todayLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowNotifs((n) => !n)}
              aria-label="Notifications"
              className="relative h-9 w-9 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50"
            >
              <Bell className="h-4 w-4" />
              {alertCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {alertCount}
                </span>
              )}
            </button>

            {showNotifs && (
              <div className="absolute right-0 top-12 w-80 bg-white rounded-2xl border border-slate-200 shadow-xl p-3 space-y-2 z-50">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-900">Active Alerts</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifs(false)}
                    className="text-[11px] text-slate-400"
                  >
                    Close
                  </button>
                </div>
                {alertCount === 0 ? (
                  <p className="text-xs text-slate-500 py-3 text-center">No active alerts.</p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto text-xs">
                    {alertsQuery.data?.lowStock.map((l) => (
                      <Link
                        key={l.id}
                        href="/inventory"
                        onClick={() => setShowNotifs(false)}
                        className="block p-2 rounded-lg bg-red-50/70 text-red-800 hover:bg-red-50"
                      >
                        <strong>Low Stock:</strong> {l.name} ({l.available} left)
                      </Link>
                    ))}
                    {alertsQuery.data?.expiringSoon.map((e) => (
                      <Link
                        key={e.id}
                        href="/inventory/expiry"
                        onClick={() => setShowNotifs(false)}
                        className="block p-2 rounded-lg bg-amber-50/70 text-amber-800 hover:bg-amber-50"
                      >
                        <strong>Expiring Soon:</strong> {e.medicineName} ({e.daysLeft}d)
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}

            {user && (
              <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
                <div className="h-9 w-9 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center border border-emerald-200">
                  {user.fullName.charAt(0).toUpperCase()}
                </div>
                <div className="hidden sm:block leading-tight">
                  <span className="block text-xs font-bold text-slate-900">{user.fullName}</span>
                  <span className="block text-[11px] text-slate-500">{user.roleName}</span>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Page Body */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">{children}</main>

        {/* Footer */}
        <footer className="px-6 py-3 border-t border-slate-200/70 bg-white/60 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <strong className="text-slate-700">
              {storeQuery.data?.storeName && !storeQuery.data.storeName.startsWith('[')
                ? storeQuery.data.storeName
                : 'MediCare Pharmacy'}
            </strong>
            <span>| Safe Health, Better Life.</span>
          </span>
          <span>v1.0.0 • PKR (Asia/Karachi)</span>
        </footer>
      </div>

      {/* Change Password Modal */}
      {showPwdModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">Change Password</h2>
              <button
                type="button"
                onClick={() => setShowPwdModal(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handlePasswordChange} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="curr-pwd">Current Password</Label>
                <Input
                  id="curr-pwd"
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-pwd">New Password (min 8 chars)</Label>
                <Input
                  id="new-pwd"
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowPwdModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={changingPwd}>
                  {changingPwd ? 'Updating...' : 'Update Password'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
