-- MediCare Pharmacy - Atomic RPCs, Default Settings & Auth Profile Trigger
-- Run this in your Supabase SQL Editor after 202612100001_init_pharmacy_schema.sql

-- 1. Seed default OWNER role & default pharmacy_settings (safe upsert)
INSERT INTO public.roles (id, code, name, description)
VALUES ('role_owner', 'OWNER', 'Owner / Super Admin', 'Full pharmacy system access')
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.pharmacy_settings (id, store_name, tagline, currency, timezone, invoice_prefix, next_invoice_number, near_expiry_alert_days, tax_enabled, tax_rate_percent, receipt_paper_size)
VALUES ('default', 'MediCare Pharmacy', 'Safe Health, Better Life', 'PKR', 'Asia/Karachi', 'INV', 1001, 90, false, 0.00, '80mm')
ON CONFLICT (id) DO NOTHING;

-- 2. Auto-create profile when a user is created in Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, full_name, email, role_id, is_active)
  VALUES (
    NEW.id,
    split_part(NEW.email, '@', 1),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    'role_owner',
    true
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Backfill any existing auth.users that don't have a profile yet
INSERT INTO public.profiles (id, username, full_name, email, role_id, is_active)
SELECT id, split_part(email, '@', 1), COALESCE(raw_user_meta_data->>'full_name', split_part(email, '@', 1)), email, 'role_owner', true
FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- 3. Atomic POS Checkout RPC (FEFO batch allocation, idempotency, negative stock prevention)
CREATE OR REPLACE FUNCTION public.complete_pos_sale(
  p_idempotency_key TEXT,
  p_customer_id TEXT,
  p_payment_method TEXT,
  p_bill_discount NUMERIC,
  p_amount_tendered NUMERIC,
  p_notes TEXT,
  p_items JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_existing RECORD;
  v_seq INT;
  v_prefix TEXT;
  v_invoice_no TEXT;
  v_sale_id TEXT;
  v_subtotal NUMERIC(12,2) := 0;
  v_total NUMERIC(12,2) := 0;
  v_change NUMERIC(12,2) := 0;
  v_item JSONB;
  v_med RECORD;
  v_batch RECORD;
  v_qty_needed INT;
  v_take INT;
  v_line_total NUMERIC(12,2);
  v_disc_pct NUMERIC(5,2);
  v_total_avail INT;
BEGIN
  IF p_idempotency_key IS NOT NULL AND p_idempotency_key <> '' THEN
    SELECT * INTO v_existing FROM public.sales WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
      RETURN to_jsonb(v_existing);
    END IF;
  END IF;

  UPDATE public.pharmacy_settings
  SET next_invoice_number = next_invoice_number + 1
  WHERE id = 'default'
  RETURNING invoice_prefix, next_invoice_number - 1 INTO v_prefix, v_seq;

  v_invoice_no := COALESCE(v_prefix, 'INV') || '-' || COALESCE(v_seq, 1001)::TEXT;
  v_sale_id := gen_random_uuid()::text;

  INSERT INTO public.sales (
    id, invoice_number, idempotency_key, customer_id, cashier_id,
    status, subtotal, discount_amount, tax_amount, total_amount,
    amount_tendered, change_due, payment_method, notes
  ) VALUES (
    v_sale_id, v_invoice_no, NULLIF(p_idempotency_key, ''), NULLIF(p_customer_id, ''), auth.uid(),
    'COMPLETED', 0, COALESCE(p_bill_discount, 0), 0, 0,
    p_amount_tendered, 0, COALESCE(p_payment_method, 'CASH'), NULLIF(p_notes, '')
  );

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    SELECT * INTO v_med FROM public.medicines WHERE id = v_item->>'medicineId' AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Medicine not found or inactive';
    END IF;

    v_qty_needed := (v_item->>'quantity')::INT;
    v_disc_pct := COALESCE((v_item->>'discountPercent')::NUMERIC, 0);

    SELECT COALESCE(SUM(qty_available), 0) INTO v_total_avail
    FROM public.medicine_batches
    WHERE medicine_id = v_med.id AND status = 'ACTIVE' AND qty_available > 0 AND expiry_date > CURRENT_DATE;

    IF v_total_avail < v_qty_needed THEN
      RAISE EXCEPTION 'Insufficient active non-expired stock for % (% available)', v_med.name, v_total_avail;
    END IF;

    FOR v_batch IN
      SELECT * FROM public.medicine_batches
      WHERE medicine_id = v_med.id AND status = 'ACTIVE' AND qty_available > 0 AND expiry_date > CURRENT_DATE
      ORDER BY expiry_date ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_qty_needed <= 0;
      v_take := LEAST(v_batch.qty_available, v_qty_needed);
      v_qty_needed := v_qty_needed - v_take;

      UPDATE public.medicine_batches
      SET qty_available = qty_available - v_take,
          qty_sold = qty_sold + v_take,
          status = CASE WHEN qty_available - v_take = 0 THEN 'DEPLETED' ELSE 'ACTIVE' END
      WHERE id = v_batch.id;

      v_line_total := ROUND(v_batch.selling_price * v_take * (1 - v_disc_pct / 100.0), 2);
      v_subtotal := v_subtotal + v_line_total;

      INSERT INTO public.sale_items (
        sale_id, medicine_id, batch_id, medicine_name, quantity, unit_cost, unit_price, discount_percent, line_total
      ) VALUES (
        v_sale_id, v_med.id, v_batch.id, v_med.name, v_take, v_batch.purchase_cost, v_batch.selling_price, v_disc_pct, v_line_total
      );

      INSERT INTO public.stock_movements (
        medicine_id, batch_id, type, quantity_delta, reference_type, reference_id, reason, actor_user_id
      ) VALUES (
        v_med.id, v_batch.id, 'SALE_DEDUCTION', -v_take, 'SALE', v_invoice_no, 'POS Sale ' || v_invoice_no, auth.uid()
      );
    END LOOP;
  END LOOP;

  IF COALESCE(p_bill_discount, 0) > v_subtotal THEN
    RAISE EXCEPTION 'Bill discount cannot exceed subtotal';
  END IF;

  v_total := ROUND(v_subtotal - COALESCE(p_bill_discount, 0), 2);
  IF p_amount_tendered < v_total THEN
    RAISE EXCEPTION 'Amount paid (%) is less than total (%)', p_amount_tendered, v_total;
  END IF;
  v_change := ROUND(p_amount_tendered - v_total, 2);

  UPDATE public.sales
  SET subtotal = v_subtotal, total_amount = v_total, change_due = v_change
  WHERE id = v_sale_id;

  SELECT * INTO v_existing FROM public.sales WHERE id = v_sale_id;
  RETURN to_jsonb(v_existing);
END;
$$;

-- 4. Atomic Stock Adjustment RPC
CREATE OR REPLACE FUNCTION public.adjust_batch_stock(
  p_batch_id TEXT,
  p_type TEXT,
  p_quantity INT,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_batch RECORD;
  v_delta INT;
  v_next_qty INT;
  v_next_status TEXT;
BEGIN
  SELECT * INTO v_batch FROM public.medicine_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch not found';
  END IF;

  v_delta := CASE WHEN p_type = 'ADJUSTMENT_IN' THEN p_quantity ELSE -ABS(p_quantity) END;
  v_next_qty := v_batch.qty_available + v_delta;

  IF v_next_qty < 0 THEN
    RAISE EXCEPTION 'Insufficient batch stock: only % available', v_batch.qty_available;
  END IF;

  v_next_status := CASE
    WHEN p_type = 'EXPIRED_WRITE_OFF' THEN 'EXPIRED'
    WHEN v_next_qty = 0 THEN 'DEPLETED'
    ELSE 'ACTIVE'
  END;

  UPDATE public.medicine_batches
  SET qty_available = v_next_qty, status = v_next_status
  WHERE id = p_batch_id
  RETURNING * INTO v_batch;

  INSERT INTO public.stock_movements (
    medicine_id, batch_id, type, quantity_delta, reference_type, reference_id, reason, actor_user_id
  ) VALUES (
    v_batch.medicine_id, p_batch_id, p_type, v_delta, 'STOCK_ADJUSTMENT', p_batch_id, p_reason, auth.uid()
  );

  RETURN to_jsonb(v_batch);
END;
$$;
