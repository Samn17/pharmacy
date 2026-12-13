import { createClient } from '@supabase/supabase-js';
import { PERMISSIONS } from '@pharmacy/shared';
import { supabase } from '@/lib/supabase';

const ALL_PERMISSIONS = Object.values(PERMISSIONS);

const ROLE_PERMISSIONS_MAP: Record<string, string[]> = {
  OWNER: ALL_PERMISSIONS,
  ADMIN: ALL_PERMISSIONS,
  PHARMACIST: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.SALES_DISCOUNT,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.MEDICINES_MANAGE,
    PERMISSIONS.INVENTORY_VIEW,
    PERMISSIONS.INVENTORY_RECEIVE,
    PERMISSIONS.INVENTORY_ADJUST,
    PERMISSIONS.PURCHASES_VIEW,
    PERMISSIONS.PURCHASES_MANAGE,
    PERMISSIONS.SUPPLIERS_MANAGE,
    PERMISSIONS.CUSTOMERS_VIEW,
    PERMISSIONS.CUSTOMERS_MANAGE,
    PERMISSIONS.REPORTS_VIEW,
  ],
  CASHIER: [
    PERMISSIONS.DASHBOARD_VIEW,
    PERMISSIONS.POS_ACCESS,
    PERMISSIONS.SALES_VIEW,
    PERMISSIONS.MEDICINES_VIEW,
    PERMISSIONS.CUSTOMERS_VIEW,
    PERMISSIONS.CUSTOMERS_MANAGE,
  ],
};

function getPermissionsForRole(roleCode?: string): string[] {
  const code = (roleCode || 'OWNER').toUpperCase();
  return ROLE_PERMISSIONS_MAP[code] || ALL_PERMISSIONS;
}

async function logAudit(
  sb: NonNullable<typeof supabase>,
  action: string,
  entity: string,
  entityId?: string,
  metadata?: Record<string, unknown>,
) {
  try {
    const { data: userData } = await sb.auth.getUser();
    await sb.from('audit_logs').insert({
      actor_user_id: userData.user?.id || null,
      action,
      entity,
      entity_id: entityId || null,
      metadata: metadata || null,
    });
  } catch {
    // Audit logging should not block business operations
  }
}

function assertClient() {
  if (!supabase) {
    throw new Error('Supabase is not configured. Check NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
  }
  return supabase;
}

function throwIfError(err: { message: string } | null) {
  if (err) throw new Error(err.message);
}

export async function supabaseApiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const sb = assertClient();
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body ? JSON.parse(options.body as string) : undefined;
  const [pathname, queryStr] = path.split('?');
  const params = new URLSearchParams(queryStr || '');

  // ==========================================
  // 1. HEALTH CHECK
  // ==========================================
  if (pathname === '/health') {
    const { error } = await sb.from('pharmacy_settings').select('id').limit(1);
    return {
      status: error ? 'degraded' : 'ok',
      database: error ? 'disconnected' : 'connected',
      service: 'supabase-pharmacy',
    } as T;
  }

  // ==========================================
  // 2. AUTHENTICATION (SUPABASE AUTH)
  // ==========================================
  if (pathname === '/auth/login' && method === 'POST') {
    const email = String(body.identifier || '').trim();
    const { data, error } = await sb.auth.signInWithPassword({
      email,
      password: body.password,
    });
    throwIfError(error);
    const authUser = data.user;
    if (!authUser) throw new Error('Invalid login credentials');

    const { data: profile, error: profErr } = await sb
      .from('profiles')
      .select('id, username, full_name, email, phone, is_active, roles(code, name)')
      .eq('id', authUser.id)
      .maybeSingle();
    if (profErr && profErr.code === '42501') {
      throw new Error('Database permissions missing on profiles. Please run 202612110003_grants_and_rls_fix.sql in Supabase SQL Editor.');
    }
    if (profile && profile.is_active === false) {
      await sb.auth.signOut();
      throw new Error('Your staff account has been deactivated. Please contact the Store Owner.');
    }

    const roleObj = Array.isArray(profile?.roles) ? profile?.roles[0] : profile?.roles;
    const roleCode = roleObj?.code || 'OWNER';
    await logAudit(sb, 'LOGIN', 'AUTH', authUser.id, { email: authUser.email });
    return {
      accessToken: data.session?.access_token || '',
      refreshToken: data.session?.refresh_token || '',
      user: {
        id: authUser.id,
        username: profile?.username || authUser.email?.split('@')[0] || 'owner',
        fullName: profile?.full_name || authUser.email?.split('@')[0] || 'Store Owner',
        email: authUser.email || '',
        phone: profile?.phone || null,
        roleCode,
        roleName: roleObj?.name || 'Owner / Super Admin',
        permissions: getPermissionsForRole(roleCode),
      },
    } as T;
  }

  if (pathname === '/auth/me' && method === 'GET') {
    const { data, error } = await sb.auth.getUser();
    throwIfError(error);
    const authUser = data.user;
    if (!authUser) throw new Error('Not authenticated');

    const { data: profile } = await sb
      .from('profiles')
      .select('id, username, full_name, email, phone, is_active, roles(code, name)')
      .eq('id', authUser.id)
      .maybeSingle();

    if (profile && profile.is_active === false) {
      await sb.auth.signOut();
      throw new Error('Account deactivated');
    }

    if (profile && authUser.email && profile.email !== authUser.email) {
      await sb.from('profiles').update({ email: authUser.email }).eq('id', authUser.id);
    }

    const roleObj = Array.isArray(profile?.roles) ? profile?.roles[0] : profile?.roles;
    const roleCode = roleObj?.code || 'OWNER';
    return {
      id: authUser.id,
      username: profile?.username || authUser.email?.split('@')[0] || 'owner',
      fullName: profile?.full_name || authUser.email?.split('@')[0] || 'Store Owner',
      email: authUser.email || '',
      pendingEmail: authUser.new_email || null,
      phone: profile?.phone || null,
      roleCode,
      roleName: roleObj?.name || 'Owner / Super Admin',
      permissions: getPermissionsForRole(roleCode),
    } as T;
  }

  if (pathname === '/auth/logout' && method === 'POST') {
    await sb.auth.signOut();
    return { message: 'Logged out' } as T;
  }

  if (pathname === '/auth/change-password' && method === 'POST') {
    const newPassword = String(body.newPassword || '');
    if (newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters');
    }
    const { data: uData, error: uErr } = await sb.auth.getUser();
    throwIfError(uErr);
    const currentEmail = uData.user?.email;
    if (!currentEmail) throw new Error('Session expired. Please sign in again.');

    if (body.currentPassword !== undefined) {
      const curr = String(body.currentPassword || '');
      if (!curr) throw new Error('Current password is required');
      if (curr === newPassword) {
        throw new Error('New password must be different from your current password');
      }
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !key) throw new Error('Supabase configuration missing');
      const verifier = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: verErr } = await verifier.auth.signInWithPassword({
        email: currentEmail,
        password: curr,
      });
      if (verErr) {
        if (verErr.message.toLowerCase().includes('rate limit')) {
          throw new Error('Too many verification attempts. Please wait a minute and try again.');
        }
        throw new Error('Current password is incorrect. Please check your current password and try again.');
      }
    }

    const { error } = await sb.auth.updateUser({ password: newPassword });
    if (error) {
      if (error.message.toLowerCase().includes('rate limit')) {
        throw new Error('Rate limit reached. Please wait a few minutes before trying again.');
      }
      throw new Error(error.message);
    }
    await logAudit(sb, 'CHANGE_PASSWORD', 'AUTH', uData.user?.id);
    return { message: 'Password updated successfully.' } as T;
  }

  if (pathname === '/auth/change-email' && method === 'POST') {
    const newEmail = String(body.newEmail || '').trim().toLowerCase();
    const currentPassword = String(body.currentPassword || '');
    if (!newEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      throw new Error('Please enter a valid email address');
    }
    if (!currentPassword) {
      throw new Error('Current password is required to change login email');
    }

    const { data: uData, error: uErr } = await sb.auth.getUser();
    throwIfError(uErr);
    const authUser = uData.user;
    if (!authUser?.email) throw new Error('Session expired. Please sign in again.');
    if (authUser.email.toLowerCase() === newEmail) {
      throw new Error('New email must be different from your current login email');
    }
    if (authUser.new_email && authUser.new_email.toLowerCase() === newEmail) {
      throw new Error(
        `A verification email was already sent to ${newEmail}. Please check your inbox and spam folder.`,
      );
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase configuration missing');
    const verifier = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { error: verErr } = await verifier.auth.signInWithPassword({
      email: authUser.email,
      password: currentPassword,
    });
    if (verErr) {
      if (verErr.message.toLowerCase().includes('rate limit')) {
        throw new Error('Too many verification attempts. Please wait a minute and try again.');
      }
      throw new Error('Current password is incorrect. Please check your current password and try again.');
    }

    const rawBase = (process.env.NEXT_PUBLIC_BASE_PATH || '').trim().replace(/^\/+|\/+$/g, '');
    const basePath = rawBase ? `/${rawBase}` : '';
    const emailRedirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}${basePath}/login/` : undefined;

    const { data: updated, error: updErr } = await sb.auth.updateUser(
      { email: newEmail },
      emailRedirectTo ? { emailRedirectTo } : undefined,
    );
    if (updErr) {
      if (updErr.message.toLowerCase().includes('rate limit')) {
        throw new Error(
          'Supabase email rate limit exceeded. Please wait a few minutes before requesting another email change, and check your inbox/spam for any verification email already sent.',
        );
      }
      throw new Error(updErr.message);
    }

    const isPending =
      Boolean(updated.user?.new_email) ||
      updated.user?.email?.toLowerCase() !== newEmail;

    if (!isPending) {
      await sb.from('profiles').update({ email: newEmail }).eq('id', authUser.id);
      await logAudit(sb, 'CHANGE_EMAIL', 'AUTH', authUser.id, { newEmail });
      return {
        pendingVerification: false,
        currentEmail: newEmail,
        newEmail,
        message: `Login email updated to ${newEmail}.`,
      } as T;
    }

    await logAudit(sb, 'REQUEST_EMAIL_CHANGE', 'AUTH', authUser.id, { newEmail });
    return {
      pendingVerification: true,
      currentEmail: authUser.email,
      newEmail,
      message: `Verification email sent to ${newEmail}. Confirm the link in your inbox before signing in with the new email.`,
    } as T;
  }

  if (pathname === '/auth/forgot-password' && method === 'POST') {
    const email = String(body.identifier || '').trim();
    const rawBase = (process.env.NEXT_PUBLIC_BASE_PATH || '').trim().replace(/^\/+|\/+$/g, '');
    const basePath = rawBase ? `/${rawBase}` : '';
    const redirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}${basePath}/reset-password/` : undefined;
    await sb.auth.resetPasswordForEmail(email, { redirectTo });
    return {
      message:
        'If an active account matches that email, a password reset link has been sent to your inbox.',
    } as T;
  }

  if (pathname === '/auth/reset-password' && method === 'POST') {
    const { error } = await sb.auth.updateUser({ password: body.newPassword });
    throwIfError(error);
    return {
      message: 'Your password has been reset successfully. You can now sign in.',
    } as T;
  }

  // ==========================================
  // 3. STORE SETTINGS
  // ==========================================
  if (pathname === '/settings/store' && method === 'GET') {
    const { data, error } = await sb.from('pharmacy_settings').select('*').eq('id', 'default').maybeSingle();
    throwIfError(error);
    return {
      id: 'default',
      storeName: data?.store_name || 'MediCare Pharmacy',
      phone: data?.phone || '',
      email: data?.email || '',
      address: data?.address || '',
      currency: data?.currency || 'PKR',
      timezone: data?.timezone || 'Asia/Karachi',
      nearExpiryAlertDays: data?.near_expiry_alert_days ?? 90,
      receiptFooter: data?.receipt_footer || '',
    } as T;
  }

  if (pathname === '/settings/store' && method === 'PATCH') {
    const { data, error } = await sb
      .from('pharmacy_settings')
      .upsert({
        id: 'default',
        store_name: body.storeName,
        phone: body.phone || null,
        email: body.email || null,
        address: body.address || null,
        near_expiry_alert_days: Number(body.nearExpiryAlertDays || 90),
        receipt_footer: body.receiptFooter || null,
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();
    throwIfError(error);
    return data as T;
  }

  // ==========================================
  // 4. CATEGORIES & BRANDS
  // ==========================================
  if (pathname === '/categories' && method === 'GET') {
    const { data, error } = await sb
      .from('medicine_categories')
      .select('id, name, slug')
      .eq('is_active', true)
      .order('name');
    throwIfError(error);
    return (data || []) as T;
  }

  if (pathname === '/categories' && method === 'POST') {
    const name = String(body.name || '').trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { data, error } = await sb
      .from('medicine_categories')
      .upsert({ name, slug, is_active: true }, { onConflict: 'slug' })
      .select()
      .single();
    throwIfError(error);
    return data as T;
  }

  if (pathname.startsWith('/categories/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const name = String(body.name || '').trim();
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const { data, error } = await sb
      .from('medicine_categories')
      .update({ name, slug })
      .eq('id', id)
      .select()
      .single();
    throwIfError(error);
    return data as T;
  }

  if (pathname === '/brands' && method === 'GET') {
    return [] as T;
  }

  // ==========================================
  // 5. MEDICINES
  // ==========================================
  if (pathname === '/medicines/summary' && method === 'GET') {
    const now = new Date();
    const nearCutoff = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const todayStr = now.toISOString().slice(0, 10);

    const [{ data: meds, error: e1 }, { data: cats, error: e2 }, { data: batches, error: e3 }] =
      await Promise.all([
        sb.from('medicines').select('id, low_stock_threshold, category_id, is_active').eq('is_active', true),
        sb.from('medicine_categories').select('id, name').eq('is_active', true).order('name'),
        sb.from('medicine_batches').select('medicine_id, qty_available, expiry_date, status'),
      ]);
    throwIfError(e1);
    throwIfError(e2);
    throwIfError(e3);

    const medStock = new Map<string, number>();
    let nearExpiryBatchCount = 0;
    let expiredBatchCount = 0;

    for (const b of batches || []) {
      if (b.status === 'ACTIVE' && b.expiry_date > todayStr) {
        medStock.set(b.medicine_id, (medStock.get(b.medicine_id) || 0) + b.qty_available);
        if (b.qty_available > 0 && b.expiry_date <= nearCutoff) nearExpiryBatchCount++;
      } else if (b.qty_available > 0 && (b.expiry_date <= todayStr || b.status === 'EXPIRED')) {
        expiredBatchCount++;
      }
    }

    let lowStockCount = 0;
    let outOfStockCount = 0;
    const catCount = new Map<string, number>();
    for (const m of meds || []) {
      catCount.set(m.category_id, (catCount.get(m.category_id) || 0) + 1);
      const avail = medStock.get(m.id) || 0;
      if (avail <= 0) outOfStockCount++;
      else if (avail <= m.low_stock_threshold) lowStockCount++;
    }

    return {
      totalMedicines: (meds || []).length,
      lowStockCount,
      outOfStockCount,
      nearExpiryBatchCount,
      expiredBatchCount,
      nearExpiryAlertDays: 90,
      categories: (cats || []).map((c) => ({
        id: c.id,
        name: c.name,
        _count: { medicines: catCount.get(c.id) || 0 },
      })),
    } as T;
  }

  if (pathname === '/medicines' && method === 'GET') {
    const search = (params.get('search') || '').trim().toLowerCase();
    const categoryId = params.get('categoryId') || 'all';
    const stockStatus = params.get('stockStatus') || 'all';
    const page = Math.max(Number(params.get('page') || 1), 1);
    const limit = Math.min(Math.max(Number(params.get('limit') || 15), 1), 100);
    const todayStr = new Date().toISOString().slice(0, 10);

    const { data: meds, error } = await sb
      .from('medicines')
      .select('*, medicine_categories(id, name), medicine_batches(*)')
      .order('name');
    throwIfError(error);

    let rows = (meds || []).map((m) => {
      const cat = Array.isArray(m.medicine_categories)
        ? m.medicine_categories[0]
        : m.medicine_categories;
      const batches = (m.medicine_batches || []).sort((a: { expiry_date: string }, b: { expiry_date: string }) =>
        a.expiry_date.localeCompare(b.expiry_date),
      );
      const activeBatches = batches.filter(
        (b: { status: string; expiry_date: string }) => b.status === 'ACTIVE' && b.expiry_date > todayStr,
      );
      const totalAvailable = activeBatches.reduce(
        (s: number, b: { qty_available: number }) => s + b.qty_available,
        0,
      );
      const nearest = activeBatches.find((b: { qty_available: number }) => b.qty_available > 0) || batches[0] || null;

      let computedStockStatus = 'IN_STOCK';
      if (totalAvailable <= 0) computedStockStatus = 'OUT_OF_STOCK';
      else if (totalAvailable <= m.low_stock_threshold) computedStockStatus = 'LOW_STOCK';

      return {
        id: m.id,
        sku: m.sku,
        barcode: m.barcode,
        name: m.name,
        genericName: m.generic_name,
        strength: m.strength,
        dosageForm: m.dosage_form,
        packSize: m.pack_size,
        unitLabel: m.unit_label,
        lowStockThreshold: m.low_stock_threshold,
        requiresPrescription: m.requires_prescription,
        description: m.description,
        isActive: m.is_active,
        category: cat || { id: m.category_id, name: 'General' },
        brand: m.brand_name ? { id: m.brand_name, name: m.brand_name } : null,
        totalAvailable,
        stockStatus: computedStockStatus,
        purchaseCost: nearest ? Number(nearest.purchase_cost).toFixed(2) : null,
        sellingPrice: nearest ? Number(nearest.selling_price).toFixed(2) : null,
        nearestExpiry: nearest ? nearest.expiry_date : null,
        nearestBatchNumber: nearest ? nearest.batch_number : null,
        nearestRackNo: nearest ? nearest.rack_no : null,
      };
    });

    if (categoryId !== 'all') rows = rows.filter((r) => r.category.id === categoryId);
    if (stockStatus !== 'all') rows = rows.filter((r) => r.stockStatus === stockStatus);
    if (search) {
      rows = rows.filter(
        (r) =>
          r.name.toLowerCase().includes(search) ||
          r.sku.toLowerCase().includes(search) ||
          (r.genericName || '').toLowerCase().includes(search) ||
          (r.barcode || '').toLowerCase().includes(search),
      );
    }

    const total = rows.length;
    const items = rows.slice((page - 1) * limit, page * limit);
    return {
      items,
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    } as T;
  }

  if (pathname === '/medicines' && method === 'POST') {
    const sku = String(body.sku || '').trim().toUpperCase();
    const { data: med, error } = await sb
      .from('medicines')
      .insert({
        sku,
        barcode: body.barcode?.trim() || null,
        name: String(body.name || '').trim(),
        generic_name: body.genericName?.trim() || null,
        strength: body.strength?.trim() || null,
        dosage_form: body.dosageForm?.trim() || null,
        pack_size: body.packSize?.trim() || null,
        unit_label: body.unitLabel?.trim() || 'Strip',
        low_stock_threshold: Number(body.lowStockThreshold ?? 10),
        requires_prescription: Boolean(body.requiresPrescription),
        is_active: body.isActive ?? true,
        category_id: body.categoryId,
        description: body.description?.trim() || null,
      })
      .select()
      .single();
    throwIfError(error);

    const qty = Number(body.initialQuantity ?? 0);
    if ((qty > 0 || body.sellingPrice) && body.expiryDate) {
      const batchNo = body.batchNumber?.trim() || `BT-${sku}-${Date.now().toString().slice(-4)}`;
      const { data: batch, error: bErr } = await sb
        .from('medicine_batches')
        .insert({
          medicine_id: med.id,
          batch_number: batchNo,
          rack_no: body.rackNo?.trim() || null,
          expiry_date: body.expiryDate,
          purchase_cost: Number(body.purchaseCost || body.sellingPrice || 0),
          selling_price: Number(body.sellingPrice || 0),
          qty_received: qty,
          qty_available: qty,
          status: qty > 0 ? 'ACTIVE' : 'DEPLETED',
        })
        .select()
        .single();
      throwIfError(bErr);

      if (qty > 0 && batch) {
        const { error: smErr } = await sb.from('stock_movements').insert({
          medicine_id: med.id,
          batch_id: batch.id,
          type: 'PURCHASE_RECEIVE',
          quantity_delta: qty,
          reference_type: 'INITIAL_STOCK',
          reference_id: batch.id,
          reason: 'Initial stock on medicine creation',
        });
        throwIfError(smErr);
      }
    }
    await logAudit(sb, 'CREATE', 'MEDICINE', med.id, { sku: med.sku, name: med.name });
    return med as T;
  }

  if (pathname.startsWith('/medicines/') && method === 'DELETE') {
    const id = pathname.split('/')[2];
    const { data: med, error } = await sb
      .from('medicines')
      .update({ is_active: false })
      .eq('id', id)
      .select()
      .single();
    throwIfError(error);
    await logAudit(sb, 'DEACTIVATE', 'MEDICINE', id);
    return med as T;
  }

  if (pathname.startsWith('/medicines/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const { data: med, error } = await sb
      .from('medicines')
      .update({
        ...(body.sku !== undefined ? { sku: String(body.sku).trim().toUpperCase() } : {}),
        ...(body.barcode !== undefined ? { barcode: body.barcode?.trim() || null } : {}),
        ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
        ...(body.genericName !== undefined ? { generic_name: body.genericName?.trim() || null } : {}),
        ...(body.strength !== undefined ? { strength: body.strength?.trim() || null } : {}),
        ...(body.unitLabel !== undefined ? { unit_label: body.unitLabel.trim() } : {}),
        ...(body.lowStockThreshold !== undefined ? { low_stock_threshold: Number(body.lowStockThreshold) } : {}),
        ...(body.requiresPrescription !== undefined ? { requires_prescription: Boolean(body.requiresPrescription) } : {}),
        ...(body.categoryId !== undefined ? { category_id: body.categoryId } : {}),
        ...(body.isActive !== undefined ? { is_active: Boolean(body.isActive) } : {}),
      })
      .eq('id', id)
      .select()
      .single();
    throwIfError(error);

    if (body.sellingPrice || body.purchaseCost || body.expiryDate || body.initialQuantity !== undefined) {
      const { data: existingBatches } = await sb
        .from('medicine_batches')
        .select('*')
        .eq('medicine_id', id)
        .order('expiry_date', { ascending: true })
        .limit(1);

      const target = existingBatches?.[0];
      if (target) {
        const nextQty =
          body.initialQuantity !== undefined ? Number(body.initialQuantity) : target.qty_available;
        const { error: uErr } = await sb
          .from('medicine_batches')
          .update({
            ...(body.sellingPrice ? { selling_price: Number(body.sellingPrice) } : {}),
            ...(body.purchaseCost ? { purchase_cost: Number(body.purchaseCost) } : {}),
            ...(body.expiryDate ? { expiry_date: body.expiryDate } : {}),
            ...(body.rackNo !== undefined ? { rack_no: body.rackNo?.trim() || null } : {}),
            qty_available: nextQty,
            status: nextQty > 0 ? 'ACTIVE' : 'DEPLETED',
          })
          .eq('id', target.id);
        throwIfError(uErr);
      } else if (body.sellingPrice && body.expiryDate) {
        const qty = Number(body.initialQuantity ?? 0);
        const { error: iErr } = await sb.from('medicine_batches').insert({
          medicine_id: id,
          batch_number: body.batchNumber?.trim() || `BT-${med.sku}-${Date.now().toString().slice(-4)}`,
          rack_no: body.rackNo?.trim() || null,
          expiry_date: body.expiryDate,
          purchase_cost: Number(body.purchaseCost || body.sellingPrice),
          selling_price: Number(body.sellingPrice),
          qty_received: qty,
          qty_available: qty,
          status: qty > 0 ? 'ACTIVE' : 'DEPLETED',
        });
        throwIfError(iErr);
      }
    }
    return med as T;
  }

  // ==========================================
  // 6. INVENTORY & BATCHES
  // ==========================================
  if (pathname === '/inventory/batches' && method === 'GET') {
    const search = (params.get('search') || '').trim().toLowerCase();
    const expiryFilter = params.get('expiryFilter') || 'all';
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const nearCutoff = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const { data: meds, error } = await sb
      .from('medicines')
      .select('id, sku, name, generic_name, medicine_categories(name), medicine_batches(*, suppliers(id, name))')
      .eq('is_active', true)
      .order('name');
    throwIfError(error);

    const items = (meds || [])
      .map((m) => {
        const cat = Array.isArray(m.medicine_categories) ? m.medicine_categories[0] : m.medicine_categories;
        const batches = (m.medicine_batches || [])
          .map((b: Record<string, unknown>) => {
            const exp = String(b.expiry_date);
            const qty = Number(b.qty_available);
            const isExpired = exp <= todayStr || b.status === 'EXPIRED';
            const isNear = !isExpired && exp <= nearCutoff && qty > 0;
            const computedStatus = isExpired
              ? 'EXPIRED'
              : qty <= 0
                ? 'DEPLETED'
                : isNear
                  ? 'NEAR_EXPIRY'
                  : 'ACTIVE';
            const sup = Array.isArray(b.suppliers) ? b.suppliers[0] : b.suppliers;
            return {
              id: String(b.id),
              batchNumber: String(b.batch_number),
              rackNo: b.rack_no ? String(b.rack_no) : null,
              createdAt: b.created_at,
              expiryDate: b.expiry_date,
              purchaseCost: Number(b.purchase_cost).toFixed(2),
              sellingPrice: Number(b.selling_price).toFixed(2),
              qtyReceived: b.qty_received,
              qtySold: b.qty_sold,
              qtyAvailable: qty,
              supplier: sup || null,
              computedStatus,
            };
          })
          .filter((b: { computedStatus: string }) => {
            if (expiryFilter === 'expired') return b.computedStatus === 'EXPIRED';
            if (expiryFilter === 'near_expiry') return b.computedStatus === 'NEAR_EXPIRY';
            if (expiryFilter === 'active') return b.computedStatus === 'ACTIVE';
            return true;
          });

        return {
          medicineId: m.id,
          sku: m.sku,
          name: m.name,
          genericName: m.generic_name,
          categoryName: cat?.name || 'General',
          totalAvailable: batches
            .filter((b: { computedStatus: string }) => b.computedStatus !== 'EXPIRED')
            .reduce((s: number, b: { qtyAvailable: number }) => s + b.qtyAvailable, 0),
          batches,
        };
      })
      .filter((g) => {
        if (expiryFilter !== 'all' && g.batches.length === 0) return false;
        if (search) {
          return (
            g.name.toLowerCase().includes(search) ||
            g.sku.toLowerCase().includes(search) ||
            g.batches.some((b: { batchNumber: string }) => b.batchNumber.toLowerCase().includes(search))
          );
        }
        return true;
      });

    return { items, meta: { total: items.length, page: 1, limit: 50, totalPages: 1 } } as T;
  }

  if (pathname === '/inventory/batches/receive' && method === 'POST') {
    const qty = Number(body.qtyReceived);
    const { data: batch, error } = await sb
      .from('medicine_batches')
      .insert({
        medicine_id: body.medicineId,
        batch_number: String(body.batchNumber).trim(),
        rack_no: body.rackNo?.trim() || null,
        expiry_date: body.expiryDate,
        purchase_cost: Number(body.purchaseCost),
        selling_price: Number(body.sellingPrice),
        qty_received: qty,
        qty_available: qty,
        status: 'ACTIVE',
      })
      .select()
      .single();
    throwIfError(error);

    const { error: smErr } = await sb.from('stock_movements').insert({
      medicine_id: body.medicineId,
      batch_id: batch.id,
      type: 'PURCHASE_RECEIVE',
      quantity_delta: qty,
      reference_type: 'DIRECT_RECEIVE',
      reference_id: batch.id,
      reason: body.reason || 'Direct batch receiving',
    });
    throwIfError(smErr);

    await logAudit(sb, 'RECEIVE_BATCH', 'MEDICINE_BATCH', batch.id, { medicineId: body.medicineId, qty });
    return batch as T;
  }

  if (pathname === '/inventory/adjustments' && method === 'POST') {
    const { data, error } = await sb.rpc('adjust_batch_stock', {
      p_batch_id: body.batchId,
      p_type: body.type,
      p_quantity: Number(body.quantity),
      p_reason: body.reason,
    });
    throwIfError(error);
    return data as T;
  }

  if (pathname === '/inventory/movements' && method === 'GET') {
    const { data, error } = await sb
      .from('stock_movements')
      .select('*, medicines(sku, name), medicine_batches(batch_number)')
      .order('created_at', { ascending: false })
      .limit(50);
    throwIfError(error);
    return {
      items: (data || []).map((m) => ({
        id: m.id,
        type: m.type,
        quantityDelta: m.quantity_delta,
        reason: m.reason,
        createdAt: m.created_at,
        medicine: Array.isArray(m.medicines) ? m.medicines[0] : m.medicines,
        batch: Array.isArray(m.medicine_batches) ? m.medicine_batches[0] : m.medicine_batches,
        actorUser: { username: 'staff', fullName: 'Store Staff' },
      })),
    } as T;
  }

  // ==========================================
  // 7. POS & SALES
  // ==========================================
  if (pathname === '/sales/pos-search' && method === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const todayStr = new Date().toISOString().slice(0, 10);
    const { data: meds, error } = await sb
      .from('medicines')
      .select('id, sku, barcode, name, generic_name, unit_label, requires_prescription, medicine_categories(id, name), medicine_batches(*)')
      .eq('is_active', true)
      .order('name');
    throwIfError(error);

    const mapped = (meds || [])
      .filter(
        (m) =>
          !q ||
          m.name.toLowerCase().includes(q) ||
          m.sku.toLowerCase().includes(q) ||
          (m.generic_name || '').toLowerCase().includes(q) ||
          (m.barcode || '').toLowerCase().includes(q),
      )
      .map((m) => {
        const cat = Array.isArray(m.medicine_categories) ? m.medicine_categories[0] : m.medicine_categories;
        const activeBatches = (m.medicine_batches || [])
          .filter((b: { status: string; qty_available: number; expiry_date: string }) =>
            b.status === 'ACTIVE' && b.qty_available > 0 && b.expiry_date > todayStr,
          )
          .sort((a: { expiry_date: string }, b: { expiry_date: string }) =>
            a.expiry_date.localeCompare(b.expiry_date),
          );
        const totalAvailable = activeBatches.reduce(
          (s: number, b: { qty_available: number }) => s + b.qty_available,
          0,
        );
        return {
          id: m.id,
          sku: m.sku,
          barcode: m.barcode,
          name: m.name,
          genericName: m.generic_name,
          unitLabel: m.unit_label,
          categoryId: cat?.id,
          categoryName: cat?.name,
          requiresPrescription: m.requires_prescription,
          totalAvailable,
          sellingPrice: activeBatches[0] ? Number(activeBatches[0].selling_price).toFixed(2) : null,
        };
      });
    return mapped as T;
  }

  if (pathname === '/sales/customers/search' && method === 'GET') {
    const q = (params.get('q') || '').trim();
    const { data, error } = await sb
      .from('customers')
      .select('id, name, phone')
      .or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
      .limit(10);
    throwIfError(error);
    return (data || []) as T;
  }

  if (pathname === '/sales' && method === 'POST') {
    const { data: saleRow, error } = await sb.rpc('complete_pos_sale', {
      p_idempotency_key: body.idempotencyKey || '',
      p_customer_id: body.customerId || '',
      p_payment_method: body.paymentMethod || 'CASH',
      p_bill_discount: Number(body.billDiscount || 0),
      p_amount_tendered: Number(body.amountTendered || 0),
      p_notes: body.notes || '',
      p_items: body.items,
    });
    throwIfError(error);

    const { data: items, error: itemsErr } = await sb
      .from('sale_items')
      .select('id, medicine_name, quantity, unit_price, line_total')
      .eq('sale_id', saleRow.id);
    throwIfError(itemsErr);

    await logAudit(sb, 'CREATE', 'SALE', saleRow.id, {
      invoiceNumber: saleRow.invoice_number,
      totalAmount: saleRow.total_amount,
    });

    return {
      id: saleRow.id,
      invoiceNumber: saleRow.invoice_number,
      subtotal: Number(saleRow.subtotal).toFixed(2),
      discountAmount: Number(saleRow.discount_amount).toFixed(2),
      taxAmount: Number(saleRow.tax_amount).toFixed(2),
      totalAmount: Number(saleRow.total_amount).toFixed(2),
      amountTendered: Number(saleRow.amount_tendered).toFixed(2),
      changeDue: Number(saleRow.change_due).toFixed(2),
      paymentMethod: saleRow.payment_method,
      soldAt: saleRow.sold_at,
      items: (items || []).map((i) => ({
        id: i.id,
        medicineName: i.medicine_name,
        quantity: i.quantity,
        unitPrice: Number(i.unit_price).toFixed(2),
        lineTotal: Number(i.line_total).toFixed(2),
      })),
    } as T;
  }

  if (pathname === '/sales' && method === 'GET') {
    const search = (params.get('search') || '').trim().toLowerCase();
    const pm = params.get('paymentMethod') || 'all';
    const { data, error } = await sb
      .from('sales')
      .select('*, customers(name, phone), sale_items(id, medicine_name, quantity, unit_price, line_total)')
      .order('sold_at', { ascending: false })
      .limit(50);
    throwIfError(error);

    let items = (data || []).map((s) => {
      const cust = Array.isArray(s.customers) ? s.customers[0] : s.customers;
      return {
        id: s.id,
        invoiceNumber: s.invoice_number,
        subtotal: Number(s.subtotal).toFixed(2),
        discountAmount: Number(s.discount_amount).toFixed(2),
        taxAmount: Number(s.tax_amount).toFixed(2),
        totalAmount: Number(s.total_amount).toFixed(2),
        amountTendered: Number(s.amount_tendered).toFixed(2),
        changeDue: Number(s.change_due).toFixed(2),
        paymentMethod: s.payment_method,
        soldAt: s.sold_at,
        customer: cust || null,
        cashier: { fullName: 'Store Owner' },
        items: (s.sale_items || []).map((i: Record<string, unknown>) => ({
          id: i.id,
          medicineName: i.medicine_name,
          quantity: i.quantity,
          unitPrice: Number(i.unit_price).toFixed(2),
          lineTotal: Number(i.line_total).toFixed(2),
        })),
      };
    });

    if (pm !== 'all') items = items.filter((s) => s.paymentMethod === pm);
    if (search) {
      items = items.filter(
        (s) =>
          s.invoiceNumber.toLowerCase().includes(search) ||
          (s.customer?.name || '').toLowerCase().includes(search),
      );
    }

    return { items, meta: { total: items.length, page: 1, limit: 50, totalPages: 1 } } as T;
  }

  // ==========================================
  // 8. DASHBOARD, SEARCH & REPORTS
  // ==========================================
  if (pathname === '/dashboard/summary' && method === 'GET') {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

    const [{ data: sales }, { data: expenses }, { data: returns }] = await Promise.all([
      sb
        .from('sales')
        .select('*, customers(name), sale_items(id, medicine_id, medicine_name, quantity, unit_cost, unit_price, line_total)')
        .order('sold_at', { ascending: false }),
      sb.from('expenses').select('amount, expense_date, is_voided').eq('is_voided', false),
      sb.from('sale_returns').select('total_refund, created_at'),
    ]);

    let todaySales = 0;
    let todayInvoices = 0;
    let todayCogs = 0;
    let monthRevenue = 0;
    let monthCogs = 0;

    const topMap = new Map<string, { medicineId: string; medicineName: string; qtySold: number; revenue: number }>();

    for (const s of sales || []) {
      const amt = Number(s.total_amount);
      const isToday = String(s.sold_at).slice(0, 10) === todayStr;
      const isMonth = String(s.sold_at) >= monthStart;
      if (isToday) {
        todaySales += amt;
        todayInvoices++;
      }
      if (isMonth) monthRevenue += amt;

      for (const i of s.sale_items || []) {
        const cogs = Number(i.unit_cost) * Number(i.quantity);
        if (isToday) todayCogs += cogs;
        if (isMonth) monthCogs += cogs;
        const prev = topMap.get(i.medicine_id) || {
          medicineId: i.medicine_id,
          medicineName: i.medicine_name,
          qtySold: 0,
          revenue: 0,
        };
        prev.qtySold += Number(i.quantity);
        prev.revenue += Number(i.line_total);
        topMap.set(i.medicine_id, prev);
      }
    }

    const todayRefunds = (returns || [])
      .filter((r) => String(r.created_at).slice(0, 10) === todayStr)
      .reduce((sum, r) => sum + Number(r.total_refund), 0);

    const todayExpenses = (expenses || [])
      .filter((e) => String(e.expense_date).slice(0, 10) === todayStr)
      .reduce((sum, e) => sum + Number(e.amount), 0);
    const monthExpenses = (expenses || [])
      .filter((e) => String(e.expense_date) >= monthStart)
      .reduce((sum, e) => sum + Number(e.amount), 0);

    return {
      todaySales: (todaySales - todayRefunds).toFixed(2),
      todaySalesTrend: null,
      todayInvoiceCount: todayInvoices,
      totalRevenue: monthRevenue.toFixed(2),
      totalRevenueTrend: null,
      todayProfit: (todaySales - todayRefunds - todayCogs).toFixed(2),
      monthGrossProfit: (monthRevenue - monthCogs).toFixed(2),
      totalExpenses: monthExpenses.toFixed(2),
      todayExpenses: todayExpenses.toFixed(2),
      recentSales: (sales || []).slice(0, 5).map((s) => {
        const cust = Array.isArray(s.customers) ? s.customers[0] : s.customers;
        return {
          id: s.id,
          invoiceNumber: s.invoice_number,
          customerName: cust?.name || 'Walk-in',
          itemCount: (s.sale_items || []).length,
          totalAmount: Number(s.total_amount).toFixed(2),
          subtotal: Number(s.subtotal).toFixed(2),
          discountAmount: Number(s.discount_amount).toFixed(2),
          taxAmount: Number(s.tax_amount).toFixed(2),
          amountTendered: Number(s.amount_tendered).toFixed(2),
          changeDue: Number(s.change_due).toFixed(2),
          paymentMethod: s.payment_method,
          soldAt: s.sold_at,
          items: (s.sale_items || []).map((i: Record<string, unknown>) => ({
            id: i.id,
            medicineName: i.medicine_name,
            quantity: i.quantity,
            unitPrice: Number(i.unit_price).toFixed(2),
            lineTotal: Number(i.line_total).toFixed(2),
          })),
        };
      }),
      topSelling: Array.from(topMap.values())
        .sort((a, b) => b.qtySold - a.qtySold)
        .slice(0, 5)
        .map((t) => ({ ...t, revenue: t.revenue.toFixed(2) })),
    } as T;
  }

  if (pathname === '/dashboard/sales-series' && method === 'GET') {
    const range = params.get('range') || '7d';
    const customStart = params.get('startDate');
    const customEnd = params.get('endDate');

    let start: Date;
    let end: Date;
    let days: number;

    if (range === 'custom' && customStart && customEnd) {
      start = new Date(`${customStart}T00:00:00`);
      end = new Date(`${customEnd}T23:59:59.999`);
      days = Math.max(1, Math.min(90, Math.round((end.getTime() - start.getTime()) / 86400000) + 1));
    } else {
      days = range === '30d' ? 30 : 7;
      end = new Date();
      end.setHours(23, 59, 59, 999);
      start = new Date();
      start.setDate(start.getDate() - (days - 1));
      start.setHours(0, 0, 0, 0);
    }

    const { data: sales, error } = await sb
      .from('sales')
      .select('sold_at, total_amount')
      .gte('sold_at', start.toISOString())
      .lte('sold_at', end.toISOString());
    throwIfError(error);

    const buckets = new Map<string, number>();
    for (let i = 0; i < days; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      buckets.set(d.toISOString().slice(0, 10), 0);
    }
    for (const s of sales || []) {
      const k = String(s.sold_at).slice(0, 10);
      if (buckets.has(k)) buckets.set(k, (buckets.get(k) || 0) + Number(s.total_amount));
    }

    return Array.from(buckets.entries()).map(([date, amount]) => ({
      date,
      label: new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
        weekday: days <= 7 ? 'short' : undefined,
        month: days > 7 ? 'short' : undefined,
        day: days > 7 ? 'numeric' : undefined,
      }),
      amount: Number(amount.toFixed(2)),
    })) as T;
  }

  if (pathname === '/dashboard/alerts' && method === 'GET') {
    const todayStr = new Date().toISOString().slice(0, 10);
    const nearCutoff = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const [{ data: meds }, { data: batches }, { data: purchases }] = await Promise.all([
      sb.from('medicines').select('id, name, low_stock_threshold, medicine_batches(qty_available, expiry_date, status)').eq('is_active', true),
      sb.from('medicine_batches').select('id, batch_number, expiry_date, qty_available, medicines(name)').gt('qty_available', 0).gt('expiry_date', todayStr).lte('expiry_date', nearCutoff).limit(4),
      sb.from('purchases').select('id, purchase_number, created_at, suppliers(name)').order('created_at', { ascending: false }).limit(2),
    ]);

    const lowStock = (meds || [])
      .map((m) => ({
        id: m.id,
        name: m.name,
        available: (m.medicine_batches || [])
          .filter((b: { status: string; expiry_date: string }) => b.status === 'ACTIVE' && b.expiry_date > todayStr)
          .reduce((s: number, b: { qty_available: number }) => s + b.qty_available, 0),
        threshold: m.low_stock_threshold,
      }))
      .filter((m) => m.available <= m.threshold)
      .slice(0, 4);

    const expiringSoon = (batches || []).map((b) => {
      const med = Array.isArray(b.medicines) ? b.medicines[0] : b.medicines;
      const daysLeft = Math.max(0, Math.ceil((new Date(b.expiry_date).getTime() - Date.now()) / 86400000));
      return { id: b.id, medicineName: med?.name || '', batchNumber: b.batch_number, daysLeft };
    });

    const recentPurchases = (purchases || []).map((p) => {
      const sup = Array.isArray(p.suppliers) ? p.suppliers[0] : p.suppliers;
      return { id: p.id, purchaseNumber: p.purchase_number, supplierName: sup?.name || '', createdAt: p.created_at };
    });

    return { lowStock, expiringSoon, recentPurchases } as T;
  }

  if (pathname === '/search' && method === 'GET') {
    const q = (params.get('q') || '').trim();
    const [{ data: medicines }, { data: customers }, { data: invoices }] = await Promise.all([
      sb.from('medicines').select('id, sku, name').ilike('name', `%${q}%`).limit(5),
      sb.from('customers').select('id, name, phone').ilike('name', `%${q}%`).limit(5),
      sb.from('sales').select('id, invoice_number, total_amount').ilike('invoice_number', `%${q}%`).limit(5),
    ]);
    return {
      medicines: medicines || [],
      customers: customers || [],
      invoices: (invoices || []).map((i) => ({
        id: i.id,
        invoiceNumber: i.invoice_number,
        totalAmount: Number(i.total_amount).toFixed(2),
      })),
    } as T;
  }

  if (pathname === '/reports/inventory' && method === 'GET') {
    const todayStr = new Date().toISOString().slice(0, 10);
    const { data } = await sb
      .from('medicine_batches')
      .select('*, medicines(sku, name)')
      .gt('qty_available', 0)
      .order('expiry_date');
    let totalCost = 0;
    let totalRetail = 0;
    const rows = (data || []).map((b) => {
      const med = Array.isArray(b.medicines) ? b.medicines[0] : b.medicines;
      const cv = Number(b.purchase_cost) * b.qty_available;
      const rv = Number(b.selling_price) * b.qty_available;
      totalCost += cv;
      totalRetail += rv;
      return {
        id: b.id,
        sku: med?.sku || '',
        medicineName: med?.name || '',
        batchNumber: b.batch_number,
        expiryDate: b.expiry_date,
        isExpired: b.expiry_date <= todayStr || b.status === 'EXPIRED',
        qtyAvailable: b.qty_available,
        unitCost: Number(b.purchase_cost).toFixed(2),
        costValue: cv.toFixed(2),
        retailValue: rv.toFixed(2),
      };
    });
    return {
      valuationMethod: 'Recorded Batch Purchase Cost',
      totalCostValuation: totalCost.toFixed(2),
      totalRetailValuation: totalRetail.toFixed(2),
      rows,
    } as T;
  }

  if (pathname === '/reports/profit-loss' && method === 'GET') {
    const startDate = params.get('startDate');
    const endDate = params.get('endDate');

    let salesQ = sb.from('sales').select('subtotal, discount_amount, total_amount, sale_items(quantity, unit_cost)');
    let returnsQ = sb.from('sale_returns').select('total_refund');
    let expensesQ = sb.from('expenses').select('amount').eq('is_voided', false);

    if (startDate) {
      const startIso = `${startDate}T00:00:00.000Z`;
      salesQ = salesQ.gte('sold_at', startIso);
      returnsQ = returnsQ.gte('created_at', startIso);
      expensesQ = expensesQ.gte('expense_date', startIso);
    }
    if (endDate) {
      const endIso = `${endDate}T23:59:59.999Z`;
      salesQ = salesQ.lte('sold_at', endIso);
      returnsQ = returnsQ.lte('created_at', endIso);
      expensesQ = expensesQ.lte('expense_date', endIso);
    }

    const [{ data: sales, error: se }, { data: returns, error: re }, { data: expenses, error: ee }] =
      await Promise.all([salesQ, returnsQ, expensesQ]);
    throwIfError(se);
    throwIfError(re);
    throwIfError(ee);
    const grossSales = (sales || []).reduce((s, r) => s + Number(r.subtotal), 0);
    const discounts = (sales || []).reduce((s, r) => s + Number(r.discount_amount), 0);
    const retTotal = (returns || []).reduce((s, r) => s + Number(r.total_refund), 0);
    const netSales = (sales || []).reduce((s, r) => s + Number(r.total_amount), 0) - retTotal;
    const cogs = (sales || []).reduce(
      (s, r) =>
        s +
        (r.sale_items || []).reduce(
          (si: number, item: { quantity: number; unit_cost: number }) =>
            si + Number(item.unit_cost) * Number(item.quantity),
          0,
        ),
      0,
    );
    const operatingExpenses = (expenses || []).reduce((s, e) => s + Number(e.amount), 0);
    const grossProfit = netSales - cogs;
    return {
      invoiceCount: (sales || []).length,
      grossSales: grossSales.toFixed(2),
      discounts: discounts.toFixed(2),
      returns: retTotal.toFixed(2),
      netSales: netSales.toFixed(2),
      cogs: cogs.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      operatingExpenses: operatingExpenses.toFixed(2),
      netProfit: (grossProfit - operatingExpenses).toFixed(2),
    } as T;
  }

  // ==========================================
  // 9. SUPPLIERS, CUSTOMERS, EXPENSES, PURCHASES, RETURNS
  // ==========================================
  if (pathname === '/suppliers' && method === 'GET') {
    const { data, error } = await sb.from('suppliers').select('*, purchases(id)').order('name');
    throwIfError(error);
    return (data || []).map((s) => ({ ...s, contactPerson: s.contact_person, _count: { purchases: (s.purchases || []).length } })) as T;
  }

  if (pathname === '/suppliers' && method === 'POST') {
    const { data, error } = await sb
      .from('suppliers')
      .insert({
        name: body.name,
        contact_person: body.contactPerson || null,
        phone: body.phone,
        email: body.email || null,
        address: body.address || null,
      })
      .select()
      .single();
    throwIfError(error);
    await logAudit(sb, 'CREATE', 'SUPPLIER', data.id, { name: data.name });
    return data as T;
  }

  if (pathname.startsWith('/suppliers/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const { data, error } = await sb
      .from('suppliers')
      .update({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.contactPerson !== undefined ? { contact_person: body.contactPerson || null } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.email !== undefined ? { email: body.email || null } : {}),
        ...(body.address !== undefined ? { address: body.address || null } : {}),
        ...(body.isActive !== undefined ? { is_active: Boolean(body.isActive) } : {}),
      })
      .eq('id', id)
      .select()
      .single();
    throwIfError(error);
    return data as T;
  }

  if (pathname.startsWith('/suppliers/') && method === 'DELETE') {
    const id = pathname.split('/')[2];
    const { error } = await sb.from('suppliers').update({ is_active: false }).eq('id', id);
    throwIfError(error);
    return { deleted: true } as T;
  }

  if (pathname === '/customers' && method === 'GET') {
    const { data, error } = await sb.from('customers').select('*, sales(id)').order('created_at', { ascending: false });
    throwIfError(error);
    return (data || []).map((c) => ({ ...c, _count: { sales: (c.sales || []).length } })) as T;
  }

  if (pathname === '/customers' && method === 'POST') {
    const { data, error } = await sb
      .from('customers')
      .insert({ name: body.name, phone: body.phone || null, address: body.address || null })
      .select()
      .single();
    throwIfError(error);
    await logAudit(sb, 'CREATE', 'CUSTOMER', data.id, { name: data.name });
    return data as T;
  }

  if (pathname.startsWith('/customers/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const { data, error } = await sb
      .from('customers')
      .update({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.phone !== undefined ? { phone: body.phone || null } : {}),
        ...(body.address !== undefined ? { address: body.address || null } : {}),
      })
      .eq('id', id)
      .select()
      .single();
    throwIfError(error);
    return data as T;
  }

  if (pathname === '/expense-categories' && method === 'GET') {
    return [
      { id: 'Rent', name: 'Rent' },
      { id: 'Utilities', name: 'Utilities' },
      { id: 'Salaries', name: 'Staff Salaries' },
      { id: 'Transport', name: 'Transport & Delivery' },
      { id: 'Miscellaneous', name: 'Miscellaneous' },
    ] as T;
  }

  if (pathname === '/expenses' && method === 'GET') {
    const { data, error } = await sb
      .from('expenses')
      .select('*')
      .eq('is_voided', false)
      .order('expense_date', { ascending: false });
    throwIfError(error);
    return (data || []).map((e) => ({
      id: e.id,
      description: e.description,
      amount: Number(e.amount).toFixed(2),
      paymentMethod: e.payment_method,
      expenseDate: e.expense_date,
      category: { name: e.category },
      createdBy: { fullName: 'Store Owner' },
    })) as T;
  }

  if (pathname === '/expenses' && method === 'POST') {
    const { data, error } = await sb
      .from('expenses')
      .insert({
        category: body.categoryId || 'Miscellaneous',
        description: body.description,
        amount: Number(body.amount),
        payment_method: body.paymentMethod || 'CASH',
      })
      .select()
      .single();
    throwIfError(error);
    await logAudit(sb, 'CREATE', 'EXPENSE', data.id, { amount: data.amount, category: data.category });
    return data as T;
  }

  if (pathname.startsWith('/expenses/') && method === 'DELETE') {
    const id = pathname.split('/')[2];
    const { error } = await sb.from('expenses').update({ is_voided: true }).eq('id', id);
    throwIfError(error);
    return { voided: true } as T;
  }

  if (pathname === '/purchases' && method === 'GET') {
    const { data, error } = await sb
      .from('purchases')
      .select('*, suppliers(id, name), purchase_items(*, medicines(id, name, sku))')
      .order('purchase_date', { ascending: false });
    throwIfError(error);
    return (data || []).map((p) => {
      const sup = Array.isArray(p.suppliers) ? p.suppliers[0] : p.suppliers;
      return {
        id: p.id,
        purchaseNumber: p.purchase_number,
        invoiceRef: p.invoice_ref,
        purchaseDate: p.purchase_date,
        status: p.status,
        totalAmount: Number(p.total_amount).toFixed(2),
        supplier: sup || { id: p.supplier_id, name: 'Supplier' },
        items: (p.purchase_items || []).map((i: Record<string, unknown>) => {
          const med = Array.isArray(i.medicines) ? i.medicines[0] : i.medicines;
          return {
            id: i.id,
            medicineId: i.medicine_id,
            orderedQty: i.ordered_qty,
            receivedQty: i.received_qty,
            unitPurchaseCost: Number(i.unit_purchase_cost).toFixed(2),
            lineTotal: Number(i.line_total).toFixed(2),
            medicine: med || { id: i.medicine_id, name: 'Medicine', sku: '' },
          };
        }),
      };
    }) as T;
  }

  if (pathname === '/purchases' && method === 'POST') {
    const poNum = `PO-${Date.now().toString().slice(-6)}`;
    let subtotal = 0;
    const lines = (body.items || []).map((i: { medicineId: string; orderedQty: number; unitPurchaseCost: string }) => {
      const lt = Number(i.unitPurchaseCost) * Number(i.orderedQty);
      subtotal += lt;
      return {
        medicine_id: i.medicineId,
        ordered_qty: Number(i.orderedQty),
        unit_purchase_cost: Number(i.unitPurchaseCost),
        line_total: lt,
      };
    });

    const { data: po, error } = await sb
      .from('purchases')
      .insert({
        purchase_number: poNum,
        supplier_id: body.supplierId,
        invoice_ref: body.invoiceRef || null,
        status: 'DRAFT',
        subtotal,
        total_amount: subtotal,
      })
      .select()
      .single();
    throwIfError(error);

    if (lines.length > 0) {
      const { error: lErr } = await sb
        .from('purchase_items')
        .insert(lines.map((l: Record<string, unknown>) => ({ ...l, purchase_id: po.id })));
      if (lErr) {
        await sb.from('purchases').delete().eq('id', po.id);
        throw new Error(lErr.message);
      }
    }
    await logAudit(sb, 'CREATE', 'PURCHASE', po.id, { purchaseNumber: poNum, totalAmount: subtotal });
    return po as T;
  }

  if (pathname.startsWith('/purchases/') && pathname.endsWith('/receive') && method === 'POST') {
    const poId = pathname.split('/')[2];
    const { data: po, error: poErr } = await sb
      .from('purchases')
      .select('*, purchase_items(*)')
      .eq('id', poId)
      .single();
    throwIfError(poErr);

    for (const line of body.items || []) {
      const pItem = (po.purchase_items || []).find((pi: { id: string }) => pi.id === line.purchaseItemId);
      if (!pItem || line.receiveQty <= 0) continue;
      const batchNo = String(line.batchNumber).trim();
      const recvQty = Number(line.receiveQty);

      const { data: existingBatch, error: exErr } = await sb
        .from('medicine_batches')
        .select('*')
        .eq('medicine_id', pItem.medicine_id)
        .eq('batch_number', batchNo)
        .maybeSingle();
      throwIfError(exErr);

      let batch: { id: string } | null = null;
      if (existingBatch) {
        const { data: updatedBatch, error: uErr } = await sb
          .from('medicine_batches')
          .update({
            rack_no: line.rackNo || existingBatch.rack_no,
            expiry_date: line.expiryDate || existingBatch.expiry_date,
            purchase_cost: pItem.unit_purchase_cost,
            selling_price: Number(line.sellingPrice),
            qty_received: Number(existingBatch.qty_received) + recvQty,
            qty_available: Number(existingBatch.qty_available) + recvQty,
            status: 'ACTIVE',
            supplier_id: po.supplier_id,
          })
          .eq('id', existingBatch.id)
          .select()
          .single();
        throwIfError(uErr);
        batch = updatedBatch;
      } else {
        const { data: insertedBatch, error: bErr } = await sb
          .from('medicine_batches')
          .insert({
            medicine_id: pItem.medicine_id,
            batch_number: batchNo,
            rack_no: line.rackNo || null,
            expiry_date: line.expiryDate,
            purchase_cost: pItem.unit_purchase_cost,
            selling_price: Number(line.sellingPrice),
            qty_received: recvQty,
            qty_available: recvQty,
            status: 'ACTIVE',
            supplier_id: po.supplier_id,
          })
          .select()
          .single();
        throwIfError(bErr);
        batch = insertedBatch;
      }

      if (!batch) throw new Error('Failed to save received batch');

      const { error: smErr } = await sb.from('stock_movements').insert({
        medicine_id: pItem.medicine_id,
        batch_id: batch.id,
        type: 'PURCHASE_RECEIVE',
        quantity_delta: recvQty,
        reference_type: 'PURCHASE',
        reference_id: po.purchase_number,
        reason: `Received against ${po.purchase_number}`,
      });
      throwIfError(smErr);

      const { error: piErr } = await sb
        .from('purchase_items')
        .update({ received_qty: pItem.received_qty + recvQty })
        .eq('id', pItem.id);
      throwIfError(piErr);
    }

    const { data: updatedItems, error: uiErr } = await sb
      .from('purchase_items')
      .select('ordered_qty, received_qty')
      .eq('purchase_id', poId);
    throwIfError(uiErr);

    const allReceived = (updatedItems || []).every((i) => i.received_qty >= i.ordered_qty);
    const nextStatus = allReceived ? 'RECEIVED' : 'PARTIAL';
    const { error: puErr } = await sb.from('purchases').update({ status: nextStatus }).eq('id', poId);
    throwIfError(puErr);

    await logAudit(sb, 'RECEIVE', 'PURCHASE', poId, { purchaseNumber: po.purchase_number, status: nextStatus });
    return { receiptNo: `GRN-${Date.now().toString().slice(-6)}`, status: nextStatus } as T;
  }

  if (pathname === '/returns' && method === 'GET') {
    const { data, error } = await sb
      .from('sale_returns')
      .select('*, sales(invoice_number)')
      .order('created_at', { ascending: false });
    throwIfError(error);
    return (data || []).map((r) => {
      const s = Array.isArray(r.sales) ? r.sales[0] : r.sales;
      return {
        id: r.id,
        returnNumber: r.return_number,
        reason: r.reason,
        totalRefund: Number(r.total_refund).toFixed(2),
        createdAt: r.created_at,
        sale: s || { invoiceNumber: '—' },
        authorizedBy: { fullName: 'Store Owner' },
      };
    }) as T;
  }

  if (pathname.startsWith('/returns/eligible/') && method === 'GET') {
    const invNo = decodeURIComponent(pathname.split('/')[3]);
    const { data: sale, error } = await sb
      .from('sales')
      .select('*, sale_items(*, sale_return_items(quantity)), sale_returns(total_refund)')
      .eq('invoice_number', invNo)
      .single();
    throwIfError(error);
    const alreadyRef = (sale.sale_returns || []).reduce(
      (s: number, r: { total_refund: number }) => s + Number(r.total_refund),
      0,
    );
    return {
      saleId: sale.id,
      invoiceNumber: sale.invoice_number,
      totalAmount: Number(sale.total_amount).toFixed(2),
      maxRefundable: Math.max(0, Number(sale.total_amount) - alreadyRef).toFixed(2),
      items: (sale.sale_items || []).map((i: Record<string, unknown>) => {
        const retQty = ((i.sale_return_items as { quantity: number }[]) || []).reduce(
          (s, r) => s + r.quantity,
          0,
        );
        return {
          saleItemId: i.id,
          medicineName: i.medicine_name,
          soldQty: i.quantity,
          returnedQty: retQty,
          eligibleQty: Math.max(0, Number(i.quantity) - retQty),
          unitRefund: (Number(i.line_total) / Number(i.quantity)).toFixed(2),
        };
      }),
    } as T;
  }

  if (pathname === '/returns' && method === 'POST') {
    const retNum = `RET-${Date.now().toString().slice(-6)}`;
    const { data: sale, error: sErr } = await sb
      .from('sales')
      .select('*, sale_items(*)')
      .eq('id', body.saleId)
      .single();
    throwIfError(sErr);

    let totalRefund = 0;
    const lines = [];
    for (const l of body.items || []) {
      const si = (sale?.sale_items || []).find((i: { id: string }) => i.id === l.saleItemId);
      if (!si || l.quantity <= 0) continue;
      const ref = (Number(si.line_total) / Number(si.quantity)) * Number(l.quantity);
      totalRefund += ref;
      lines.push({ si, qty: Number(l.quantity), isSaleable: Boolean(l.isSaleable), ref });
    }

    if (lines.length === 0) {
      throw new Error('Select at least one item to return');
    }

    const { data: sr, error } = await sb
      .from('sale_returns')
      .insert({
        return_number: retNum,
        sale_id: body.saleId,
        reason: body.reason,
        total_refund: totalRefund,
      })
      .select()
      .single();
    throwIfError(error);

    for (const pl of lines) {
      const { error: riErr } = await sb.from('sale_return_items').insert({
        sale_return_id: sr.id,
        sale_item_id: pl.si.id,
        quantity: pl.qty,
        is_saleable: pl.isSaleable,
        restocked: pl.isSaleable && Boolean(pl.si.batch_id),
        refund_amount: pl.ref,
      });
      throwIfError(riErr);

      if (pl.isSaleable && pl.si.batch_id) {
        const { error: adjErr } = await sb.rpc('adjust_batch_stock', {
          p_batch_id: pl.si.batch_id,
          p_type: 'ADJUSTMENT_IN',
          p_quantity: pl.qty,
          p_reason: `Sales Return ${retNum}: ${body.reason}`,
        });
        throwIfError(adjErr);
      }
    }

    await logAudit(sb, 'CREATE', 'SALE_RETURN', sr.id, { returnNumber: retNum, totalRefund });
    return { returnNumber: retNum, totalRefund: totalRefund.toFixed(2) } as T;
  }

  if (pathname === '/roles' && method === 'GET') {
    const { data, error } = await sb.from('roles').select('id, code, name, description').order('name');
    throwIfError(error);
    return (data || []) as T;
  }

  if (pathname === '/users' && method === 'GET') {
    const { data, error } = await sb.from('profiles').select('*, roles(id, code, name)');
    throwIfError(error);
    return {
      items: (data || []).map((u) => ({
        id: u.id,
        username: u.username || u.email,
        fullName: u.full_name,
        email: u.email,
        phone: u.phone,
        isActive: u.is_active,
        lastLoginAt: u.updated_at || null,
        role: Array.isArray(u.roles) ? u.roles[0] : u.roles || { id: 'role_owner', code: 'OWNER', name: 'Owner' },
      })),
    } as T;
  }

  if (pathname === '/users' && method === 'POST') {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase configuration missing');

    const isolatedClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: created, error: signErr } = await isolatedClient.auth.signUp({
      email: String(body.email).trim(),
      password: String(body.password),
      options: {
        data: {
          full_name: body.fullName,
          username: body.username,
        },
      },
    });
    throwIfError(signErr);

    if (created.user) {
      const roleCode = String(body.roleCode || 'CASHIER').toUpperCase();
      const { data: roleRow } = await sb.from('roles').select('id').eq('code', roleCode).maybeSingle();
      await sb.from('profiles').upsert({
        id: created.user.id,
        username: String(body.username).trim(),
        full_name: String(body.fullName).trim(),
        email: String(body.email).trim(),
        phone: body.phone || null,
        role_id: roleRow?.id || 'role_cashier',
        is_active: true,
      });
      await logAudit(sb, 'CREATE', 'USER', created.user.id, { email: body.email, roleCode });
    }
    return { id: created.user?.id || '', email: body.email } as T;
  }

  if (pathname.startsWith('/users/') && method === 'PATCH') {
    const id = pathname.split('/')[2];
    const updates: Record<string, unknown> = {};
    if (body.isActive !== undefined) updates.is_active = Boolean(body.isActive);
    if (body.fullName !== undefined) updates.full_name = String(body.fullName).trim();
    if (body.phone !== undefined) updates.phone = body.phone || null;
    if (body.roleCode !== undefined) {
      const { data: roleRow } = await sb
        .from('roles')
        .select('id')
        .eq('code', String(body.roleCode).toUpperCase())
        .maybeSingle();
      if (roleRow?.id) updates.role_id = roleRow.id;
    }
    const { data, error } = await sb.from('profiles').update(updates).eq('id', id).select().single();
    throwIfError(error);
    await logAudit(sb, 'UPDATE', 'USER', id, updates);
    return data as T;
  }

  if (pathname === '/audit-logs' && method === 'GET') {
    const { data, error } = await sb
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(30);
    throwIfError(error);
    return {
      items: (data || []).map((a) => ({
        id: a.id,
        action: a.action,
        entity: a.entity,
        entityId: a.entity_id,
        createdAt: a.created_at,
        actorUser: null,
      })),
    } as T;
  }

  throw new Error(`Endpoint not implemented in Supabase adapter: ${method} ${pathname}`);
}
