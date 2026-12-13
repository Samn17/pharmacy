# MediCare Pharmacy Management System

A modern, full-featured internal **Pharmacy & Medical Store Management System** built with **Next.js (App Router)**, **React**, **TypeScript**, **Tailwind CSS**, and **Supabase** (PostgreSQL, Authentication, Row Level Security, RPCs, and Realtime).

---

## Features

- **Dashboard & Analytics:** Today's sales, monthly revenue, gross profit, operating expenses, sales overview charts (7d / 30d / custom), low-stock & near-expiry alerts, recent sales, and top-selling medicines.
- **Point of Sale (POS):** Barcode/name search, FEFO (First-Expired, First-Out) batch allocation, item & bill discounts, multiple payment methods (Cash, Card, Bank Transfer, EasyPaisa, JazzCash), atomic checkout via Supabase RPC, and printable invoices.
- **Inventory & Batches:** Medicines catalog, categories, batch & rack tracking, stock adjustments, stock movement history, and near-expiry / expired monitoring.
- **Purchases & Suppliers:** Supplier directory, purchase orders, and goods receipt with automatic batch creation/merging.
- **Sales, Invoices & Returns:** Searchable sales history, printable receipts/invoices, CSV export, and eligible sales returns with automatic restocking for saleable items.
- **Management & Reports:** Customers, staff/roles (`OWNER`, `ADMIN`, `PHARMACIST`, `CASHIER`), expenses, sales reports, inventory valuation reports, Profit & Loss statements, store settings, and audit logs.
- **Real-Time Sync:** Supabase Realtime subscriptions for `medicines`, `medicine_batches`, `sales`, `purchases`, and `notifications`.

---

## Technology Stack

- **Frontend:** Next.js 15, React 19, TypeScript, Tailwind CSS, Lucide Icons
- **State & Forms:** TanStack Query, React Hook Form, Zod, Sonner
- **Backend & Database:** Supabase (PostgreSQL, Supabase Auth, PostgREST, PL/pgSQL RPCs, Realtime)
- **Monorepo:** pnpm workspaces (`apps/web`, `packages/shared`, `supabase/migrations`)

---

## System Requirements

- **Node.js:** `>= 20.0.0` (LTS v20 or v22 recommended)
- **pnpm:** `>= 9.0.0` (`npm install -g pnpm@9`)
- **Git:** For cloning and pushing to GitHub
- **Supabase Project:** Free or Pro project with SQL migrations applied

---

## Local Setup (Windows / macOS / Linux)

### 1. Clone the repository
```bash
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>
```

### 2. Install dependencies
```bash
pnpm install
```

### 3. Configure environment variables
Copy `apps/web/.env.example` to `apps/web/.env.local`:
```powershell
Copy-Item apps\web\.env.example apps\web\.env.local
```
Edit `apps/web/.env.local`:
```env
NEXT_PUBLIC_SUPABASE_URL="https://fnslqpiagmrfzgmznccw.supabase.co"
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="your-supabase-publishable-or-anon-key"
NEXT_PUBLIC_BASE_PATH=""
```
> **Security Note:** Never put `service_role`, database passwords, or secret keys in `apps/web/.env.local` or commit `.env.local` to Git.

### 4. Build shared types & run locally
```bash
pnpm --filter @pharmacy/shared build
pnpm dev:web
```
Open [http://localhost:3000/login](http://localhost:3000/login).

### 5. Local production build & start
```bash
pnpm --filter @pharmacy/shared build
pnpm --filter @pharmacy/web build
pnpm --filter @pharmacy/web start
```

---

## Supabase Database Setup

Run the SQL migrations in your **Supabase Dashboard → SQL Editor** in exact order (skip if already applied):

1. `supabase/migrations/202612100001_init_pharmacy_schema.sql` — Tables, constraints, RLS, and Realtime publication.
2. `supabase/migrations/202612110002_rpc_and_init.sql` — Default settings, `handle_new_auth_user` trigger, `complete_pos_sale` & `adjust_batch_stock` RPCs.
3. `supabase/migrations/202612110003_grants_and_rls_fix.sql` — `authenticated` privileges, RLS policies for `profiles`/`roles`/`audit_logs`, and profile backfill.

### Auth & Redirect URLs for GitHub Pages
1. In **Supabase Dashboard → Authentication → Users**, create your admin account (with **Auto Confirm User** checked).
2. In **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `https://<your-username>.github.io/<your-repo-name>/`
   - **Additional Redirect URLs:**
     - `http://localhost:3000/reset-password/`
     - `https://<your-username>.github.io/<your-repo-name>/reset-password/`

---

## Manual GitHub Pages Deployment Instructions

This repository includes a pre-configured GitHub Actions workflow at `.github/workflows/deploy-pages.yml` and static export support in `apps/web/next.config.ts`.

### Step 1: Push your code to GitHub
```bash
git init
git add .
git commit -m "Prepare MediCare Pharmacy for GitHub Pages"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo-name>.git
git push -u origin main
```

### Step 2: Configure GitHub Repository Variables
1. Open your GitHub repository → **Settings** → **Secrets and variables** → **Actions** → **Variables** tab.
2. Add the following **Repository Variables**:
   - `NEXT_PUBLIC_SUPABASE_URL`: `https://fnslqpiagmrfzgmznccw.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: *(your Supabase publishable key)*
   - `NEXT_PUBLIC_BASE_PATH` *(optional)*: defaults automatically to `/<your-repo-name>` in the workflow. Set to `/` if deploying to a custom domain or `<username>.github.io` root repo.

### Step 3: Enable GitHub Pages
1. Go to **Settings** → **Pages**.
2. Under **Build and deployment → Source**, select **GitHub Actions**.
3. Push to `main` (or go to **Actions → Deploy MediCare Pharmacy to GitHub Pages → Run workflow**).
4. Once complete, your site will be live at `https://<your-username>.github.io/<your-repo-name>/`.

### Test the static export locally before pushing
```bash
pnpm build:pages
```
This outputs the static site to `apps/web/out/`.

---

## Common Errors & Solutions

- **`42501: permission denied for table ...`**
  Run `supabase/migrations/202612110003_grants_and_rls_fix.sql` in the Supabase SQL Editor.
- **Blank page or missing CSS/JS on GitHub Pages**
  Ensure `apps/web/public/.nojekyll` is present and `NEXT_PUBLIC_BASE_PATH` matches `/<your-repo-name>`.
- **Supabase `Invalid login credentials` on `/login`**
  Ensure the user exists and is confirmed in **Supabase Dashboard → Authentication → Users**.
- **Windows `EPERM: operation not permitted, mkdir` during `next build`**
  Delete `apps/web/.next` (`Remove-Item -Recurse -Force apps\web\.next`) and re-run the build command.
