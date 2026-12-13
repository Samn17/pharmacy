-- MediCare Pharmacy Management System - Supabase SQL Migration
-- Safe, idempotent migration (uses IF NOT EXISTS; never drops existing tables/data)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Roles & Permissions
CREATE TABLE IF NOT EXISTS public.roles (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code TEXT UNIQUE NOT NULL,
  module TEXT NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id TEXT NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- 2. Profiles (linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  phone TEXT,
  role_id TEXT NOT NULL REFERENCES public.roles(id),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Pharmacy Settings
CREATE TABLE IF NOT EXISTS public.pharmacy_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  store_name TEXT NOT NULL DEFAULT 'MediCare Pharmacy',
  tagline TEXT DEFAULT 'Safe Health, Better Life',
  phone TEXT,
  email TEXT,
  address TEXT,
  currency TEXT NOT NULL DEFAULT 'PKR',
  timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  next_invoice_number INT NOT NULL DEFAULT 1001,
  near_expiry_alert_days INT NOT NULL DEFAULT 90,
  tax_enabled BOOLEAN NOT NULL DEFAULT false,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  receipt_paper_size TEXT NOT NULL DEFAULT '80mm',
  receipt_footer TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Categories, Medicines & Batches
CREATE TABLE IF NOT EXISTS public.medicine_categories (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT UNIQUE NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.suppliers (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT UNIQUE NOT NULL,
  contact_person TEXT,
  phone TEXT NOT NULL,
  email TEXT,
  address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customers (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.medicines (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  sku TEXT UNIQUE NOT NULL,
  barcode TEXT UNIQUE,
  name TEXT NOT NULL,
  generic_name TEXT,
  brand_name TEXT,
  manufacturer_name TEXT,
  strength TEXT,
  dosage_form TEXT,
  pack_size TEXT,
  unit_label TEXT NOT NULL DEFAULT 'Strip',
  low_stock_threshold INT NOT NULL DEFAULT 10,
  requires_prescription BOOLEAN NOT NULL DEFAULT false,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  category_id TEXT NOT NULL REFERENCES public.medicine_categories(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.medicine_batches (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  batch_number TEXT NOT NULL,
  rack_no TEXT,
  expiry_date DATE NOT NULL,
  purchase_cost NUMERIC(12,2) NOT NULL CHECK (purchase_cost >= 0),
  selling_price NUMERIC(12,2) NOT NULL CHECK (selling_price >= 0),
  qty_received INT NOT NULL CHECK (qty_received >= 0),
  qty_sold INT NOT NULL DEFAULT 0 CHECK (qty_sold >= 0),
  qty_available INT NOT NULL CHECK (qty_available >= 0),
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  supplier_id TEXT REFERENCES public.suppliers(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (medicine_id, batch_number)
);

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  batch_id TEXT REFERENCES public.medicine_batches(id),
  type TEXT NOT NULL,
  quantity_delta INT NOT NULL,
  reference_type TEXT,
  reference_id TEXT,
  reason TEXT,
  actor_user_id UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Purchases
CREATE TABLE IF NOT EXISTS public.purchases (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  purchase_number TEXT UNIQUE NOT NULL,
  supplier_id TEXT NOT NULL REFERENCES public.suppliers(id),
  invoice_ref TEXT,
  purchase_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  status TEXT NOT NULL DEFAULT 'DRAFT',
  subtotal NUMERIC(12,2) NOT NULL,
  discount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  notes TEXT,
  created_by_id UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  purchase_id TEXT NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  ordered_qty INT NOT NULL CHECK (ordered_qty > 0),
  received_qty INT NOT NULL DEFAULT 0,
  unit_purchase_cost NUMERIC(12,2) NOT NULL,
  line_total NUMERIC(12,2) NOT NULL
);

-- 6. Sales, Invoices & Returns
CREATE TABLE IF NOT EXISTS public.sales (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  invoice_number TEXT UNIQUE NOT NULL,
  idempotency_key TEXT UNIQUE,
  customer_id TEXT REFERENCES public.customers(id),
  cashier_id UUID REFERENCES auth.users(id),
  status TEXT NOT NULL DEFAULT 'COMPLETED',
  subtotal NUMERIC(12,2) NOT NULL,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  amount_tendered NUMERIC(12,2) NOT NULL,
  change_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_method TEXT NOT NULL DEFAULT 'CASH',
  notes TEXT,
  sold_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sale_items (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  sale_id TEXT NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  batch_id TEXT REFERENCES public.medicine_batches(id),
  medicine_name TEXT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_cost NUMERIC(12,2) NOT NULL,
  unit_price NUMERIC(12,2) NOT NULL,
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.sale_returns (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  return_number TEXT UNIQUE NOT NULL,
  sale_id TEXT NOT NULL REFERENCES public.sales(id),
  reason TEXT NOT NULL,
  total_refund NUMERIC(12,2) NOT NULL,
  authorized_by_id UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sale_return_items (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  sale_return_id TEXT NOT NULL REFERENCES public.sale_returns(id) ON DELETE CASCADE,
  sale_item_id TEXT NOT NULL REFERENCES public.sale_items(id),
  quantity INT NOT NULL CHECK (quantity > 0),
  is_saleable BOOLEAN NOT NULL DEFAULT true,
  restocked BOOLEAN NOT NULL DEFAULT false,
  refund_amount NUMERIC(12,2) NOT NULL
);

-- 7. Expenses, Notifications & Audit Logs
CREATE TABLE IF NOT EXISTS public.expenses (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  category TEXT NOT NULL,
  expense_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  description TEXT NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  payment_method TEXT NOT NULL DEFAULT 'CASH',
  is_voided BOOLEAN NOT NULL DEFAULT false,
  created_by_id UUID REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  actor_user_id UUID REFERENCES auth.users(id),
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pharmacy_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_return_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Authenticated active staff policies (role-based tightening can be refined per role)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'pharmacy_settings','medicine_categories','medicines','medicine_batches',
    'stock_movements','suppliers','customers','purchases','purchase_items',
    'sales','sale_items','sale_returns','sale_return_items','expenses','notifications'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_read_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "authenticated_read_%s" ON public.%I FOR SELECT TO authenticated USING (true);', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "authenticated_write_%s" ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE POLICY "authenticated_write_%s" ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true);', tbl, tbl);
  END LOOP;
END $$;

-- Realtime Publication
ALTER PUBLICATION supabase_realtime ADD TABLE
  public.medicines,
  public.medicine_batches,
  public.sales,
  public.purchases,
  public.notifications;
